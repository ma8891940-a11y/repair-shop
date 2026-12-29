-- 0110: دفعة اتحصّلت من غير نت بتتسجل بتاريخ التحصيل وورديته، مش بتاريخ المزامنة.
-- * وقت التحصيل = اللحظة اللي الكاشير سجّل فيها الدفعة على الجهاز (outbox.createdAt). المستقبل بيتقصّر على دلوقتي.
-- * الوردية اللي كانت مفتوحة وقت التحصيل لسه مفتوحة: السطر بيدخلها زي ما هو (trigger 0104).
-- * الوردية دي اتقفلت قبل المزامنة: أرقامها المحفوظة ما بتتغيّرش خالص. الفلوس كانت متعدّدة في قفلتها،
--   فالجزء اللي اتسجل زيادة وقتها بيرجع من الزيادة (shift_late.from_overage)، والباقي بيتسجل في الدرج المفتوح دلوقتي.
--   والوردية المقفولة بتوريك سطر «متأخر» في تقريرها.

-- ---------- 1) جدول المتأخرات: كل دفعة اتحصّلت في وردية اتقفلت قبل ما تتسجل ----------
create table if not exists public.shift_late (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  shift_id uuid not null references public.shifts(id),
  entry_id uuid not null references public.journal_entries(id),
  payment_id uuid not null,
  amount bigint not null check (amount > 0),
  from_overage bigint not null default 0 check (from_overage >= 0 and from_overage <= amount),
  collected_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists shift_late_shift on public.shift_late(shift_id);
create index if not exists shift_late_entry on public.shift_late(entry_id);
create index if not exists shift_late_shop on public.shift_late(shop_id, created_at desc);

alter table public.shift_late enable row level security;
revoke all on public.shift_late from public, anon, authenticated;
grant select on public.shift_late to authenticated;
-- زي shifts: صاحب المحل الكل، واللي فتح الوردية أو قفلها. والكتابة من الدوال بس
drop policy if exists shift_late_select on public.shift_late;
create policy shift_late_select on public.shift_late for select to authenticated using (
  shop_id = (select public.current_shop_id())
  and ((select public.current_app_role()) = 'owner'
       or exists (select 1 from public.shifts s
                  where s.id = shift_id and (s.opened_by = (select auth.uid()) or s.closed_by = (select auth.uid())))));

drop trigger if exists a_force_shop_id on public.shift_late;
create trigger a_force_shop_id before insert or update on public.shift_late for each row execute function public.tg_force_shop_id();
drop trigger if exists block_delete on public.shift_late;
create trigger block_delete before delete on public.shift_late for each row execute function public.tg_block_delete();
-- من غير tg_audit: بيقرا deleted_at ومفيش عمود زيه هنا. والقيد والدفعة نفسهم بيتسجلوا في سجل النشاط

-- ---------- 2) الزيادة اللي لسه ما اترجعتش من وردية مقفولة ----------
-- مش رصيد حساب الزيادة: الفرق المحفوظ في الوردية نفسها، ناقص اللي رجع منها فعلًا.
-- الدفعة المتأخرة اللي اتلغت رجّعت الزيادة مكانها، وقيد القفلة لو اتلغى مفيش زيادة أصلًا
create or replace function public.shift_overage_left(p_shift uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select case when exists (
           select 1 from public.drawer_closings dc join public.journal_entries r on r.reverses_id = dc.entry_id where dc.id = s.closing_id) then 0
         else greatest(coalesce(s.difference, 0), 0) - coalesce((
           select sum(x.from_overage) from public.shift_late x
           where x.shift_id = s.id and not exists (select 1 from public.journal_entries r where r.reverses_id = x.entry_id)), 0)::bigint end
  from public.shifts s
  where s.id = p_shift and s.shop_id = public.current_shop_id()
$$;
revoke execute on function public.shift_overage_left(uuid) from public, anon, authenticated;

-- قيد فرق القفلة ما بيتلغيش طول ما دفعة متأخرة واخدة من زيادته: الدرج كان هينقص فلوس اتحصّلت فعلًا.
-- الدفعة المتأخرة تتلغي الأول، وبعدها القفلة
create or replace function public.tg_no_claimed_closing_reversal() returns trigger
language plpgsql security definer set search_path = public as $$
declare sh uuid;
begin
  if new.reverses_id is null then return new; end if;
  select s.id into sh from public.drawer_closings dc join public.shifts s on s.closing_id = dc.id where dc.entry_id = new.reverses_id;
  if sh is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('shift_late:' || sh::text, 0));
  if exists (select 1 from public.shift_late x where x.shift_id = sh and x.from_overage > 0
             and not exists (select 1 from public.journal_entries r where r.reverses_id = x.entry_id)) then
    raise exception 'E_CLOSING_LATE_PAYMENT';
  end if;
  return new;
end $$;
drop trigger if exists a_no_claimed_closing_reversal on public.journal_entries;
create trigger a_no_claimed_closing_reversal before insert on public.journal_entries for each row execute function public.tg_no_claimed_closing_reversal();

