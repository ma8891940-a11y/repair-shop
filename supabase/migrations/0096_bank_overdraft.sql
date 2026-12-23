-- 0096: حساب البنك مستثنى من قاعدة "الخزنة ما تبقاش بالسالب" (0095) بطلب صاحب المشروع (23 ديسمبر 2026).
-- البنك ممكن يبقى بالسالب عادي: سحب على المكشوف، أو شيك لمورد اتكتب قبل ما الإيداع يتصرف.
-- القاعدة فاضلة زي ما هي للكاش والمحافظ (فودافون كاش، InstaPay، أي محفظة) لأنها فعليًا ما تبقاش بالسالب،
-- وكمان الكارت (POS) والتقسيط (ما اتطلبش استثناؤهم). البنك = method bank_transfer.
-- تقفيل حساب بنك رصيده بالسالب مسموح كمان (غير كده البنك اللي على المكشوف عمره ما يتقفل).

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash'
    and method is distinct from 'bank_transfer' for update;  -- 0096: البنك يقدر يبقى بالسالب
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal < 0 then
    raise exception 'E_DRAWER_NEGATIVE:%:%:%:%', bal + new.credit - new.debit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;

create or replace function public.close_drawer(p_id uuid, p_cashbox uuid, p_counted bigint, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  exp bigint;
  d bigint;
  e uuid;
  r public.drawer_closings;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into r from public.drawer_closings where id = p_id and shop_id = public.current_shop_id();
  if found then return jsonb_build_object('expected', r.expected, 'counted', r.counted, 'diff', r.diff); end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- ما يحصلش تقفيلين في نفس اللحظة
  exp := public.ledger_balance(cb.id);
  -- 0095: رصيد محسوب بالسالب = قيود غلط؛ لازم تتصلح قبل التقفيل
  if exp < 0 and cb.method is distinct from 'bank_transfer' then  -- 0096: البنك بالسالب بيتقفل عادي
    raise exception 'E_DRAWER_CLOSE_NEGATIVE:%:%:%:%', exp, coalesce(cb.code, ''), coalesce(cb.method, ''), coalesce(cb.name, '');
  end if;
  d := p_counted - exp;
  if d < 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('shortage'), -d, 0), public.ledger_line(cb.id, 0, -d)), null, p_id);
  elsif d > 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, d, 0), public.ledger_line(public.ledger_acc('overage'), 0, d)), null, p_id);
  end if;
  insert into public.drawer_closings(id, shop_id, cashbox_id, expected, counted, diff, entry_id, note, closed_by)
  values (p_id, cb.shop_id, cb.id, exp, p_counted, d, e, nullif(trim(p_note), ''), auth.uid());
  return jsonb_build_object('expected', exp, 'counted', p_counted, 'diff', d);
end $$;
