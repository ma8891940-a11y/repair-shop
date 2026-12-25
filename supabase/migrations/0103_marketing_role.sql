-- 0103: مدير التسويق بيشوف تذكيرات التسويق بس: عملاء موافقين، وآخر تسليم ليهم من 180 يوم أو أكتر.
-- كل اللي الدور ده يوصله: marketing_due() وlog_marketing_message() وقراية قوالب الرسايل.
-- current_shop_id() زي ما هي (بترجّع فاضي للدور ده)، فكل الجداول التانية لسه مقفولة عليه.

-- marketing_due: (src: 0070_perm_matrix.sql) + مدير التسويق: للمحل كله، وبشرط التحقق بخطوتين زي current_shop_id
create or replace function public.marketing_due(p_days integer default 180)
returns table(device_id uuid, order_no text, brand text, model text, issue text, delivered_at timestamptz,
              customer_id uuid, customer_name text, phone text, tracking_token text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  r public.app_role := public.current_app_role();
  s uuid := coalesce(public.current_shop_id(), case when public.mfa_ok() then public.marketing_shop_id() end);
  -- مدير التسويق: 180 يوم على الأقل حتى لو نادى الدالة من بره الشاشة برقم أصغر
  days integer := greatest(case when r = 'marketing' then 180 else 30 end, least(coalesce(p_days, 180), 720));
begin
  if s is null or r is null or r not in ('owner', 'reception', 'marketing') then raise exception 'E_FORBIDDEN'; end if;
  if r <> 'marketing' and (public.has_perm('devices', 'view') and public.has_perm('customers', 'view')) is not true then raise exception 'E_FORBIDDEN'; end if;
  return query
  with last_dev as (
    select distinct on (d.customer_id) d.*
    from public.devices d
    where d.shop_id = s and d.deleted_at is null and d.status = 'delivered' and d.delivered_at is not null
      and (r = 'marketing' or public.all_my_branches() or public.can_branch(d.branch_id))
    order by d.customer_id, d.delivered_at desc
  )
  select d.id, d.order_no, d.brand, d.model, d.issue, d.delivered_at, c.id, c.name, c.phone,
         -- كود التتبع بيفتح صفحة فيها التكلفة والمتبقي، فمدير التسويق ما بياخدوش (قرار صاحب المشروع)
         case when r <> 'marketing' then d.tracking_token end
  from last_dev d join public.customers c on c.id = d.customer_id and c.deleted_at is null
  where c.marketing_ok
    and d.delivered_at <= now() - make_interval(days => days)
    and d.delivered_at > now() - make_interval(days => days + 365)
    and not exists (select 1 from public.message_log m where m.customer_id = c.id and m.template_key = 'marketing' and m.created_at >= d.delivered_at and m.deleted_at is null)
  order by d.delivered_at
  limit 200;
end $$;

-- تسجيل التذكير: الـ RLS بتمنع الدور ده من الكتابة في message_log مباشرة.
-- الجهاز لازم يكون في قايمة marketing_due بتاعة المستخدم نفسه (فبتطبّق الدور والمحل والفرع والموافقة، ومرة واحدة لكل تذكير)
create or replace function public.log_marketing_message(p_device uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  d public.devices;
  v uuid := gen_random_uuid();
begin
  -- القفل: ضغطتين في نفس اللحظة ما يتسجلوش مرتين
  select * into d from public.devices where id = p_device for update;
  if not exists (select 1 from public.marketing_due() m where m.device_id = p_device) then raise exception 'E_NOT_FOUND'; end if;
  insert into public.message_log(id, shop_id, device_id, customer_id, template_key, body, sent_by)
  values (v, d.shop_id, d.id, d.customer_id, 'marketing', left(coalesce(p_body, ''), 2000), auth.uid());
  return v;
end $$;
revoke execute on function public.log_marketing_message(uuid, text) from public, anon;
grant execute on function public.log_marketing_message(uuid, text) to authenticated;

-- القوالب: قراية بس. member_shop_id مش marketing_shop_id، لأن التانية ممنوعة على authenticated (0017) وكانت هتوقف قراية القوالب لكل الأدوار
create policy mkt_templates_select on public.message_templates for select to authenticated
  using (shop_id = public.member_shop_id() and public.member_role() = 'marketing' and public.mfa_ok());