-- ---------- قيد عكسي بتاريخ معيّن: لتصحيح الدفعة في يومها ----------
-- ledger_post_at: (src: 0031_partner_capital.sql) + p_reverses
drop function if exists public.ledger_post_at(timestamptz, text, uuid, text, jsonb, uuid, uuid);
create or replace function public.ledger_post_at(
  p_at timestamptz, p_source_type text, p_source_id uuid, p_memo text, p_lines jsonb,
  p_device uuid default null, p_idem uuid default null, p_reverses uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  e uuid := gen_random_uuid();
  l jsonb;
  a public.accounts;
  d bigint := 0;
  c bigint := 0;
  ld bigint;
  lc bigint;
begin
  if s is null then raise exception 'E_NO_SHOP'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then raise exception 'E_UNBALANCED'; end if;
  insert into public.journal_entries(id, shop_id, occurred_at, source_type, source_id, device_id, memo, idem_key, reverses_id, created_by)
  values (e, s, p_at, p_source_type, p_source_id, p_device, nullif(trim(p_memo), ''), p_idem, p_reverses, auth.uid());
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into a from public.accounts where id = (l ->> 'account')::uuid and shop_id = s and deleted_at is null;
    if not found then raise exception 'E_BAD_ACCOUNT'; end if;
    ld := coalesce((l ->> 'debit')::bigint, 0);
    lc := coalesce((l ->> 'credit')::bigint, 0);
    if ld < 0 or lc < 0 or (ld > 0) = (lc > 0) then raise exception 'E_BAD_AMOUNT'; end if;
    -- العملاء والموردين والموظفين والشركاء لازم يبقى معاهم الطرف
    if a.kind in ('receivable', 'payable', 'advances', 'salaries', 'partner_capital', 'partner_current') and (l ->> 'party_id') is null then raise exception 'E_BAD_INPUT'; end if;
    insert into public.journal_lines(shop_id, entry_id, account_id, party_type, party_id, debit, credit)
    values (s, e, a.id, l ->> 'party_type', (l ->> 'party_id')::uuid, ld, lc);
    d := d + ld;
    c := c + lc;
  end loop;
  if d <> c or d = 0 then raise exception 'E_UNBALANCED'; end if;
  return e;
end $$;
revoke execute on function public.ledger_post_at(timestamptz, text, uuid, text, jsonb, uuid, uuid, uuid) from public, anon, authenticated;

-- (src: reverse_entry في 0079_purchase_orders.sql) + التاريخ. مش متاحة من الواجهة
CREATE OR REPLACE FUNCTION public.reverse_entry_at(p_entry uuid, p_reason text, p_at timestamptz)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o public.journal_entries;
  e uuid;
  lines jsonb;
  mv record;
begin
  if public.current_app_role() is null or not public.can_correct() then raise exception 'E_FORBIDDEN'; end if;
  -- C3: كلمة السر الرئيسية (لو صاحب المحل حددها)
  perform public.master_require();
  if nullif(trim(p_reason), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  select * into o from public.journal_entries where id = p_entry and shop_id = public.current_shop_id() for update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  perform public.entry_require(o.id);
  if o.source_type in ('reversal', 'cost_adjust') or exists (select 1 from public.journal_entries where reverses_id = o.id) then
    raise exception 'E_ALREADY_REVERSED';
  end if;
  if o.source_type = 'sale' and exists (select 1 from public.sale_lines sl where sl.entry_id = o.id and public.sale_line_returned(sl.id) > 0) then
    raise exception 'E_HAS_RETURNS';
  end if;
  if o.source_type = 'purchase' and exists (select 1 from public.stock_moves m where m.entry_id = o.id and m.qty > 0 and public.move_returned(m.id) > 0) then
    raise exception 'E_HAS_RETURNS';
  end if;
  select jsonb_agg(public.ledger_line(account_id, credit, debit, party_type, party_id)) into lines
  from public.journal_lines where entry_id = o.id;
  -- العكس بيتسجل في نفس فرع القيد الأصلي
  perform set_config('app.branch', o.branch_id::text, true);
  e := public.ledger_post_at(p_at, 'reversal', o.source_id, p_reason, lines, o.device_id, null, o.id);
  for mv in select * from public.stock_moves where entry_id = o.id loop
    perform 1 from public.items where id = mv.item_id for update;
    if (select coalesce(sum(qty), 0) from public.stock_moves where item_id = mv.item_id and branch_id = mv.branch_id) - mv.qty < 0 then
      raise exception 'E_STOCK';
    end if;
    insert into public.stock_moves(shop_id, item_id, entry_id, qty, value, branch_id) values (mv.shop_id, mv.item_id, e, -mv.qty, -mv.value, mv.branch_id);
  end loop;
  for mv in select distinct item_id, branch_id from public.stock_moves where entry_id = o.id loop
    perform public.ledger_settle_item(mv.item_id, o.device_id, mv.branch_id);
  end loop;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, before, after)
  values (o.shop_id, auth.uid(), 'reverse_entry', 'journal_entries', o.id, to_jsonb(o), jsonb_build_object('reversal_id', e, 'reason', p_reason));
  return e;
end $function$;
revoke execute on function public.reverse_entry_at(uuid, text, timestamptz) from public, anon, authenticated;

-- الإلغاء العادي: بتاريخ دلوقتي زي ما هو
create or replace function public.reverse_entry(p_entry uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  return public.reverse_entry_at(p_entry, p_reason, now());
end $$;

-- ---------- 3) record_payment: (src: 0109_cheque_unclear_overpay.sql) + وقت التحصيل ----------
-- التوقيع زاد باراميتر، فالنسخة القديمة بتتشال (زي ما عمل 0109 بالظبط)
drop function if exists public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text, boolean);
-- الشغل كله هنا. p_on_time من edit_entry بس: دفعة ما كانتش متأخرة، فتصحيحها ما يدوّرش على وردية مقفولة
create or replace function public.payment_post(p_id uuid, p_customer uuid, p_cashbox uuid, p_amount bigint, p_device uuid, p_method text, p_note text, p_allow_overpay boolean, p_collected_at timestamptz, p_on_time boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  e uuid;
  dev public.devices;
  fc integer;
  cap bigint;
  at timestamptz;
  sh uuid;
  sh_status text;
  over_part bigint := 0;
  lines jsonb;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  perform public.perm_require('cashbox', 'add');
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  cb := public.ledger_cashbox(p_cashbox);
  -- قفل صف العميل: خزنتين بتحصّل نفس الدين في نفس اللحظة، التانية تستنى وتحسب السقف بعد الأولى
  perform 1 from public.customers where id = p_customer and shop_id = cb.shop_id and deleted_at is null for no key update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  if p_device is not null then
    select * into dev from public.devices where id = p_device and shop_id = cb.shop_id and deleted_at is null;
    if not found or dev.customer_id <> p_customer then raise exception 'E_CROSS_SHOP'; end if;
    -- أو كان في فرعي واتنقل: كاش اتحصّل أوفلاين قبل النقل لازم يتسجل
    if public.device_reach(p_device) is not true and not exists (
        select 1 from public.audit_log l where l.shop_id = cb.shop_id and l.entity = 'devices' and l.entity_id = p_device and l.action = 'device_receive' and public.can_branch((l.before ->> 'branch')::uuid)) then
      raise exception 'E_FORBIDDEN';
    end if;
  end if;
  -- 0109: السقف. جهاز ليه تكلفة نهائية: الباقي عليه. جهاز من غير تكلفة نهائية: عربون، من غير سقف.
  -- دفعة على الحساب: دين العميل من غير العربون. التجاوز بالمعامل الصريح بس، وبيتسجل في سجل النشاط.
  if p_device is not null then
    select final_cost into fc from public.device_costs where device_id = p_device and deleted_at is null;
    cap := case when fc is null then null else greatest(fc::bigint - public.device_paid(p_device), 0) end;
  else
    cap := public.customer_owed(p_customer);
  end if;
  if cap is not null and p_amount > cap then
    if p_allow_overpay is not true then raise exception 'E_OVERPAY:%', cap; end if;
    insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, before, after)
    values (cb.shop_id, auth.uid(), 'payment_overpay', 'payments', p_id, jsonb_build_object('owed', cap),
            jsonb_build_object('amount', p_amount, 'device', p_device));
  end if;
  -- 0110: وقت التحصيل. المستقبل بيتقصّر على دلوقتي (ساعة جهاز غلط)، والماضي زي ما هو
  at := least(coalesce(p_collected_at, now()), now());
  if at < now() and not p_on_time then
    -- for share (زي tg_line_shift): قفل وردية شغال دلوقتي بيخلص الأول
    select s.id, s.status into sh, sh_status from public.shifts s
    where s.shop_id = cb.shop_id and s.cashbox_id = cb.id and s.deleted_at is null
      and s.opened_at <= at and (s.closed_at is null or s.closed_at >= at)
    order by s.opened_at desc limit 1
    for share;
    -- الوردية اتقفلت قبل المزامنة: الفلوس كانت متعدّدة في قفلتها
    if sh_status = 'closed' then
      -- دفعتين متأخرتين ما ياخدوش نفس الزيادة
      perform pg_advisory_xact_lock(hashtextextended('shift_late:' || sh::text, 0));
      over_part := least(coalesce(public.shift_overage_left(sh), 0), p_amount);
    end if;
  end if;
  lines := jsonb_build_array(public.ledger_line(public.ledger_acc('ar'), 0, p_amount, 'customer', p_customer));
  if p_amount > over_part then lines := jsonb_build_array(public.ledger_line(cb.id, p_amount - over_part, 0)) || lines; end if;
  if over_part > 0 then lines := jsonb_build_array(public.ledger_line(public.ledger_acc('overage'), over_part, 0)) || lines; end if;
  e := public.ledger_post_at(at, 'payment', p_id, p_note, lines, p_device, p_id);
  if sh_status = 'closed' then
    insert into public.shift_late(shop_id, shift_id, entry_id, payment_id, amount, from_overage, collected_at)
    values (cb.shop_id, sh, e, p_id, p_amount, over_part, at);
  end if;
  insert into public.payments(id, shop_id, customer_id, device_id, cashbox_id, method, amount, entry_id, created_by, created_at)
  values (p_id, cb.shop_id, p_customer, p_device, cb.id, coalesce(p_method, cb.method), p_amount, e, auth.uid(), at);  -- created_at: «التحصيل بطريقة الدفع» في الوضع المالي بيتحسب بيه
  return e;
