-- ============================================================
-- 0111: رد السيرفر ضاع، والمستخدم غيّر البيانات وداس تاني بنفس رقم العملية (K4 في docs/DEFECTS.md)
-- - قبل كده: ledger_idem بترجّع القيد القديم، فالشاشة بتقول «اتسجلت 20» والمتسجل 10.
-- - دلوقتي: التطبيق بيبعت بصمة لبيانات العملية في الهيدر x-op-print. نفس الرقم ببصمة تانية = E_OP_CHANGED ومفيش أي تسجيل.
-- - من غير هيدر (نسخة أقدم، أو طابور الأوفلاين): زي الأول بالظبط.
-- ============================================================
create table if not exists public.op_prints (
  id uuid primary key,                       -- رقم العملية (p_id)
  shop_id uuid not null references public.shops(id),
  print text not null check (length(print) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists op_prints_shop on public.op_prints(shop_id);
alter table public.op_prints enable row level security;
-- ledger_idem بس اللي بتلمسه
revoke all on public.op_prints from public, anon, authenticated;

drop trigger if exists block_delete on public.op_prints;
create trigger block_delete before delete on public.op_prints for each row execute function public.tg_block_delete();

-- ledger_idem: (src: 0067_idem_lock.sql) + البصمة
create or replace function public.ledger_idem(p uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare r uuid; s uuid := public.current_shop_id(); h text; old text;
begin
  if p is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p::text, 0));
  begin
    h := left(nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-op-print', ''), 64);
  exception when others then h := null;
  end;
  if h is not null and s is not null then
    select print into old from public.op_prints where id = p and shop_id = s;
    if old is null then
      insert into public.op_prints(id, shop_id, print) values (p, s, h) on conflict (id) do nothing;
    elsif old <> h then
      raise exception 'E_OP_CHANGED';
    end if;
  end if;
  select id into r from public.journal_entries where idem_key = p and shop_id = s;
  return r;
end $$;
revoke execute on function public.ledger_idem(uuid) from public, anon, authenticated;

-- الدوال اللي كانت بترجّع القديم من غير ما تعدّي على ledger_idem: نفس النص + البصمة قبل الرجوع المبكر
-- (src: 0068_stock_adjust.sql)
CREATE OR REPLACE FUNCTION public.create_item(p_id uuid, p_kind text, p_name text, p_item_type text DEFAULT NULL::text, p_brand text DEFAULT NULL::text, p_model text DEFAULT NULL::text, p_quality text DEFAULT NULL::text, p_color text DEFAULT NULL::text, p_sale_price integer DEFAULT NULL::integer, p_qty integer DEFAULT NULL::integer, p_unit_cost bigint DEFAULT NULL::bigint, p_stock_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s uuid := public.current_shop_id(); nm text := trim(coalesce(p_name, ''));
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  perform public.perm_require('item_create', 'add');
  perform public.ledger_idem(p_id);  -- 0111: نفس الرقم ببيانات تانية = E_OP_CHANGED
  if exists (select 1 from public.items where id = p_id and shop_id = s) then return p_id; end if;
  if p_kind not in ('part', 'accessory', 'service') or nm = '' or length(nm) > 160 then raise exception 'E_BAD_INPUT'; end if;
  if p_sale_price is not null and (p_sale_price < 0 or p_sale_price > 2000000000) then raise exception 'E_BAD_AMOUNT'; end if;
  insert into public.items(id, shop_id, kind, name, item_type, brand, model, quality, color, sale_price)
  values (p_id, s, p_kind, nm, nullif(trim(p_item_type), ''), nullif(trim(p_brand), ''), nullif(trim(p_model), ''), nullif(trim(p_quality), ''), nullif(trim(p_color), ''), p_sale_price);
  if coalesce(p_qty, 0) > 0 then
    if p_unit_cost is null or p_unit_cost <= 0 then raise exception 'E_BAD_AMOUNT'; end if;
    perform public.perm_require('inventory', 'add');
    perform public._stock_in(coalesce(p_stock_id, gen_random_uuid()), p_id, p_qty, p_unit_cost, 'stock');
  end if;
  return p_id;
end $function$;
-- (src: 0104_cash_shifts.sql)
CREATE OR REPLACE FUNCTION public.open_shift(p_id uuid, p_cashbox uuid, p_opening_count bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cb public.accounts;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  perform public.ledger_idem(p_id);  -- 0111: نفس الرقم ببيانات تانية = E_OP_CHANGED
  if exists (select 1 from public.shifts where id = p_id and shop_id = public.current_shop_id()) then return p_id; end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_opening_count is null or p_opening_count < 0 or p_opening_count > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- فتحين في نفس اللحظة: التاني بيستنى ويترفض
  if exists (select 1 from public.shifts where id = p_id and shop_id = cb.shop_id) then return p_id; end if;
  if exists (select 1 from public.shifts where cashbox_id = cb.id and status = 'open' and deleted_at is null) then raise exception 'E_SHIFT_OPEN'; end if;
  -- المعدود غير الدفتر: الفرق حصل قبل الوردية، فبيتسجل قبلها (غير كده كان هيتحسب على اللي فتح)
  if p_opening_count <> public.ledger_balance(cb.id) then
    perform public.close_drawer(gen_random_uuid(), cb.id, p_opening_count, 'فرق بداية الوردية');
  end if;
  insert into public.shifts(id, shop_id, branch_id, cashbox_id, opened_by, opened_at, opening_count)
  values (p_id, cb.shop_id, cb.branch_id, cb.id, auth.uid(), clock_timestamp(), p_opening_count);
  return p_id;
end $function$;
-- (src: 0097_allow_negative.sql)
CREATE OR REPLACE FUNCTION public.close_drawer(p_id uuid, p_cashbox uuid, p_counted bigint, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  cb public.accounts;
  exp bigint;
  d bigint;
  e uuid;
  r public.drawer_closings;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  perform public.ledger_idem(p_id);  -- 0111: نفس الرقم ببيانات تانية = E_OP_CHANGED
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
end $function$;
-- (src: 0008_ledger.sql)
CREATE OR REPLACE FUNCTION public.add_account(p_id uuid, p_kind text, p_name text, p_method text DEFAULT NULL::text, p_holder uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if p_kind not in ('cash', 'expense') or nullif(trim(p_name), '') is null or length(p_name) > 80 then raise exception 'E_BAD_INPUT'; end if;
  if p_kind = 'cash' and (p_method is null or not public.valid_payment_methods(array[p_method])) then raise exception 'E_BAD_INPUT'; end if;
  if p_holder is not null and not exists (select 1 from public.profiles where id = p_holder and shop_id = public.current_shop_id() and deleted_at is null) then raise exception 'E_NOT_FOUND'; end if;
  perform public.ledger_idem(p_id);  -- 0111: نفس الرقم ببيانات تانية = E_OP_CHANGED
  if exists (select 1 from public.accounts where id = p_id and shop_id = public.current_shop_id()) then return p_id; end if;
  insert into public.accounts(id, shop_id, name, type, kind, method, holder_id)
  values (p_id, public.current_shop_id(), trim(p_name), case when p_kind = 'cash' then 'asset' else 'expense' end::public.account_type, p_kind,
          case when p_kind = 'cash' then p_method end, case when p_kind = 'cash' then p_holder end);
  return p_id;
end $function$;
-- (src: 0035_lists_everywhere.sql)
create or replace function public.add_expense_type(p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); nm text := trim(coalesce(p_name, ''));
begin
  if s is null or not public.can_edit_lists() then raise exception 'E_FORBIDDEN'; end if;
  if nm = '' or length(nm) > 80 then raise exception 'E_BAD_INPUT'; end if;
  perform public.ledger_idem(p_id);  -- 0111: نفس الرقم ببيانات تانية = E_OP_CHANGED
  if exists (select 1 from public.accounts where id = p_id) then return p_id; end if;
  insert into public.accounts(id, shop_id, name, type, kind) values (p_id, s, nm, 'expense', 'expense');
  return p_id;
end $$;
