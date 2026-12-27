-- 0104: وردية الخزنة (المرحلة 1): فتح بعدّ، وكل حركة كاش مربوطة بورديتها، وقفل بعدّ والفرق قيد، وحد لفلوس الخزنة.
-- * الربط والمنع والحد في triggers على سطور الدفتر نفسها، فأي دالة بتحرّك خزنة (حتى اللي هتتعمل بعدين) متغطية من غير ما تتعدل.
-- * shops.extras.shift.required (الافتراضي true): كاش من غير وردية مفتوحة على خزنته بيترفض (E_SHIFT_REQUIRED).
--   على خزن طريقة الدفع "كاش" بس. المحافظ والكارت والبنك: الوردية عليهم اختيارية. والرصيد الافتتاحي وبيانات التجربة برّه الإلزام.
-- * القفل بيعدي على close_drawer نفسها (برقم جديد من القاعدة، محفوظ في closing_id)، فالفرق وتقارير التقفيل زي ما هم.
-- * accounts.cash_limit: فاضي = من غير حد. shops.extras.shift.limit_block (الافتراضي false): تنبيه بس، ولو true الداخل اللي يعدّي الحد بيترفض.

create table if not exists public.shifts (
  id uuid primary key,
  shop_id uuid not null references public.shops(id),
  branch_id uuid not null references public.branches(id),
  cashbox_id uuid not null references public.accounts(id),
  opened_by uuid not null references public.profiles(id),
  opened_at timestamptz not null default now(),
  opening_count bigint not null check (opening_count >= 0),
  closed_by uuid references public.profiles(id),
  closed_at timestamptz,
  closing_count bigint check (closing_count >= 0),
  expected bigint,
  difference bigint,
  closing_id uuid,  -- سطر drawer_closings بتاع القفل (من غير FK: النسخة الاحتياطية بترجّع الورديات قبله)
  status text not null default 'open' check (status in ('open', 'closed')),
  notes text check (length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((status = 'closed') = (closed_at is not null and closed_by is not null and closing_count is not null and expected is not null and difference is not null))
);
create unique index if not exists shifts_one_open on public.shifts(cashbox_id) where status = 'open' and deleted_at is null;
create index if not exists shifts_shop on public.shifts(shop_id, opened_at desc);

alter table public.shifts enable row level security;
revoke all on public.shifts from public, anon, authenticated;
grant select on public.shifts to authenticated;
-- زي drawer_closings: صاحب المحل الكل، والموظف اللي فتحها أو قفلها. والكتابة من الدوال بس
drop policy if exists shifts_select on public.shifts;
create policy shifts_select on public.shifts for select to authenticated using (
  shop_id = (select public.current_shop_id())
  and ((select public.current_app_role()) = 'owner' or opened_by = (select auth.uid()) or closed_by = (select auth.uid())));

drop trigger if exists a_force_shop_id on public.shifts;
create trigger a_force_shop_id before insert or update on public.shifts for each row execute function public.tg_force_shop_id();
drop trigger if exists set_updated_at on public.shifts;
create trigger set_updated_at before update on public.shifts for each row execute function public.tg_set_updated_at();
drop trigger if exists block_delete on public.shifts;
create trigger block_delete before delete on public.shifts for each row execute function public.tg_block_delete();
drop trigger if exists zz_audit on public.shifts;
create trigger zz_audit after insert or update on public.shifts for each row execute function public.tg_audit();

alter table public.journal_entries add column if not exists shift_id uuid references public.shifts(id);
create index if not exists journal_entries_shift on public.journal_entries(shift_id) where shift_id is not null;
alter table public.accounts add column if not exists cash_limit bigint check (cash_limit > 0);

-- ---------- الدفتر لسه ما بيتعدلش ----------
-- البيع والشرا بيسجلوا القيد قبل ما سطر الخزنة يتعرف، فرقم الوردية بيتختم من trigger السطر.
-- الاستثناء الوحيد: من فاضي لقيمة، من trigger جوه نفس العملية اللي عملت القيد، ومن غير أي تغيير تاني
create or replace function public.tg_ledger_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and tg_table_name = 'journal_entries' then
    if pg_trigger_depth() > 1 and old.shift_id is null and new.shift_id is not null and old.created_at = now()
       and to_jsonb(new) - 'shift_id' = to_jsonb(old) - 'shift_id' then
      return new;
    end if;
  end if;
  raise exception 'E_LEDGER_IMMUTABLE';
end $$;
-- القيد ما بيتعدلش، فالتعديل الوحيد هو الختم اللي فوق: ما يتسجلش "تعديل قيد" في سجل النشاط
drop trigger if exists zz_audit on public.journal_entries;
create trigger zz_audit after insert on public.journal_entries for each row execute function public.tg_audit();

-- ---------- كل سطر خزنة: ورديته، أو الرفض ----------
create or replace function public.tg_line_shift() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; sh public.shifts; st text;
begin
  if public.restoring() then return new; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash';
  if not found then return new; end if;
  -- for share: القفل بيستنى الحركة اللي لسه بتتسجل، والحركة اللي وصلت بعد القفل ما تلاقيش وردية
  select * into sh from public.shifts where cashbox_id = a.id and status = 'open' and deleted_at is null for share;
  if not found then
    select e.source_type into st from public.journal_entries e where e.id = new.entry_id;
    if a.method = 'cash' and st not in ('opening', 'drawer_close')
       -- خزنة بالسالب من قيود قديمة ما ينفعش تتفتح عليها وردية قبل ما الناقص يتسجل: فالداخل ليها مسموح
       and not (new.debit > 0 and public.ledger_balance(a.id) < 0)
       and coalesce(current_setting('app.no_shift', true), '') <> 'on'  -- بيانات التجربة
       and (select s.extras -> 'shift' -> 'required' from public.shops s where s.id = new.shop_id) is distinct from 'false'::jsonb then
      raise exception 'E_SHIFT_REQUIRED:0:%:%:%', coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
    end if;
    -- حركة استنت قفل الوردية وعدّت من غيرها: وقتها بعد القفل، فما تتحسبش على اللي اتقفلت
    new.created_at := clock_timestamp();
    return new;
  end if;
  -- عملية بدأت قبل الفتح بلحظة وكملت بعده: تتحسب جوه الوردية
  new.created_at := greatest(new.created_at, sh.opened_at);
  -- تحويل بين خزنتين الاتنين ليهم وردية: القيد بياخد وردية أول سطر، والمجاميع بتتحسب من السطور فمظبوطة في الاتنين
  update public.journal_entries set shift_id = sh.id where id = new.entry_id and shift_id is null;
  return new;
end $$;
drop trigger if exists c_line_shift on public.journal_lines;
create trigger c_line_shift before insert on public.journal_lines for each row execute function public.tg_line_shift();

-- ---------- حد الخزنة (لو المحل اختار المنع): للداخل بس، والإلغاء وفرق العدّ ما بيتمنعوش ----------
create or replace function public.tg_cash_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if public.restoring() then return null; end if;
  if (select s.extras -> 'shift' -> 'limit_block' from public.shops s where s.id = new.shop_id) is distinct from 'true'::jsonb then return null; end if;
  if (select e.source_type from public.journal_entries e where e.id = new.entry_id) in ('opening', 'drawer_close', 'reversal') then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash' and cash_limit is not null for no key update;
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal > a.cash_limit then
    raise exception 'E_CASH_LIMIT:%:%:%:%', a.cash_limit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;
drop trigger if exists zz_cash_limit on public.journal_lines;
create trigger zz_cash_limit after insert on public.journal_lines for each row when (new.debit > 0) execute function public.tg_cash_limit();

-- ---------- وردية مفتوحة: التقفيل من غيرها وإيقاف خزنتها مرفوضين ----------
create or replace function public.tg_shift_open_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.restoring() then return new; end if;
  if tg_table_name = 'accounts' then
    if (new.active or not old.active) and (new.deleted_at is null or old.deleted_at is not null) then return new; end if;
    if exists (select 1 from public.shifts where cashbox_id = new.id and status = 'open' and deleted_at is null) then raise exception 'E_SHIFT_OPEN'; end if;
  elsif coalesce(current_setting('app.closing_shift', true), '') <> new.cashbox_id::text  -- close_shift بس
     and exists (select 1 from public.shifts where cashbox_id = new.cashbox_id and status = 'open' and deleted_at is null) then
    raise exception 'E_SHIFT_OPEN';
  end if;
  return new;
end $$;
drop trigger if exists c_shift_open on public.drawer_closings;
create trigger c_shift_open before insert on public.drawer_closings for each row execute function public.tg_shift_open_guard();
drop trigger if exists c_shift_open on public.accounts;
create trigger c_shift_open before update on public.accounts for each row execute function public.tg_shift_open_guard();

-- ---------- الفتح ----------
-- نفس صلاحية التقفيل: صاحب المحل أو مسؤول الدرج. p_id من التطبيق: نفس الطلب مرتين = وردية واحدة
create or replace function public.open_shift(p_id uuid, p_cashbox uuid, p_opening_count bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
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
end $$;

-- ---------- القفل ----------
create or replace function public.close_shift(p_shift uuid, p_closing_count bigint, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh public.shifts; r jsonb; c uuid := gen_random_uuid();
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into sh from public.shifts where id = p_shift and shop_id = public.current_shop_id() and deleted_at is null for update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  if sh.status = 'closed' then raise exception 'E_SHIFT_CLOSED'; end if;
  -- المتوقع = رصيد الدفتر = البداية + الداخل - الخارج (فرق البداية اتسجل قبلها). والصلاحية والفرق وقيده من close_drawer
  -- برقم جديد مش من التطبيق: close_drawer بترجّع النتيجة القديمة لأي رقم اتسجل قبل كده، فرقم معروف كان ممكن يخبّي العجز
  perform set_config('app.closing_shift', sh.cashbox_id::text, true);
  r := public.close_drawer(c, sh.cashbox_id, p_closing_count, left(p_notes, 500));
  perform set_config('app.closing_shift', '', true);
  update public.shifts set status = 'closed', closed_by = auth.uid(), closed_at = clock_timestamp(), closing_count = p_closing_count, closing_id = c,
    expected = (r ->> 'expected')::bigint, difference = (r ->> 'diff')::bigint, notes = left(nullif(trim(p_notes), ''), 500)
  where id = sh.id;
  return r;
end $$;

-- ---------- العرض ----------
-- الوردية ومجاميعها من سطور الدفتر في وقتها (من غير قيد فرق العدّ نفسه)
create or replace function public.shift_info(p_shift uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'shop_id' - 'created_at' - 'updated_at' - 'deleted_at'
    || jsonb_build_object('opened_by', o.full_name, 'closed_by', c.full_name, 'cash_in', m.i, 'cash_out', m.o, 'moves', m.n)
  from public.shifts s
  left join public.profiles o on o.id = s.opened_by
  left join public.profiles c on c.id = s.closed_by
  cross join lateral (
    select coalesce(sum(l.debit), 0) i, coalesce(sum(l.credit), 0) o, count(*) n
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.account_id = s.cashbox_id and l.created_at >= s.opened_at and (s.closed_at is null or l.created_at <= s.closed_at) and e.source_type <> 'drawer_close') m
  where s.id = p_shift
$$;

-- الخزن اللي المستخدم يقفلها (زي my_drawers)، ومعاها الوردية المفتوحة والحد
create or replace function public.drawer_shifts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'branch_id', a.branch_id, 'expected', b.bal, 'allow_negative', a.allow_negative,
      'cash_limit', a.cash_limit, 'over_limit', coalesce(b.bal > a.cash_limit, false),
      'shift', (select public.shift_info(s.id) from public.shifts s where s.cashbox_id = a.id and s.status = 'open' and s.deleted_at is null)) order by a.created_at)
    from public.accounts a cross join lateral (select public.ledger_balance(a.id) bal) b
    where a.shop_id = public.current_shop_id() and a.kind = 'cash' and a.active and a.deleted_at is null
      and (public.current_app_role() = 'owner' or a.holder_id = auth.uid())), '[]'::jsonb);
