-- صفحة التتبع العامة: الجهاز بيتفتح بالرمز العشوائي بتاعه بس، وبتعرض فلوس الجهاز ده بس (قرار صاحب المشروع 2026-12-03).
-- - رقم الطلب + آخر 4 أرقام من الموبايل ما بقاش بيفتح أي حاجة، ولا حتى الحالة (كان ممكن يتخمّن).
-- - الصفحة بتعرض: الحالة وتواريخها، والموديل، والإجمالي والمدفوع والمتبقي للجهاز ده.
--   وعمرها ما بتعرض اسم العميل ولا رقمه ولا أجهزته التانية ولا دينه الكلي.
-- - الرمز 24 حرف hex = 96 bit عشوائي من قاعدة البيانات، فمستحيل يتخمّن، وعشان كده الطول ما اتغيّرش
--   (الملصقات والإيصالات المطبوعة عليها الرمز الحالي، وتغييره بيكسر رابط العميل).

-- أي جهاز رمزه ناقص أو قصير (على قاعدة سليمة: صفر) بياخد رمز جديد. رمز الـ 24 حرف ما بيتلمسش أبدًا.
do $bf$
declare n int;
begin
  select count(*) into n from public.devices where tracking_token is null or length(tracking_token) < 24;
  if n = 0 then return; end if;
  -- الـ trigger ده بيمنع تغيير الرمز بعد الاستلام
  execute 'alter table public.devices disable trigger device_warranty';
  update public.devices set tracking_token = encode(gen_random_bytes(12), 'hex')
    where tracking_token is null or length(tracking_token) < 24;
  execute 'alter table public.devices enable trigger device_warranty';
  raise notice '0105: rotated % tracking tokens', n;
end $bf$;

-- بالرمز بس. p_order وp_last4 موجودين ومتجاهلين: نسخة قديمة من الكاش لسه بتبعتهم بتاخد نتيجة فاضية بدل خطأ
create or replace function public.tracking_find(p_order text, p_last4 text, p_token text)
returns public.devices
language plpgsql stable security definer set search_path = public as $$
declare d public.devices;
begin
  if p_token is null and p_order is not null and p_last4 ~ '^[0-9]{4}$' then
    select dv.* into d from public.devices dv join public.customers c on c.id = dv.customer_id
    where dv.order_no = trim(p_order) and right(c.phone, 4) = p_last4 and dv.deleted_at is null limit 1;
    return d;
  end if;
  if p_token is null or length(p_token) < 16 then return null; end if;
  select * into d from public.devices where tracking_token = p_token and deleted_at is null;
  if found then return d; end if;
  return null;
end $$;
revoke execute on function public.tracking_find(text, text, text) from public, anon, authenticated;

-- الأعمدة زادت (المدفوع وتواريخ الحالات)، فلازم الدالة تتشال وتتعمل من جديد
drop function if exists public.get_tracking(text, text, text);
create or replace function public.get_tracking(p_order text default null, p_last4 text default null, p_token text default null)
returns table(
  order_no text, status public.device_status, brand text, model text, received_at timestamptz, updated_at timestamptz,
  estimated_cost integer, final_cost integer, paid bigint, due bigint, history jsonb,
  shop_name text, shop_phone text, shop_logo text, currency text, warranty_until timestamptz,
  can_decide boolean, decision text, technician text
)
language plpgsql security definer set search_path = public as $$
declare
  k text := public.tracking_guard(p_order);
  d public.devices;
  pd bigint;
begin
  d := public.tracking_find(p_order, p_last4, p_token);
  if d.id is null then
    -- من غير خطأ، عشان المحاولة الغلط تفضل متسجلة
    insert into public.tracking_attempts(client_key, order_no, success, guess) values (k, trim(p_order), false, public.tracking_guess(p_order, p_last4));
    return;
  end if;
  insert into public.tracking_attempts(shop_id, client_key, order_no, success) values (d.shop_id, k, d.order_no, true);
  pd := public.device_paid(d.id);
  return query
  select d.order_no, d.status, d.brand, d.model, d.received_at,
    coalesce((select max(l.created_at) from public.status_log l where l.device_id = d.id), d.updated_at),
    dc.estimated_cost, dc.final_cost, pd,
    -- طول ما فيه تقدير بس، مفيش متبقي (التقدير مش فاتورة)
    case when dc.final_cost is not null then greatest(dc.final_cost - pd, 0)::bigint end,
    -- الحالة وتاريخها بس (من غير اسم اللي غيّرها)، آخر 30 من الأقدم للأحدث
    (select coalesce(jsonb_agg(jsonb_build_object('status', h.new_status, 'at', h.created_at) order by h.created_at), '[]'::jsonb)
       from (select l.new_status, l.created_at from public.status_log l where l.device_id = d.id order by l.created_at desc limit 30) h),
    s.name, s.phone,
    -- لوجو المحل الملون (صورة صغيرة جاهزة)، مش مسار في Storage
    (select b.logo_color from public.shop_branding b where b.shop_id = s.id and b.deleted_at is null),
    s.currency, d.warranty_until,
    d.status = 'awaiting_approval' and not exists (
      select 1 from public.quote_decisions q where q.device_id = d.id and q.created_at > coalesce(
        (select max(l.created_at) from public.status_log l where l.device_id = d.id and l.new_status = 'awaiting_approval'), d.received_at)),
    (select q.decision from public.quote_decisions q where q.device_id = d.id order by q.created_at desc limit 1),
    -- اسم الفني: آخر فني غيّر الحالة (الاسم الأول بس)
    (select split_part(p.full_name, ' ', 1) from public.status_log l join public.profiles p on p.id = l.changed_by
       where l.device_id = d.id and p.role = 'technician' order by l.created_at desc limit 1)
  from public.shops s
  left join public.device_costs dc on dc.device_id = d.id and dc.deleted_at is null
  where s.id = d.shop_id;
end $$;
revoke execute on function public.get_tracking(text, text, text) from public;
grant execute on function public.get_tracking(text, text, text) to anon, authenticated;
