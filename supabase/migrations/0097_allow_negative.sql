-- 0097: "تسمح بالسالب" علامة على الخزنة نفسها (accounts.allow_negative) بدل اسم طريقة الدفع (0096 كان bank_transfer بس).
-- كده خزنة بنك تانية بطريقة دفع مختلفة يقدر صاحب المحل يسمح لها بالسالب من الإعدادات، بدل ما تترفض من غير سبب واضح.
-- * العمود: boolean not null. لو اتساب فاضي في الإدخال (خزنة جديدة، أو استرجاع نسخة قديمة مفيهاش العمود)
--   (أو تعديل بيكتب null زي استرجاع نسخة قديمة فوق صف موجود: بتفضل القيمة القديمة) بيتحدد لوحده: خزنة البنك (bank_transfer) = true، وأي حاجة تانية = false. ولو اتبعت صريح بيفضل زي ما هو.
-- * خزن البنك الموجودة: true (نفس سلوك 0096 بالظبط). الباقي false.
-- * التريجر (0095/0096) وclose_drawer بيقروا العلامة بس.
-- * update_account: باراميتر جديد p_allow_negative (لصاحب المحل بس، وللخزن بس). سجل النشاط شغال على accounts من 0008.

alter table public.accounts add column if not exists allow_negative boolean;
update public.accounts set allow_negative = coalesce(kind = 'cash' and method = 'bank_transfer', false) where allow_negative is null;
alter table public.accounts alter column allow_negative set not null;

create or replace function public.tg_account_allow_negative() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.allow_negative is null then
    -- تعديل من غير العمود (الاسترجاع بيكتب صفوف نسخة قديمة فوق الموجودة): القيمة القديمة تفضل
    new.allow_negative := case when tg_op = 'UPDATE' then old.allow_negative else coalesce(new.kind = 'cash' and new.method = 'bank_transfer', false) end;
  end if;
  return new;
end $$;
revoke execute on function public.tg_account_allow_negative() from public, anon, authenticated;
drop trigger if exists b_account_allow_negative on public.accounts;
create trigger b_account_allow_negative before insert or update on public.accounts for each row execute function public.tg_account_allow_negative();

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash'
    and not allow_negative for update;  -- 0097: العلامة على الخزنة نفسها (مش اسم طريقة الدفع)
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
  if exp < 0 and not cb.allow_negative then  -- 0097: الخزنة المسموح لها بالسالب بتتقفل عادي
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

-- update_account: (src: 0008_ledger.sql) + p_allow_negative. التوقيع اتغيّر، فالقديمة بتتشال (غير كده تبقى نسختين)
drop function if exists public.update_account(uuid, text, uuid, boolean, boolean);
create or replace function public.update_account(p_id uuid, p_name text default null, p_holder uuid default null, p_active boolean default null, p_clear_holder boolean default false, p_allow_negative boolean default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a public.accounts;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  select * into a from public.accounts where id = p_id and shop_id = public.current_shop_id() and deleted_at is null;
  if not found or a.kind not in ('cash', 'expense') then raise exception 'E_BAD_ACCOUNT'; end if;
  if p_holder is not null and not exists (select 1 from public.profiles where id = p_holder and shop_id = a.shop_id and deleted_at is null) then raise exception 'E_NOT_FOUND'; end if;
  if p_active = false and a.kind = 'cash' and public.ledger_balance(a.id) <> 0 then raise exception 'E_CASHBOX_NOT_EMPTY'; end if;
  update public.accounts set
    name = coalesce(nullif(trim(p_name), ''), name),
    holder_id = case when p_clear_holder then null when a.kind = 'cash' then coalesce(p_holder, holder_id) else null end,
    active = coalesce(p_active, active),
    -- 0097: السماح بالسالب للخزن بس (بنك أو سحب على المكشوف)
    allow_negative = case when a.kind = 'cash' then coalesce(p_allow_negative, allow_negative) else allow_negative end
  where id = a.id;
end $$;
revoke execute on function public.update_account(uuid, text, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_account(uuid, text, uuid, boolean, boolean, boolean) to authenticated;
