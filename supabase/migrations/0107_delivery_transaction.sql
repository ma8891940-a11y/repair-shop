-- 0107: التسليم وإثباته عملية واحدة، والقاعدة بترفض استلام أو تسليم من غير إثبات، والتوقيع من موبايل العميل برابط 5 دقايق.
-- محتاج 0106 قبله.

-- ---------- طلبات التوقيع من موبايل العميل ----------
create table if not exists public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  device_id uuid not null,  -- من غير FK عن قصد: في الاستلام الطلب بيتعمل قبل الجهاز نفسه
  kind text not null check (kind in ('intake', 'delivery')),
  token text not null unique check (length(token) = 32),
  expires_at timestamptz not null,
  signed_at timestamptz,
  signature text check (signature is null or (signature like 'data:image/png;base64,%' and length(signature) < 300000)),
  used_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists signature_requests_live on public.signature_requests(device_id, kind) where used_at is null and deleted_at is null;
-- من غير أي policy: الدوال اللي تحت بس هي اللي بتوصل للجدول
alter table public.signature_requests enable row level security;
revoke all on public.signature_requests from public, anon, authenticated;
drop trigger if exists set_updated_at on public.signature_requests;
create trigger set_updated_at before update on public.signature_requests for each row execute function public.tg_set_updated_at();
drop trigger if exists block_delete on public.signature_requests;
create trigger block_delete before delete on public.signature_requests for each row execute function public.tg_block_delete();

create or replace function public.signature_request_start(p_device uuid, p_kind text)
returns table(id uuid, token text, expires_at timestamptz)
-- extensions: فيها gen_random_bytes على Supabase
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare s uuid := public.current_shop_id(); st public.device_status; r public.signature_requests;
begin
  if s is null or coalesce(public.current_app_role()::text, '') not in ('owner', 'reception') then raise exception 'E_FORBIDDEN'; end if;
  if p_device is null or p_kind is null or p_kind not in ('intake', 'delivery') then raise exception 'E_BAD_INPUT'; end if;
  if p_kind = 'delivery' then
    select d.status into st from public.devices d where d.id = p_device and d.shop_id = s and d.deleted_at is null;
    if not found then raise exception 'E_NOT_FOUND'; end if;
    perform public.device_require(p_device, 'edit');
    if st = 'delivered' then raise exception 'E_DELIVERED'; end if;
  else
    if public.has_perm('intake', 'add') is not true then raise exception 'E_FORBIDDEN'; end if;
    if exists (select 1 from public.devices d where d.id = p_device) then raise exception 'E_DEVICE_EXISTS'; end if;
  end if;
  -- رابط واحد شغال في نفس الوقت
  update public.signature_requests q set deleted_at = now(), signature = null
    where q.shop_id = s and q.device_id = p_device and q.kind = p_kind and q.used_at is null and q.deleted_at is null;
  insert into public.signature_requests(shop_id, device_id, kind, token, expires_at, created_by)
  values (s, p_device, p_kind, encode(gen_random_bytes(16), 'hex'), now() + interval '5 minutes', auth.uid()) returning * into r;
  return query select r.id, r.token, r.expires_at;
end $$;

-- الطلب بتاع محلي (داخلي)
create or replace function public.signature_request_mine(p_id uuid) returns public.signature_requests
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests;
begin
  if coalesce(public.current_app_role()::text, '') not in ('owner', 'reception') then raise exception 'E_FORBIDDEN'; end if;
  select * into r from public.signature_requests q where q.id = p_id and q.shop_id = public.current_shop_id() for update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  return r;
end $$;

-- الخمس دقايق لتوقيع العميل. اللي وقّع في آخر ثانية: المحل معاه دقيقة كمان ياخد التوقيع
create or replace function public.signature_request_dead(r public.signature_requests) returns boolean
language sql stable set search_path = public as $$
  select r.deleted_at is not null or r.expires_at + case when r.signed_at is null then interval '0' else interval '1 minute' end <= now()
$$;

