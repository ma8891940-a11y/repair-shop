-- 0109: (1) الشيك اللي اتصرف بالغلط بيرجع "منتظر" بقيد عكسي لقيد الصرف، والقاعدة هي اللي بتسمح بالقيد العكسي ده لوحده.
-- (2) الدفعة الزيادة بتترفض من القاعدة نفسها، مش من الشاشة بس: سقف الجهاز = الباقي عليه، وسقف الدفعة على الحساب = دين العميل
--     من غير العربون (نفس رقم customer_money 0093)، وجهاز لسه من غير تكلفة نهائية = عربون من غير سقف.
-- التجاوز بمعامل صريح p_allow_overpay (الشاشة بتبعته لما المستخدم يوافق)، وبيتسجل في سجل النشاط.
-- ما اتغيّرش: شكل القيد، والجداول، وقواعد الخزنة، وحالة الشيك وهي pending/bounced.

-- ---------- 1) دين العميل من غير العربون، على المحل كله (داخلية: record_payment بس) ----------
-- نفس حساب customer_money (0093) بالظبط، بس من غير فلتر فرع ومن غير صلاحيات شاشة: الحماية على مستوى المحل كله
create or replace function public.customer_owed(p_customer uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); v bigint;
begin
  if s is null then raise exception 'E_NO_SHOP'; end if;
  with ar as (
    select (case when public.account_sign(a.type) = 1 then l.debit - l.credit else l.credit - l.debit end) as amt, e.device_id
    from public.journal_lines l
    join public.accounts a on a.id = l.account_id
    join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and a.kind = 'receivable' and l.party_type = 'customer' and l.party_id = p_customer
  ), tagged as (
    select ar.amt,
           (ar.device_id is not null
            and exists (select 1 from public.devices dv where dv.id = ar.device_id and dv.delivered_at is null and dv.deleted_at is null)
            and not exists (
              select 1 from public.journal_entries d
              where d.shop_id = s and d.source_type = 'delivery' and d.source_id = ar.device_id
                and not exists (select 1 from public.journal_entries r where r.reverses_id = d.id))) as is_open
    from ar
  )
  select greatest(coalesce(sum(amt) filter (where not is_open), 0)
                + greatest(coalesce(sum(amt) filter (where is_open), 0), 0), 0)
    into v
  from tagged;
  return v;
end $$;
revoke execute on function public.customer_owed(uuid) from public, anon, authenticated;

-- ---------- 2) فك قفل الشيك ----------
create or replace function public.cheque_unclear(p_op uuid, p_cheque uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.cheques;
  e uuid;
  lines jsonb;
  dev uuid;
begin
  perform public.cheque_require();
  if nullif(trim(p_reason), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  e := public.ledger_idem(p_op);
  if e is not null then return e; end if;
  -- نفس المحل، وقفل الصف، والفرع اتثبت على فرع الشيك (زي cheque_clear)
  c := public.cheque_lock(p_cheque);
  if c.status <> 'cleared' or c.settle_entry_id is null then raise exception 'E_CHEQUE_NOT_CLEARED'; end if;
  perform public.entry_require(c.settle_entry_id);
  if exists (select 1 from public.journal_entries r where r.reverses_id = c.settle_entry_id) then raise exception 'E_ALREADY_REVERSED'; end if;
  select device_id into dev from public.journal_entries where id = c.settle_entry_id;
  select jsonb_agg(public.ledger_line(account_id, credit, debit, party_type, party_id)) into lines
  from public.journal_lines where entry_id = c.settle_entry_id;
  -- الاستثناء الوحيد في tg_no_cheque_reversal بيمشي على العلامة دي، جوه نفس العملية بس
  perform set_config('app.cheque_unclear', c.settle_entry_id::text, true);
  e := public.ledger_post('reversal', c.id, left(trim(p_reason), 300), lines, dev, p_op, c.settle_entry_id);
  perform set_config('app.cheque_unclear', '', true);
  update public.cheques
    set status = 'pending', settle_entry_id = null, settled_at = null,
        note = left(concat_ws(' · ', note, 'فك القفل: ' || trim(p_reason)), 300)
  where id = c.id;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, before, after)
  values (c.shop_id, auth.uid(), 'cheque_unclear', 'cheques', c.id, to_jsonb(c),
          jsonb_build_object('reversal_id', e, 'reason', left(trim(p_reason), 300)));
  return e;
end $$;
revoke execute on function public.cheque_unclear(uuid, uuid, text) from public, anon;
grant execute on function public.cheque_unclear(uuid, uuid, text) to authenticated;

-- ---------- 3) tg_no_cheque_reversal: (src: 0063_cheques.sql) + استثناء فك القفل ----------
create or replace function public.tg_no_cheque_reversal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- نسخة احتياطية فيها شيك اتفك قفله: القيد العكسي بتاعه لازم يرجع زي ما هو (نفس استثناء 0023)
  if public.restoring() then return new; end if;
  if new.reverses_id is not null and coalesce(current_setting('app.cheque_unclear', true), '') = new.reverses_id::text then
    return new;
  end if;
  if new.reverses_id is not null and exists (
    select 1 from public.journal_entries o where o.id = new.reverses_id and o.source_type in ('cheque_in', 'cheque_out', 'cheque_clear', 'cheque_bounce')) then
    raise exception 'E_CHEQUE_REVERSAL';
  end if;
  return new;
end $$;
-- التريجر نفسه (a_no_cheque_reversal) زي ما هو: الدالة بس اللي اتغيّرت، فإعادة تشغيل الملف آمنة

-- ---------- 4) record_payment: (src: 0071_device_children.sql) + سقف الدفعة ----------
-- التوقيع زاد باراميتر، فالنسخة القديمة بتتشال (غير كده تبقى نسختين والنداء بـ7 باراميترز يبقى ملخبط)
drop function if exists public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text);
create or replace function public.record_payment(p_id uuid, p_customer uuid, p_cashbox uuid, p_amount bigint, p_device uuid default null, p_method text default null, p_note text default null, p_allow_overpay boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  e uuid;
  dev public.devices;
  fc integer;
  cap bigint;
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
  e := public.ledger_post('payment', p_id, p_note, jsonb_build_array(
    public.ledger_line(cb.id, p_amount, 0),
    public.ledger_line(public.ledger_acc('ar'), 0, p_amount, 'customer', p_customer)
  ), p_device, p_id);
  insert into public.payments(id, shop_id, customer_id, device_id, cashbox_id, method, amount, entry_id, created_by)
  values (p_id, cb.shop_id, p_customer, p_device, cb.id, coalesce(p_method, cb.method), p_amount, e, auth.uid());
  return e;
end $$;
revoke execute on function public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text, boolean) from public, anon;
grant execute on function public.record_payment(uuid, uuid, uuid, bigint, uuid, text, text, boolean) to authenticated;

-- ---------- 5) edit_entry: تصحيح دفعة موجودة مش دفعة جديدة، فمايتوقفش على سقف الدفعة ----------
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
  perform public.reverse_entry(p_entry, p_reason);
  case o.source_type
    when 'payment' then e := public.record_payment(nid, (p_new ->> 'customer')::uuid, (p_new ->> 'cashbox')::uuid, amt, (p_new ->> 'device')::uuid, p_new ->> 'method', note, true);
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