end $$;
revoke execute on function public.payment_post(uuid, uuid, uuid, bigint, uuid, text, text, boolean, timestamptz, boolean) from public, anon, authenticated;

create or replace function public.record_payment(p_id uuid, p_customer uuid, p_cashbox uuid, p_amount bigint, p_device uuid default null, p_method text default null, p_note text default null, p_allow_overpay boolean default false, p_collected_at timestamptz default null)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  return public.payment_post(p_id, p_customer, p_cashbox, p_amount, p_device, p_method, p_note, p_allow_overpay, p_collected_at, false);
end $$;
revoke execute on function public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text, boolean, timestamptz) from public, anon;
grant execute on function public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text, boolean, timestamptz) to authenticated;

-- ---------- 4) edit_entry: (src: 0109_cheque_unclear_overpay.sql) + تصحيح الدفعة بيفضل في يومه ----------
create or replace function public.edit_entry(p_entry uuid, p_reason text, p_new jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o public.journal_entries;
  nid uuid := (p_new ->> 'id')::uuid;
  e uuid;
  amt bigint := (p_new ->> 'amount')::bigint;
  note text := nullif(trim(p_new ->> 'note'), '');
begin
  if public.current_app_role() is null or not public.can_correct() then raise exception 'E_FORBIDDEN'; end if;
  if nid is null then raise exception 'E_BAD_INPUT'; end if;
  e := public.ledger_idem(nid);
  if e is not null then return e; end if;
  select * into o from public.journal_entries where id = p_entry and shop_id = public.current_shop_id();
  if not found then raise exception 'E_NOT_FOUND'; end if;
  if exists (select 1 from public.stock_moves m where m.entry_id = o.id and m.order_line_id is not null) then raise exception 'E_ORDER_EDIT'; end if;
  -- 0110: الدفعة بس بتتصحح في يومها، فعكسها كمان في نفس اليوم. والدرج: الوردية المفتوحة دلوقتي (tg_line_shift)
  perform public.reverse_entry_at(p_entry, p_reason, case when o.source_type = 'payment' then o.occurred_at else now() end);
  case o.source_type
    when 'payment' then
      -- دفعة اتسجلت في وقتها كانت جوه مجاميع ورديتها، فتصحيحها ما ياخدش من زيادة القفلة
      e := public.payment_post(nid, (p_new ->> 'customer')::uuid, (p_new ->> 'cashbox')::uuid, amt, (p_new ->> 'device')::uuid, p_new ->> 'method', note, true, o.occurred_at,
                               not exists (select 1 from public.shift_late x where x.entry_id = o.id));
    when 'expense' then e := public.record_expense(nid, (p_new ->> 'account')::uuid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'transfer' then e := public.transfer_cash(nid, (p_new ->> 'from')::uuid, (p_new ->> 'to')::uuid, amt, note);
    when 'capital' then e := public.owner_capital(nid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'drawing' then e := public.owner_drawing(nid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'advance' then e := public.give_advance(nid, (p_new ->> 'employee')::uuid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'salary' then e := public.accrue_salary(nid, (p_new ->> 'employee')::uuid, amt, note);
    when 'salary_payment' then e := public.pay_salary(nid, (p_new ->> 'employee')::uuid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'supplier_payment' then e := public.pay_supplier(nid, (p_new ->> 'supplier')::uuid, (p_new ->> 'cashbox')::uuid, amt, note);
    when 'purchase' then e := public.record_purchase(nid, (p_new ->> 'supplier')::uuid, p_new -> 'lines', (p_new ->> 'cashbox')::uuid, note);
    when 'sale' then e := public.record_sale(nid, p_new -> 'lines', (p_new ->> 'cashbox')::uuid, (p_new ->> 'customer')::uuid, note);
    else raise exception 'E_NOT_EDITABLE';
  end case;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, before, after)
  values (o.shop_id, auth.uid(), 'edit_entry', 'journal_entries', o.id, to_jsonb(o), jsonb_build_object('new_entry', e, 'reason', p_reason));
  return e;
end $$;

-- ---------- 5) shift_info: (src: 0104_cash_shifts.sql) + سطر المتأخرات ----------
create or replace function public.shift_info(p_shift uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'shop_id' - 'created_at' - 'updated_at' - 'deleted_at'
    || jsonb_build_object('opened_by', o.full_name, 'closed_by', c.full_name, 'cash_in', m.i, 'cash_out', m.o, 'moves', m.n,
                          'late_count', lt.n, 'late_amount', lt.amt, 'late_from_overage', lt.ov)
  from public.shifts s
  left join public.profiles o on o.id = s.opened_by
  left join public.profiles c on c.id = s.closed_by
  cross join lateral (
    select coalesce(sum(l.debit), 0) i, coalesce(sum(l.credit), 0) o, count(*) n
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.account_id = s.cashbox_id and l.created_at >= s.opened_at and (s.closed_at is null or l.created_at <= s.closed_at) and e.source_type <> 'drawer_close') m
  cross join lateral (
    select count(*)::int n, coalesce(sum(x.amount), 0)::bigint amt, coalesce(sum(x.from_overage), 0)::bigint ov
    from public.shift_late x
    where x.shift_id = s.id and not exists (select 1 from public.journal_entries r where r.reverses_id = x.entry_id)) lt
  where s.id = p_shift
$$;

-- ---------- 6) النسخة الاحتياطية: (src: 0106_proof_routes.sql) + shift_late ----------
-- من غيرها محل مسترجع ممكن ياخد نفس الزيادة مرتين
create or replace function public.backup_snapshot(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb := jsonb_build_object('format', 'warsha-backup', 'version', 1, 'generated_at', now(), 'shop_id', p_shop);
  t text;
  rows jsonb;
begin
  foreach t in array array['shops', 'branches', 'staff_branches', 'attendance', 'shop_branding', 'profiles', 'customers', 'devices', 'device_proof_names', 'device_costs', 'status_log', 'device_notes', 'device_photos', 'device_checks',
                           'quote_decisions', 'message_templates', 'message_log', 'accounts', 'shifts', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'payments', 'drawer_closings',
                           'suppliers', 'categories', 'items', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'used_devices', 'commission_rules', 'purchases', 'labor_rates', 'specialties', 'staff_specialties', 'routes', 'repair_steps',
                           'repair_videos', 'device_ratings', 'issue_presets', 'partners', 'profit_distributions', 'party_links', 'shop_lists', 'audit_log', 'shift_late'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.shop_id = $1', t) into rows using p_shop;
    res := res || jsonb_build_object(t, rows);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('device_id', device_id, 'kind', kind, 'erased_at', erased_at)), '[]'::jsonb)
    into rows from public.device_passcodes where shop_id = p_shop;
  return res || jsonb_build_object('device_passcodes', rows);
end $$;

create or replace function public.restore_backup(p_data jsonb) returns jsonb
-- extensions: فيها gen_random_bytes على Supabase
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  s uuid := public.current_shop_id();
  me uuid := auth.uid();
  old_shop uuid;
  old_owner uuid;
  sh jsonb;
  t text;
  r jsonb;
  rows jsonb;
  n int;
  bad int;
  counts jsonb := '{}'::jsonb;
  -- بالترتيب ده عشان كل صف يلاقي اللي بيشاور عليه
  tabs text[] := array['branches', 'profiles', 'staff_branches', 'attendance', 'shop_branding', 'accounts', 'customers', 'suppliers', 'party_links', 'partners', 'specialties', 'staff_specialties', 'routes', 'labor_rates',
                       'issue_presets', 'commission_rules', 'shop_lists', 'message_templates', 'categories', 'items', 'devices', 'device_proof_names', 'device_costs', 'status_log', 'device_notes', 'device_checks',
                       'quote_decisions', 'repair_steps', 'repair_videos', 'device_ratings', 'shifts', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'profit_distributions', 'payments',
                       'purchases', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'used_devices', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'drawer_closings', 'message_log', 'audit_log', 'shift_late'];
  -- الجداول دي ليها نسخة اتعملت مع التسجيل: بتتطابق بالكود (أو المفتاح) وبتاخد قيم النسخة
  keyed text[] := array['branches', 'accounts', 'routes', 'specialties', 'message_templates', 'labor_rates', 'shop_branding'];
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if s is null or me is null then raise exception 'E_FORBIDDEN'; end if;
  if p_data is null or p_data->>'format' is distinct from 'warsha-backup' or coalesce((p_data->>'version')::int, 0) <> 1 then
    raise exception 'E_BACKUP_FORMAT';
  end if;
  old_shop := (p_data->>'shop_id')::uuid;
  if old_shop is null or old_shop = s then raise exception 'E_BACKUP_FORMAT'; end if;

  -- محل جديد فاضي بس
  if exists (select 1 from public.devices where shop_id = s) or exists (select 1 from public.customers where shop_id = s)
     or exists (select 1 from public.journal_entries where shop_id = s) or exists (select 1 from public.items where shop_id = s)
     or exists (select 1 from public.suppliers where shop_id = s) or exists (select 1 from public.payments where shop_id = s)
     or exists (select 1 from public.purchases where shop_id = s) or exists (select 1 from public.drawer_closings where shop_id = s)
     or exists (select 1 from public.stock_moves where shop_id = s) or exists (select 1 from public.shifts where shop_id = s)
     or exists (select 1 from public.attendance where shop_id = s and deleted_at is null)
     or exists (select 1 from public.stock_counts where shop_id = s and status = 'open')
     or exists (select 1 from public.profiles where shop_id = s and id <> me) then
    raise exception 'E_RESTORE_NOT_EMPTY';
  end if;

  perform set_config('warsha.restore', 'on', true);
  drop table if exists pg_temp._rmap;
  create temp table _rmap(old uuid primary key, new uuid not null) on commit drop;
  insert into _rmap values (old_shop, s);

  -- 1) بيانات المحل نفسه (من غير الخطة والإيقاف واللوجو اللي في Storage)
  sh := p_data->'shops'->0;
  if sh is not null then
    update public.shops set
      name = coalesce(sh->>'name', name), phone = sh->>'phone', address = sh->>'address',
      receipt_terms = coalesce(sh->>'receipt_terms', receipt_terms), warranty_days = coalesce((sh->>'warranty_days')::int, warranty_days),
      country = coalesce(sh->>'country', country), currency = coalesce(sh->>'currency', currency),
      payment_methods = coalesce(array(select jsonb_array_elements_text(sh->'payment_methods')), payment_methods),
      theme = coalesce(sh->>'theme', theme), locale = coalesce(sh->>'locale', locale),
      default_margin_pct = coalesce((sh->>'default_margin_pct')::int, default_margin_pct),
      extras = coalesce(sh->'extras', extras), max_discount_pct = coalesce((sh->>'max_discount_pct')::int, max_discount_pct)
    where id = s;
  end if;

  -- 2) الـ ids الجديدة
  -- صاحب المحل في النسخة = اللي بيسترجع دلوقتي
  select (x->>'id')::uuid into old_owner from jsonb_array_elements(coalesce(p_data->'profiles', '[]')) x
   where x->>'role' = 'owner' order by x->>'created_at' limit 1;
  if old_owner is not null then insert into _rmap values (old_owner, me) on conflict do nothing; end if;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.accounts a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'accounts', '[]')) x on conflict do nothing;
  -- الفرع الرئيسي في النسخة = الفرع الرئيسي للمحل الجديد
  insert into _rmap select (x->>'id')::uuid, public.main_branch(s)
    from jsonb_array_elements(coalesce(p_data->'branches', '[]')) x where (x->>'is_main')::boolean and x->>'deleted_at' is null on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.routes a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'routes', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.specialties a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'specialties', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.message_templates a where a.shop_id = s and a.key = x->>'key'), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'message_templates', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.labor_rates a where a.shop_id = s and a.deleted_at is null and lower(trim(a.issue)) = lower(trim(x->>'issue')) and x->>'deleted_at' is null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'labor_rates', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.shop_branding a where a.shop_id = s), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'shop_branding', '[]')) x on conflict do nothing;
  foreach t in array tabs loop
    insert into _rmap select (x->>'id')::uuid, gen_random_uuid() from jsonb_array_elements(coalesce(p_data->t, '[]')) x where x ? 'id' on conflict do nothing;
  end loop;

  -- 3) الصفوف نفسها بالترتيب
  foreach t in array tabs loop
    rows := '[]'::jsonb;
    for r in select public.restore_remap(x) from jsonb_array_elements(coalesce(p_data->t, '[]')) x loop
      if t = 'profiles' then
        -- صاحب المحل موجود أصلًا. الباقيين موظفين سابقين (من غير حساب دخول)
        continue when (r->>'id')::uuid = me;
        r := r || jsonb_build_object('deleted_at', coalesce(r->>'deleted_at', now()::text));
      elsif t = 'devices' then
        -- كود التتبع (الـ QR) بيفضل زي ما هو، إلا لو مستخدم في المشروع ده (المحل الأصلي لسه هنا)
        if exists (select 1 from public.devices d where d.tracking_token = r->>'tracking_token') then
          r := r || jsonb_build_object('tracking_token', encode(gen_random_bytes(12), 'hex'));
        end if;
      elsif t = 'journal_entries' then
        if r->>'idem_key' is not null and exists (select 1 from public.journal_entries j where j.idem_key = (r->>'idem_key')::uuid) then
          r := r || jsonb_build_object('idem_key', gen_random_uuid());
        end if;
      elsif t = 'accounts' and r->>'kind' = 'cash' and r->>'branch_id' is null then
        -- نسخة من قبل الفروع: الخزن كلها في الفرع الرئيسي
        r := r || jsonb_build_object('branch_id', public.main_branch(s));
      elsif t = 'used_devices' then
        -- رقم بطاقة البائع (في Vault) وصورتها (في Storage) مش جوه النسخة
        r := r || jsonb_build_object('seller_nid_secret', null, 'seller_photo', null);
      elsif t = 'shop_branding' then
        -- اللوجو الملون والحراري جوه الصف نفسه. الملف الأصلي في Storage مش جوه النسخة
        r := r || jsonb_build_object('logo_path', null);
      end if;
      if t = any (keyed) and exists (select 1 from _rmap m where m.new = (r->>'id')::uuid and m.old <> m.new)
         and (t <> 'shop_branding' or exists (select 1 from public.shop_branding b where b.id = (r->>'id')::uuid)) then
        -- موجود من التسجيل: بياخد قيم النسخة
        execute format('select count(*) from public.%I where id = $1', t) into n using (r->>'id')::uuid;
        if n > 0 then
          execute format('update public.%1$I x set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where x.id = $2', t,
            (select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = t and c.column_name not in ('id', 'shop_id')))
            using r, (r->>'id')::uuid;
          continue;
        end if;
      end if;
      rows := rows || jsonb_build_array(r);
    end loop;
    if jsonb_array_length(rows) > 0 then
      -- overriding system value: أرقام القيود (entry_no) بترجع زي ما هي
      execute format('insert into public.%1$I overriding system value select * from jsonb_populate_recordset(null::public.%1$I, $1)', t) using rows;
    end if;
    counts := counts || jsonb_build_object(t, jsonb_array_length(coalesce(p_data->t, '[]')));
  end loop;

  -- 4) عدّاد أرقام الطلبات: من آخر رقم راجع في كل سنة
  -- (لكل فرع: الرقم ممكن يبقى قبله بادئة الفرع B2-2026-0001)
  insert into public.order_counters(shop_id, branch_id, year, last_value)
  select s, branch_id, (regexp_match(order_no, '(\d{4})-(\d+)$'))[1]::int, max((regexp_match(order_no, '(\d{4})-(\d+)$'))[2]::int)
    from public.devices where shop_id = s and order_no ~ '\d{4}-\d+$' group by 2, 3
  on conflict (shop_id, branch_id, year) do update set last_value = greatest(public.order_counters.last_value, excluded.last_value);

  -- 5) التأكد: كل قيد متوازن، ورصيد كل حساب = رصيده في النسخة بالظبط
  select count(*) into bad from (
    select entry_id from public.journal_lines where shop_id = s group by entry_id having sum(debit) <> sum(credit)) x;
  if bad > 0 then raise exception 'E_RESTORE_UNBALANCED'; end if;
  select count(*) into bad from (
    select m.new acc, sum((l->>'debit')::bigint - (l->>'credit')::bigint) b
      from jsonb_array_elements(coalesce(p_data->'journal_lines', '[]')) l join _rmap m on m.old = (l->>'account_id')::uuid group by m.new
  ) x full join (select account_id, sum(debit - credit) b from public.journal_lines where shop_id = s group by account_id) y on y.account_id = x.acc
  where coalesce(x.b, 0) <> coalesce(y.b, 0);
  if bad > 0 then raise exception 'E_RESTORE_MISMATCH'; end if;
  -- وعدد الصفوف في كل جدول (الحسابات والقوالب اللي اتعملت مع التسجيل ممكن تزيد عن النسخة، مش تقل)
  foreach t in array tabs loop
    execute format('select count(*) from public.%I where shop_id = $1', t) into n using s;
    if n < jsonb_array_length(coalesce(p_data->t, '[]')) - (case when t = 'profiles' and old_owner is not null then 1 else 0 end) then
      raise exception 'E_RESTORE_MISMATCH';
    end if;
  end loop;

  perform set_config('warsha.restore', 'off', true);
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, me, 'backup_restore', 'shops', s, jsonb_build_object('from_shop', old_shop, 'generated_at', p_data->>'generated_at', 'counts', counts));
  return jsonb_build_object('restored', true, 'counts', counts);