-- الحالة بس، من غير الصورة
create or replace function public.signature_request_state(p_id uuid) returns table(state text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests := public.signature_request_mine(p_id);
begin
  return query select case when r.used_at is not null then 'used' when public.signature_request_dead(r) then 'expired'
    when r.signed_at is not null then 'signed' else 'pending' end, r.expires_at;
end $$;

-- الصورة بترجع مرة واحدة، وبعدها ما بتفضلش هنا (مكانها صف الجهاز)
create or replace function public.signature_request_take(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests := public.signature_request_mine(p_id);
begin
  if r.used_at is not null then raise exception 'E_SIGN_USED'; end if;
  if public.signature_request_dead(r) then raise exception 'E_SIGN_EXPIRED'; end if;
  if r.signed_at is null then raise exception 'E_SIGN_PENDING'; end if;
  update public.signature_requests q set used_at = now(), signature = null where q.id = r.id;
  return r.signature;
end $$;

-- صفحة العميل العامة: اسم المحل ونوع التوقيع والوقت بس. رابط غلط أو منتهي = نتيجة فاضية، والمحاولة بتتحسب في حد المحاولات
create or replace function public.sign_page(p_token text) returns table(shop_name text, kind text, expires_at timestamptz, signed boolean)
language plpgsql security definer set search_path = public as $$
declare k text := public.tracking_guard(null);
begin
  return query select sh.name, q.kind, q.expires_at, q.signed_at is not null
    from public.signature_requests q join public.shops sh on sh.id = q.shop_id and sh.deleted_at is null and sh.suspended_at is null
    where length(p_token) = 32 and q.token = p_token and q.deleted_at is null and q.expires_at > now();
  if not found then insert into public.tracking_attempts(client_key, order_no, success) values (k, null, false); end if;
end $$;

-- رمز مش معروف: false من غير خطأ (الخطأ كان هيلغي تسجيل المحاولة)
create or replace function public.sign_submit(p_token text, p_image text) returns boolean
language plpgsql security definer set search_path = public as $$
declare k text := public.tracking_guard(null); r public.signature_requests;
begin
  select q.* into r from public.signature_requests q join public.shops sh on sh.id = q.shop_id and sh.deleted_at is null and sh.suspended_at is null
    where length(p_token) = 32 and q.token = p_token and q.deleted_at is null;
  if not found then
    insert into public.tracking_attempts(client_key, order_no, success) values (k, null, false);
    return false;
  end if;
  if p_image is null or length(p_image) >= 300000 or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' then raise exception 'E_BAD_INPUT'; end if;
  update public.signature_requests q set signature = p_image, signed_at = now()
    where q.id = r.id and q.signed_at is null and q.used_at is null and q.deleted_at is null and q.expires_at > now();
  if found then return true; end if;
  if r.signed_at is null and r.expires_at <= now() then raise exception 'E_SIGN_EXPIRED'; end if;
  raise exception 'E_SIGN_USED';
end $$;

revoke execute on function public.signature_request_mine(uuid), public.signature_request_dead(public.signature_requests) from public, anon, authenticated;
revoke execute on function public.signature_request_start(uuid, text), public.signature_request_state(uuid), public.signature_request_take(uuid) from public, anon;
grant execute on function public.signature_request_start(uuid, text), public.signature_request_state(uuid), public.signature_request_take(uuid) to authenticated;
revoke execute on function public.sign_page(text), public.sign_submit(text, text) from public;
grant execute on function public.sign_page(text), public.sign_submit(text, text) to anon, authenticated;

-- ---------- إثبات واحد بالظبط: مش صفر ومش اتنين ----------
create or replace function public.proof_check(p_sig text, p_route text, p_name text) returns text
language plpgsql immutable set search_path = public as $$
begin
  if p_sig is not null and (p_route = 'typed' or p_name is not null) then raise exception 'E_PROOF_CONFLICT'; end if;
  -- صورة من غير طريقة (نسخة أقدم من البرنامج): الطريقة بتتسجل لوحدها
  if p_sig is not null then return coalesce(p_route, 'drawn'); end if;
  if p_route is distinct from 'typed' or coalesce(length(trim(p_name)), 0) not between 2 and 120 then raise exception 'E_SIGNATURE_REQUIRED'; end if;
  return p_route;
end $$;
revoke execute on function public.proof_check(text, text, text) from public, anon, authenticated;

create or replace function public.tg_proof_required() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.restoring() or coalesce(current_setting('app.no_proof', true), '') = 'on' then return new; end if;  -- الاسترجاع، وبيانات التجربة
  if tg_op = 'INSERT' then
    new.intake_attestation := public.proof_check(new.intake_signature, new.intake_attestation, new.intake_attestation_name);
    -- إثبات التسليم ما ينفعش يتزرع مع الاستلام
    if new.delivery_signature is not null or new.delivery_attestation is not null or new.delivery_attestation_name is not null then raise exception 'E_NOT_DELIVERED'; end if;
    return new;
  end if;
  -- جهاز عليه إثبات من تسليم قديم (مرتجع ضمان): بيفضل زي ما هو
  if old.delivery_signature is not null or old.delivery_attestation is not null then return new; end if;
  if (new.status = 'delivered' and old.status is distinct from 'delivered') or new.delivery_signature is not null then
    new.delivery_attestation := public.proof_check(new.delivery_signature, new.delivery_attestation, new.delivery_attestation_name);
  end if;
  return new;
end $$;
drop trigger if exists zz_proof_required on public.devices;
create trigger zz_proof_required before insert or update on public.devices for each row execute function public.tg_proof_required();

-- ---------- التسليم وإثباته في جملة واحدة ----------
-- كل قواعد التسليم (الانتقال، والتكلفة النهائية، والسداد، والضمان، والإيراد) في الـ triggers زي ما هي
create or replace function public.deliver_device(p_device uuid, p_signature text default null, p_attestation text default null, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- الدالة بتعدّي الـ RLS، فنفس شروط devices_update (المحل والفرع) وperm_devices_update (صلاحية التعديل) هنا
  if not exists (select 1 from public.devices d where d.id = p_device and d.shop_id = public.current_shop_id() and d.deleted_at is null
                 and d.branch_id in (select unnest(public.my_branch_ids()))) then raise exception 'E_NOT_FOUND'; end if;
  perform public.device_require(p_device, 'edit');
  update public.devices d set status = 'delivered',
    delivery_signature = case when d.delivery_signature is null and d.delivery_attestation is null then p_signature else d.delivery_signature end,
    delivery_attestation = case when d.delivery_signature is null and d.delivery_attestation is null then p_attestation else d.delivery_attestation end,
    delivery_attestation_name = case when d.delivery_signature is null and d.delivery_attestation is null then p_name end
  where d.id = p_device and d.shop_id = public.current_shop_id();
end $$;
revoke execute on function public.deliver_device(uuid, text, text, text) from public, anon;
grant execute on function public.deliver_device(uuid, text, text, text) to authenticated;

-- deliver_on_credit: (src: 0012_spec_completion.sql) + الإثبات في نفس الجملة، والطريقة في السجل
drop function if exists public.deliver_on_credit(uuid);
create or replace function public.deliver_on_credit(p_device uuid, p_signature text default null, p_attestation text default null, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare due bigint; route text;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  select greatest(coalesce(c.final_cost, 0) - public.device_paid(p_device), 0) into due
  from public.devices d left join public.device_costs c on c.device_id = d.id and c.deleted_at is null
  where d.id = p_device and d.shop_id = public.current_shop_id();
  if not found then raise exception 'E_NOT_FOUND'; end if;
  perform set_config('warsha.credit_ok', p_device::text, true);
  update public.devices d set status = 'delivered',
    delivery_signature = case when d.delivery_signature is null and d.delivery_attestation is null then p_signature else d.delivery_signature end,
    delivery_attestation = case when d.delivery_signature is null and d.delivery_attestation is null then p_attestation else d.delivery_attestation end,
    delivery_attestation_name = case when d.delivery_signature is null and d.delivery_attestation is null then p_name end
  where d.id = p_device and d.shop_id = public.current_shop_id() returning d.delivery_attestation into route;
  perform set_config('warsha.credit_ok', '', true);
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (public.current_shop_id(), auth.uid(), 'deliver_on_credit', 'devices', p_device, jsonb_build_object('due', due, 'route', route));
end $$;
revoke execute on function public.deliver_on_credit(uuid, text, text, text) from public, anon;
grant execute on function public.deliver_on_credit(uuid, text, text, text) to authenticated;

create or replace function public.proof_caps() returns jsonb
language sql stable set search_path = public as $$ select jsonb_build_object('schema', true, 'rpc', true, 'remote', true) $$;

-- load_demo: (src: 0104_cash_shifts.sql) + أجهزة التجربة من غير إثبات
create or replace function public.load_demo() returns void
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  cash uuid; sup uuid := gen_random_uuid();
  screen uuid := gen_random_uuid(); battery uuid := gen_random_uuid(); port uuid := gen_random_uuid();
  cover uuid := gen_random_uuid(); glass uuid := gen_random_uuid();
  c uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  d uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  st text;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if public.demo_state() <> 'none' then raise exception 'E_DEMO_USED'; end if;
  -- محل جديد فاضي بس (عشان التجربة ما تتلخبطش مع شغل حقيقي)
  if exists (select 1 from public.devices where shop_id = s) or exists (select 1 from public.customers where shop_id = s)
     or exists (select 1 from public.items where shop_id = s) or exists (select 1 from public.journal_entries where shop_id = s) then
    raise exception 'E_DEMO_NOT_EMPTY';
  end if;
  perform set_config('app.no_shift', 'on', true);  -- 0104: محل جديد لسه من غير ورديات
  perform set_config('app.no_proof', 'on', true);
  select id into cash from public.accounts where shop_id = s and code = 'cash_cash' and deleted_at is null;
  perform public.owner_capital(gen_random_uuid(), cash, 2000000, 'رأس مال تجريبي');

  insert into public.suppliers(id, shop_id, name, phone) values (sup, s, 'مورد قطع الغيار (تجربة)', '01000000901');
  insert into public.items(id, shop_id, kind, name, sale_price) values
    (screen, s, 'part', 'شاشة Samsung A52 (تجربة)', 150000), (battery, s, 'part', 'بطارية iPhone 11 (تجربة)', 90000),
    (port, s, 'part', 'سوكت شحن Type-C (تجربة)', 25000), (cover, s, 'accessory', 'جراب سيليكون (تجربة)', 15000),
    (glass, s, 'accessory', 'سكرينة زجاج (تجربة)', 10000);
  perform public.record_purchase(gen_random_uuid(), sup, jsonb_build_array(
    jsonb_build_object('item', screen, 'qty', 4, 'unit_cost', 90000), jsonb_build_object('item', battery, 'qty', 5, 'unit_cost', 45000),
    jsonb_build_object('item', port, 'qty', 10, 'unit_cost', 8000), jsonb_build_object('item', cover, 'qty', 20, 'unit_cost', 5000),
    jsonb_build_object('item', glass, 'qty', 30, 'unit_cost', 2500)), cash, 'شرا تجريبي');

  insert into public.customers(id, shop_id, name, phone, area) values
    (c[1], s, 'أحمد التجربة', '01000000001', 'المعادي'), (c[2], s, 'منى التجربة', '01000000002', 'مدينة نصر'),
    (c[3], s, 'كريم التجربة', '01000000003', 'الدقي'), (c[4], s, 'سارة التجربة', '01000000004', 'شبرا');
  insert into public.devices(id, shop_id, customer_id, brand, model, issue, accessories) values
    (d[1], s, c[1], 'Samsung', 'Galaxy A52', 'الشاشة مكسورة واللمس مش شغال', array['charger']),
    (d[2], s, c[2], 'Apple', 'iPhone 11', 'البطارية بتفصل بسرعة', array[]::text[]),
    (d[3], s, c[3], 'Xiaomi', 'Redmi Note 12', 'مش بيشحن', array['case']),
    (d[4], s, c[4], 'Oppo', 'A57', 'الكاميرا الخلفية مش بتفتح', array[]::text[]),
    (d[5], s, c[1], 'Realme', 'C55', 'الصوت واطي في المكالمات', array[]::text[]);
  insert into public.device_costs(shop_id, device_id, estimated_cost) values
    (s, d[1], 250000), (s, d[2], 150000), (s, d[3], 60000), (s, d[4], 120000), (s, d[5], 40000);

  -- جهاز 1: اتصلح بشاشة واتسلّم واتدفع
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[1]; end loop;
  perform public.use_part(gen_random_uuid(), d[1], screen, 1);
  foreach st in array array['repaired', 'ready'] loop update public.devices set status = st::public.device_status where id = d[1]; end loop;
  update public.device_costs set final_cost = 250000 where device_id = d[1];
  perform public.record_payment(gen_random_uuid(), c[1], cash, 250000, d[1]);
  update public.devices set status = 'delivered' where id = d[1];
  -- جهاز 2: بطارية واتصلح وجاهز، ودفع عربون
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[2]; end loop;
  perform public.use_part(gen_random_uuid(), d[2], battery, 1);
  foreach st in array array['repaired', 'ready'] loop update public.devices set status = st::public.device_status where id = d[2]; end loop;
  update public.device_costs set final_cost = 150000 where device_id = d[2];
  perform public.record_payment(gen_random_uuid(), c[2], cash, 50000, d[2]);
  -- جهاز 3: جاري الصيانة، وجهاز 4: مستني موافقة العميل، وجهاز 5: لسه مستلم
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[3]; end loop;
  foreach st in array array['inspecting', 'awaiting_approval'] loop update public.devices set status = st::public.device_status where id = d[4]; end loop;
  -- بيع إكسسوارات
  perform public.record_sale(gen_random_uuid(), jsonb_build_array(jsonb_build_object('item', cover, 'qty', 2, 'price', 15000), jsonb_build_object('item', glass, 'qty', 3, 'price', 10000)), cash);

  -- كل اللي اتعمل في العملية دي (نفس الوقت بالظبط) = بيانات تجربة
  insert into public.demo_rows(shop_id, entity, row_id)
  select s, 'journal_entries', id from public.journal_entries where shop_id = s and created_at = now()
  union all select s, 'customers', unnest(c)
  union all select s, 'devices', unnest(d)
  union all select s, 'items', unnest(array[screen, battery, port, cover, glass])
  union all select s, 'suppliers', sup;
  perform set_config('app.no_shift', '', true);
  perform set_config('app.no_proof', '', true);
end $$;
