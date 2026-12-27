-- 0106: طرق إثبات العميل في الاستلام والتسليم: اسم مكتوب (typed)، أو توقيع على شاشة المحل (drawn)، أو توقيع من موبايل العميل (remote).
-- إضافة بس، وآمن يتشغّل لوحده: أي نسخة قديمة من البرنامج بتفضل شغالة زي ما هي. الإلزام نفسه في 0107.
-- الاسم ما بيتخزنش في devices: الفني بيقرا الجدول ده، وقاعدة المشروع إنه ما يشوفش بيانات عملاء (قرار صاحب المشروع 27 ديسمبر 2026).
-- عمودين *_attestation_name مدخل بس: الـ trigger بينقل الاسم لـ device_proof_names (صاحب المحل والاستقبال بس) وبيفضّيهم في نفس العملية.

alter table public.devices add column if not exists intake_attestation text;
alter table public.devices add column if not exists intake_attestation_name text;
alter table public.devices add column if not exists delivery_attestation text;
alter table public.devices add column if not exists delivery_attestation_name text;

-- إثبات واحد: الاسم من غير صورة، والتوقيع بصورة. والصفوف القديمة (صورة من غير طريقة) زي ما هي
alter table public.devices drop constraint if exists devices_intake_proof;
alter table public.devices add constraint devices_intake_proof check (
  intake_attestation is null or (intake_attestation = 'typed' and intake_signature is null)
  or (intake_attestation in ('drawn', 'remote') and intake_signature is not null));
alter table public.devices drop constraint if exists devices_delivery_proof;
alter table public.devices add constraint devices_delivery_proof check (
  delivery_attestation is null or (delivery_attestation = 'typed' and delivery_signature is null)
  or (delivery_attestation in ('drawn', 'remote') and delivery_signature is not null));
alter table public.devices drop constraint if exists devices_proof_name_moved;
alter table public.devices add constraint devices_proof_name_moved check (intake_attestation_name is null and delivery_attestation_name is null);