end $$;

-- ---------- 7) integrity_report: (src: 0037_item_details.sql) + الدفعة المتأخرة ----------
create or replace function public.integrity_report() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); out jsonb := '[]'::jsonb; r record; inv bigint; mv bigint;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  -- 1) قيد مش متوازن، أو ناقص طرف (أقل من سطرين)
  for r in select e.id, e.entry_no, coalesce(sum(l.debit), 0) - coalesce(sum(l.credit), 0) diff, count(l.id) n
           from public.journal_entries e left join public.journal_lines l on l.entry_id = e.id
           where e.shop_id = s group by e.id having coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) or count(l.id) < 2 loop
    out := out || jsonb_build_array(jsonb_build_object('kind', case when r.n < 2 then 'entry_missing_side' else 'entry_unbalanced' end, 'amount', abs(r.diff), 'entry_id', r.id, 'entry_no', r.entry_no));
  end loop;
  -- 2) قيمة المخزون في الدفتر = مجموع حركات المخزون
  select coalesce(sum(l.debit - l.credit), 0) into inv from public.journal_lines l join public.accounts a on a.id = l.account_id where a.shop_id = s and a.kind = 'inventory';
  select coalesce(sum(m.value), 0) into mv from public.stock_moves m where m.shop_id = s;
  if inv <> mv then out := out || jsonb_build_array(jsonb_build_object('kind', 'inventory_ledger', 'amount', abs(inv - mv), 'ledger', inv, 'stock', mv)); end if;
  -- 3) كل صنف: الكمية مش بالسالب، ومفيش قيمة من غير كمية، ومفيش قيمة بالسالب
  for r in select i.id, i.name, coalesce(sum(m.qty), 0) q, coalesce(sum(m.value), 0) v from public.items i left join public.stock_moves m on m.item_id = i.id
           where i.shop_id = s group by i.id
           -- (0037) كمية بالسالب مسموحة بقدر البيع اللي لسه محتاج تسوية بس
           having coalesce(sum(m.qty), 0) + (select coalesce(sum(u.qty - u.settled), 0) from public.uncosted_sales u where u.item_id = i.id and u.deleted_at is null and u.settled < u.qty and not exists (select 1 from public.journal_entries rv where rv.reverses_id = u.entry_id)) < 0
              or (coalesce(sum(m.qty), 0) = 0 and coalesce(sum(m.value), 0) <> 0) or coalesce(sum(m.value), 0) < 0 loop
    out := out || jsonb_build_array(jsonb_build_object('kind', 'item_value', 'amount', abs(r.v), 'item_id', r.id, 'item', r.name, 'qty', r.q, 'value', r.v));
  end loop;
  -- 4) كل حركة مخزون بقيمتها في قيد على حساب المخزون بنفس المبلغ
  for r in select m.entry_id, e.entry_no, sum(m.value) mvv,
                  (select coalesce(sum(l.debit - l.credit), 0) from public.journal_lines l join public.accounts a on a.id = l.account_id where l.entry_id = m.entry_id and a.kind = 'inventory') lv
           from public.stock_moves m join public.journal_entries e on e.id = m.entry_id where m.shop_id = s group by m.entry_id, e.entry_no loop
    if r.mvv <> r.lv then out := out || jsonb_build_array(jsonb_build_object('kind', 'stock_entry', 'amount', abs(r.mvv - r.lv), 'entry_id', r.entry_id, 'entry_no', r.entry_no)); end if;
  end loop;
  -- 5) كل دفعة مبلغها = المبلغ اللي دخل الخزنة في قيدها (0110: + اللي اترجع من زيادة القفلة في الدفعة المتأخرة)
  for r in select p.id, p.amount, p.entry_id, e.entry_no,
                  (select coalesce(sum(l.debit), 0) from public.journal_lines l join public.accounts a on a.id = l.account_id where l.entry_id = p.entry_id and (a.kind = 'cash' or a.code = 'overage')) cash
           from public.payments p join public.journal_entries e on e.id = p.entry_id where p.shop_id = s loop
    if r.cash <> r.amount then out := out || jsonb_build_array(jsonb_build_object('kind', 'payment_entry', 'amount', abs(r.cash - r.amount), 'entry_id', r.entry_id, 'entry_no', r.entry_no)); end if;
  end loop;
  -- 6) حسابات العملاء والموردين والموظفين: كل سطر عليه طرف (عشان رصيد كل واحد = كشف حسابه)
  for r in select l.entry_id, e.entry_no, sum(l.debit + l.credit) amt from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
           where l.shop_id = s and a.kind in ('receivable', 'payable', 'advances', 'salaries', 'partner_capital', 'partner_current') and l.party_id is null group by l.entry_id, e.entry_no loop
    out := out || jsonb_build_array(jsonb_build_object('kind', 'party_missing', 'amount', r.amt, 'entry_id', r.entry_id, 'entry_no', r.entry_no));
  end loop;
  -- 7) كل سطر في نفس محل القيد
  for r in select l.entry_id, e.entry_no from public.journal_lines l join public.journal_entries e on e.id = l.entry_id where e.shop_id = s and l.shop_id <> e.shop_id group by 1, 2 loop
    out := out || jsonb_build_array(jsonb_build_object('kind', 'shop_mismatch', 'amount', 0, 'entry_id', r.entry_id, 'entry_no', r.entry_no));
  end loop;
  return out;