end $$;

-- ملخص وردية للطباعة: لصاحب المحل، أو اللي فتحها أو قفلها
create or replace function public.shift_report(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select public.shift_info(s.id) || jsonb_build_object('cashbox', jsonb_build_object('code', a.code, 'name', a.name, 'method', a.method, 'branch_id', a.branch_id)) into r
  from public.shifts s join public.accounts a on a.id = s.cashbox_id
  where s.id = p_shift and s.shop_id = public.current_shop_id() and s.deleted_at is null
    and (public.current_app_role() = 'owner' or auth.uid() in (s.opened_by, s.closed_by));
  if r is null then raise exception 'E_NOT_FOUND'; end if;
  return r;
end $$;

create or replace function public.set_cash_limit(p_cashbox uuid, p_limit bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if p_limit <= 0 or p_limit > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  update public.accounts set cash_limit = p_limit where id = p_cashbox and shop_id = public.current_shop_id() and kind = 'cash' and deleted_at is null;
  if not found then raise exception 'E_BAD_ACCOUNT'; end if;
end $$;

revoke execute on function public.tg_line_shift(), public.tg_cash_limit(), public.tg_shift_open_guard(), public.shift_info(uuid) from public, anon, authenticated;
revoke execute on function public.open_shift(uuid, uuid, bigint), public.close_shift(uuid, bigint, text), public.drawer_shifts(), public.shift_report(uuid), public.set_cash_limit(uuid, bigint) from public, anon;
grant execute on function public.open_shift(uuid, uuid, bigint), public.close_shift(uuid, bigint, text), public.drawer_shifts(), public.shift_report(uuid), public.set_cash_limit(uuid, bigint) to authenticated;

-- load_demo: (src: 0051_demo.sql) + من غير إلزام الوردية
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
end $$;

-- clear_demo: (src: 0051_demo.sql) + من غير إلزام الوردية
create or replace function public.clear_demo() returns integer
language plpgsql security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); e record; n int := 0;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if public.demo_state() <> 'loaded' then raise exception 'E_NOT_FOUND'; end if;
  perform set_config('app.no_shift', 'on', true);  -- 0104
  -- كل قيد تجريبي بيتعكس، من الأحدث للأقدم (البيع قبل الشرا)
  for e in select j.id from public.journal_entries j join public.demo_rows r on r.row_id = j.id and r.entity = 'journal_entries' and r.shop_id = s
           where not exists (select 1 from public.journal_entries x where x.reverses_id = j.id) and j.source_type <> 'reversal'
           order by j.entry_no desc loop
    perform public.reverse_entry(e.id, 'مسح بيانات التجربة');
    n := n + 1;
  end loop;
  perform set_config('app.no_shift', '', true);
  perform set_config('warsha.system', 'on', true);
  update public.devices set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'devices');
  update public.customers set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'customers');
  update public.items set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'items');
  update public.suppliers set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'suppliers');
  perform set_config('warsha.system', 'off', true);
  update public.demo_rows set deleted_at = now() where shop_id = s and deleted_at is null;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, auth.uid(), 'demo_cleared', 'demo_rows', s, jsonb_build_object('reversed', n));
  return n;
end $$;

-- backup_snapshot: (src: 0090_print_versions.sql) + الورديات
create or replace function public.backup_snapshot(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb := jsonb_build_object('format', 'warsha-backup', 'version', 1, 'generated_at', now(), 'shop_id', p_shop);
  t text;
  rows jsonb;
begin
  foreach t in array array['shops', 'branches', 'staff_branches', 'attendance', 'shop_branding', 'profiles', 'customers', 'devices', 'device_costs', 'status_log', 'device_notes', 'device_photos', 'device_checks',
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

-- restore_backup: (src: 0090_print_versions.sql) + الورديات (قبل القيود اللي بتشاور عليها)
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
                       'issue_presets', 'commission_rules', 'shop_lists', 'message_templates', 'categories', 'items', 'devices', 'device_costs', 'status_log', 'device_notes', 'device_checks',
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