create table if not exists public.device_proof_names (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  -- deferrable: الاسم بيتكتب من trigger قبل ما صف الجهاز نفسه يتسجل (نفس العملية)
  device_id uuid not null references public.devices(id) deferrable initially deferred,
  kind text not null check (kind in ('intake', 'delivery')),
  name text not null check (length(trim(name)) between 2 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (device_id, kind)
);
alter table public.device_proof_names enable row level security;
revoke all on public.device_proof_names from public, anon, authenticated;
grant select on public.device_proof_names to authenticated;
-- نفس اللي يشوف العميل (customers): صاحب المحل والاستقبال بصلاحية العملاء أو الاستلام، وللأجهزة اللي يشوفها بس. والكتابة من الـ trigger بس
drop policy if exists device_proof_names_select on public.device_proof_names;
create policy device_proof_names_select on public.device_proof_names for select to authenticated using (
  shop_id = (select public.current_shop_id())
  and (select public.current_app_role()) in ('owner', 'reception')
  and ((select public.has_perm('customers', 'view')) or (select public.has_perm('intake', 'add')))
  and exists (select 1 from public.devices d where d.id = device_id));
drop trigger if exists set_updated_at on public.device_proof_names;
create trigger set_updated_at before update on public.device_proof_names for each row execute function public.tg_set_updated_at();
drop trigger if exists block_delete on public.device_proof_names;
create trigger block_delete before delete on public.device_proof_names for each row execute function public.tg_block_delete();

-- ---------- مرة واحدة بس، والطريقة والاسم زي الصورة ----------
create or replace function public.tg_delivery_signature() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.delivery_signature is not distinct from old.delivery_signature and new.delivery_attestation is not distinct from old.delivery_attestation
     and new.delivery_attestation_name is null then return new; end if;
  if public.restoring() then return new; end if;
  -- مرة واحدة بس، ومع التسليم أو بعده، ومن الاستقبال أو صاحب المحل
  if old.delivery_signature is not null or old.delivery_attestation is not null then raise exception 'E_RECEIPT_IMMUTABLE'; end if;
  if new.status <> 'delivered' then raise exception 'E_NOT_DELIVERED'; end if;
  if public.current_app_role() not in ('owner', 'reception') then raise exception 'E_FORBIDDEN'; end if;
  return new;
end $$;
drop trigger if exists zz_delivery_signature on public.devices;
create trigger zz_delivery_signature before update of delivery_signature, delivery_attestation, delivery_attestation_name on public.devices
  for each row execute function public.tg_delivery_signature();

-- إثبات الاستلام بيتكتب مع الجهاز نفسه وما بيتغيّرش بعدها
create or replace function public.tg_intake_signature() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.intake_signature is not distinct from old.intake_signature and new.intake_attestation is not distinct from old.intake_attestation
     and new.intake_attestation_name is null then return new; end if;
  if public.restoring() then return new; end if;
  raise exception 'E_RECEIPT_IMMUTABLE';
end $$;
drop trigger if exists zz_intake_signature on public.devices;
create trigger zz_intake_signature before update of intake_signature, intake_attestation, intake_attestation_name on public.devices
  for each row execute function public.tg_intake_signature();

-- الاسم المكتوب: بيتراجع وبيتنقل للجدول المقفول. typed من غير اسم مرفوض، واسم مع صورة أو مع طريقة تانية مرفوض
create or replace function public.tg_proof_store() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; route text; was text; nm text; sig text;
begin
  if public.restoring() then return new; end if;
  foreach k in array array['intake', 'delivery'] loop
    was := null;
    if k = 'intake' then
      route := new.intake_attestation; nm := new.intake_attestation_name; sig := new.intake_signature;
      if tg_op = 'UPDATE' then was := old.intake_attestation; end if;
    else
      route := new.delivery_attestation; nm := new.delivery_attestation_name; sig := new.delivery_signature;
      if tg_op = 'UPDATE' then was := old.delivery_attestation; end if;
    end if;
    continue when nm is null and (route is distinct from 'typed' or was = 'typed');
    if sig is not null or route is distinct from 'typed' then raise exception 'E_PROOF_CONFLICT'; end if;
    if coalesce(length(trim(nm)), 0) not between 2 and 120 then raise exception 'E_SIGNATURE_REQUIRED'; end if;
    insert into public.device_proof_names(shop_id, device_id, kind, name) values (new.shop_id, new.id, k, trim(nm));
  end loop;
  new.intake_attestation_name := null;
  new.delivery_attestation_name := null;
  return new;
end $$;
drop trigger if exists zz_proof_store on public.devices;
create trigger zz_proof_store before insert or update on public.devices for each row execute function public.tg_proof_store();

-- القاعدة تقدر على إيه: البرنامج بيسأل السؤال ده الأول، فالنشر قبل ملف SQL ما بيكسرش حاجة. 0107 بيغيّر الرد
create or replace function public.proof_caps() returns jsonb
language sql stable set search_path = public as $$ select jsonb_build_object('schema', true, 'rpc', false, 'remote', false) $$;
revoke execute on function public.proof_caps() from public, anon;
grant execute on function public.proof_caps() to authenticated;

-- ---------- دين العملاء لقايمة العملاء ----------
-- الحساب نفسه (src: 0093 customer_money من غير أي تغيير) في دالة داخلية واحدة، فالتنبيه والقايمة عمرهم ما يختلفوا
create or replace function public.customer_money_rows(p_customer uuid)
returns table (customer_id uuid, debt bigint, deposits bigint, credit bigint)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); br uuid := public.party_branch();
begin
  return query
  with ar as (
    select l.party_id as cid,
           case when public.account_sign(a.type) = 1 then l.debit - l.credit else l.credit - l.debit end as amt,
           e.device_id
    from public.journal_lines l
    join public.accounts a on a.id = l.account_id
    join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and a.kind = 'receivable' and l.party_type = 'customer'
      and (p_customer is null or l.party_id = p_customer)
      and (br is null or e.branch_id = br)
  ), tagged as (
    select ar.cid, ar.amt,
           (ar.device_id is not null
            and exists (select 1 from public.devices dv where dv.id = ar.device_id and dv.delivered_at is null and dv.deleted_at is null)
            and not exists (
              select 1 from public.journal_entries d
              where d.shop_id = s and d.source_type = 'delivery' and d.source_id = ar.device_id
                and not exists (select 1 from public.journal_entries r where r.reverses_id = d.id))) as is_open
    from ar
  ), sums as (
    select t.cid,
           coalesce(sum(t.amt) filter (where t.is_open), 0) as open_bal,
           coalesce(sum(t.amt) filter (where not t.is_open), 0) as rest
    from tagged t group by t.cid
  )
  -- العربون = اللي اتدفع على أجهزة مفتوحة. لو رصيدها موجب (مش متوقع) بيتحسب دين عادي، عشان ما يختفيش
  select x.cid,
         greatest(x.rest + greatest(x.open_bal, 0), 0)::bigint,
         greatest(-x.open_bal, 0)::bigint,
         case when br is null then greatest(-(x.rest + greatest(x.open_bal, 0)), 0) else 0 end::bigint
  from sums x
  where x.rest <> 0 or x.open_bal <> 0;
end $$;
revoke execute on function public.customer_money_rows(uuid) from public, anon, authenticated;

create or replace function public.customer_money(p_customer uuid default null)
returns table (customer_id uuid, debt bigint, deposits bigint, credit bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.grant_require('customers', 'view');
  if p_customer is null then perform public.grant_require('finance', 'view'); end if;
  return query select * from public.customer_money_rows(p_customer);
end $$;

-- الدين بس لكل عميل (من غير عربون ولا رصيد) لأي حد معاه صلاحية العملاء، بفرع الموظف زي customer_money
create or replace function public.customers_owed() returns table (customer_id uuid, debt bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.grant_require('customers', 'view');
  return query select r.customer_id, r.debt from public.customer_money_rows(null) r where r.debt > 0;
end $$;
revoke execute on function public.customers_owed() from public, anon;
grant execute on function public.customers_owed() to authenticated;

-- ---------- النسخة الاحتياطية والاسترجاع: + device_proof_names ----------
-- backup_snapshot: (src: 0104_cash_shifts.sql) + device_proof_names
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
                           'repair_videos', 'device_ratings', 'issue_presets', 'partners', 'profit_distributions', 'party_links', 'shop_lists', 'audit_log'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.shop_id = $1', t) into rows using p_shop;
    res := res || jsonb_build_object(t, rows);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('device_id', device_id, 'kind', kind, 'erased_at', erased_at)), '[]'::jsonb)
    into rows from public.device_passcodes where shop_id = p_shop;
  return res || jsonb_build_object('device_passcodes', rows);
end $$;

-- restore_backup: (src: 0104_cash_shifts.sql) + device_proof_names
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
                       'purchases', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'used_devices', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'drawer_closings', 'message_log', 'audit_log'];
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