end $$;

-- ---------- 8) day_cash_report: (src: 0087_private_finance.sql) + الدفعة المتأخرة في التحصيل ----------
create or replace function public.day_cash_report(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  lvl integer := public.private_level();
begin
  perform public.grant_require('finance', 'view');
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then
    p_branch := public.op_branch();
    -- موظف من غير فرع: ما يشوفش خزن المحل كله
    if p_branch is null then raise exception 'E_FORBIDDEN'; end if;
  end if;
  with boxes as (
    select a.id, a.code, a.name, a.method, a.branch_id from public.accounts a
    where a.shop_id = s and a.kind = 'cash' and (p_branch is null or a.branch_id = p_branch)
  ),
  mv as (
    select l.account_id, e.id as entry_id, e.entry_no, e.source_type, e.memo, e.occurred_at, l.debit, l.credit,
           -- الإلغاء اللي حصل بعد الفترة ما يغيّرش تقرير يوم قديم
           (e.reverses_id is not null or exists (select 1 from public.journal_entries r where r.reverses_id = e.id and r.occurred_at < p_to)) as cancelled
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and l.account_id in (select id from boxes) and e.occurred_at >= p_from and e.occurred_at < p_to
  ),
  -- طريقة الدفع = طريقة الخزنة (record_payment بيسجل p_method، بس الواجهة ما بتبعتهوش، فهي نفس طريقة الخزنة)
  -- شيك العميل: بيتحسب تحصيل يوم ما يتصرف (cheque_clear لخزنة = فلوس دخلت). شيك المورد بيخرج من الخزنة (دائن) فما بيدخلش
  -- 0110: الجزء من الدفعة المتأخرة اللي اترجع من زيادة القفلة تحصيل في يومه، ومالوش سطر خزنة (الخزنة خدته في القفلة).
  -- بيدخل في التحصيل بس، مش في حركة الخزنة، عشان ما يتحسبش مرتين
  got as (
    select m.account_id, m.source_type, m.debit, m.credit from mv m where not m.cancelled
    union all
    select p.cashbox_id, 'payment', x.from_overage, 0
    from public.shift_late x join public.payments p on p.entry_id = x.entry_id join public.journal_entries e on e.id = x.entry_id
    where x.shop_id = s and x.from_overage > 0 and p.cashbox_id in (select id from boxes) and e.occurred_at >= p_from and e.occurred_at < p_to
      and not exists (select 1 from public.journal_entries r where r.reverses_id = e.id and r.occurred_at < p_to)
  ),
  col as (
    select b.method,
           coalesce(sum(m.debit) filter (where m.source_type = 'payment'), 0)::bigint as payments,
           coalesce(sum(m.debit) filter (where m.source_type = 'sale'), 0)::bigint as sales,
           coalesce(sum(m.debit) filter (where m.source_type = 'cheque_clear'), 0)::bigint as cheques,
           coalesce(sum(m.credit) filter (where m.source_type = 'sale_return'), 0)::bigint as refunds
    from got m join boxes b on b.id = m.account_id
    where m.source_type in ('payment', 'sale', 'cheque_clear', 'sale_return')
    group by b.method
  )
  select jsonb_build_object(
    'branch', p_branch,
    'collections', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'payments', payments, 'sales', sales, 'cheques', cheques, 'refunds', refunds,
        'total', payments + sales + cheques - refunds) order by method) from col where payments + sales + cheques + refunds > 0), '[]'::jsonb),
    'cashboxes', coalesce((select jsonb_agg(x order by x ->> 'code' nulls last, x ->> 'name') from (
      select jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'method', b.method, 'branch_id', b.branch_id,
        'opening', o.opening, 'in', coalesce(t.d, 0), 'out', coalesce(t.c, 0), 'closing', o.opening + coalesce(t.d, 0) - coalesce(t.c, 0),
        'entries', coalesce((select jsonb_agg(jsonb_build_object('entry_id', m.entry_id, 'entry_no', m.entry_no, 'source_type', case when h.hide then 'private' else m.source_type end,
            'memo', case when not h.hide then m.memo end, 'at', m.occurred_at, 'in', m.debit, 'out', m.credit, 'cancelled', m.cancelled) order by m.occurred_at, m.entry_no)
          from mv m cross join lateral (select lvl < public.private_entry(m.entry_id) as hide) h where m.account_id = b.id), '[]'::jsonb)) as x
      from boxes b
      cross join lateral (select coalesce(sum(l.debit - l.credit), 0)::bigint as opening from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                          where l.account_id = b.id and e.occurred_at < p_from) o
      left join lateral (select sum(m.debit)::bigint as d, sum(m.credit)::bigint as c from mv m where m.account_id = b.id) t on true
      -- الخزنة اللي ما اتحركتش ورصيدها صفر ما بتظهرش
      where o.opening <> 0 or t.d is not null) y), '[]'::jsonb)
  ) into res;
  return res;
end $$;
