-- 0095: الخزنة عمرها ما تبقى بالسالب (الخطوة 4 من ملف التعليمات، 22 ديسمبر 2026).
-- 1) أي سطر بيطلّع فلوس من خزنة (kind = 'cash': كاش أو أي طريقة دفع) ويخليها بالسالب بيترفض من القاعدة نفسها،
--    مهما كانت العملية: مصروف، تحويل، سحب، مرتب، سلفة، مورد، مرتجع، إلغاء دفعة بقيد عكسي، تعديل قيد.
--    الرسالة: E_DRAWER_NEGATIVE:<المتاح قبل العملية بالقروش>:<كود الخزنة>:<طريقة الدفع>:<اسمها>
-- 2) تقفيل خزنة رصيدها المحسوب بالسالب (بيانات قديمة من قبل الملف ده) ممنوع: E_DRAWER_CLOSE_NEGATIVE بنفس الشكل.
-- ما اتغيّرش: شكل القيد، والجداول، والتقارير اليومية. الاسترجاع (warsha.restore) بيدخّل القيود زي ما هي.
-- السباق: السطر بيقفل صف الخزنة لحد آخر الـ transaction، فصرفين في نفس اللحظة: التاني بيستنى ويشوف الأول.

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash' for update;
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal < 0 then
    raise exception 'E_DRAWER_NEGATIVE:%:%:%:%', bal + new.credit - new.debit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;
revoke execute on function public.tg_cash_nonnegative() from public, anon, authenticated;

drop trigger if exists zz_cash_nonnegative on public.journal_lines;
create trigger zz_cash_nonnegative after insert on public.journal_lines
  for each row when (new.credit > 0) execute function public.tg_cash_nonnegative();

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
  if exp < 0 then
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

-- transfer_cash: (src: 0038_roles_grant.sql) من غير فحص E_INSUFFICIENT العام: التريجر فوق بيرفض برسالة فيها اسم الخزنة والمتاح
create or replace function public.transfer_cash(p_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.accounts; b public.accounts; e uuid;
begin
  perform public.grant_require('cashbox', 'edit');
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  a := public.ledger_cashbox(p_from);
  b := public.ledger_cashbox(p_to);
  if a.id = b.id then raise exception 'E_SAME_CASHBOX'; end if;
  return public.ledger_post('transfer', p_id, p_note, jsonb_build_array(public.ledger_line(b.id, p_amount, 0), public.ledger_line(a.id, 0, p_amount)), null, p_id);
end $$;

-- owner_capital / owner_drawing: (src: 0008_ledger.sql) + السبب مطلوب (قرار صاحب المشروع 23 ديسمبر): من غيره E_REASON_REQUIRED
create or replace function public.owner_capital(p_id uuid, p_cashbox uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts; e uuid;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  if nullif(trim(p_note), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  cb := public.ledger_cashbox(p_cashbox);
  return public.ledger_post('capital', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, p_amount, 0), public.ledger_line(public.ledger_acc('capital'), 0, p_amount)), null, p_id);
end $$;
create or replace function public.owner_drawing(p_id uuid, p_cashbox uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts; e uuid;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  if nullif(trim(p_note), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  cb := public.ledger_cashbox(p_cashbox);
  return public.ledger_post('drawing', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('drawings'), p_amount, 0), public.ledger_line(cb.id, 0, p_amount)), null, p_id);
end $$;
