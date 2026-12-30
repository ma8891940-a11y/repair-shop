-- جوالك / Gawalak: فحص قاعدة جديدة بعد إعدادها. قراءة بس: استعلام SELECT واحد، ما بيغيّرش أي حاجة.
-- شغّله في SQL Editor (New query ← الصق ← Run) بعد آخر جزء من upgrade_part، وقبل تسجيل أول محل.
-- النتيجة الصح سطر واحد: «مطابق». أي حاجة تانية: ما تكمّلش، وابعت الجدول اللي طلع (مفيهوش أي أسرار ولا بيانات عملاء).
-- بيتولد تلقائيًا من ملفات supabase/migrations على قاعدة فاضية: npm run db:check-file. ما تعدّلوش بإيدك.
with expected(kind, name, hash) as (values
/*EXPECTED*/
), r as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relowner, c.reloptions
  from pg_class c
  -- app_migrations: سجل أجزاء الترقية نفسها، وموجود بس لو الإعداد اتعمل بالأجزاء
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> 'app_migrations'
), facts(kind, name, fact) as (
  select 'جدول', r.relname::text, format('%s %s %s %s %s ', r.relowner::regrole, r.relkind, r.relrowsecurity, r.relforcerowsecurity, r.reloptions)
      || case when r.relkind in ('v', 'm') then pg_get_viewdef(r.oid) else '' end
      || (select string_agg(format('%s %s %s %s%s %s', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated, pg_get_expr(d.adbin, d.adrelid)), E'\n' order by a.attname)
          from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped)
  from r
  union all
  select 'شروط جدول', r.relname, string_agg(format('%s %s %s', c.conname, c.convalidated, pg_get_constraintdef(c.oid)), E'\n' order by c.conname)
  from r join pg_constraint c on c.conrelid = r.oid where c.contype in ('p', 'u', 'f', 'c', 'x') group by 2
  union all
  select 'فهارس جدول', tablename, string_agg(indexdef, E'\n' order by indexname) from pg_indexes where schemaname = 'public' and tablename <> 'app_migrations' group by 2
  union all
  select 'قواعد جدول', tablename, string_agg(definition, E'\n' order by rulename) from pg_rules where schemaname = 'public' group by 2
  union all
  -- أي trigger على جداولنا (حتى لو بينادي دالة من بره، زي Database Webhook بيبعت الصفوف لحد)، وأي trigger بدالة من عندنا على جداول Supabase
  select 'triggers جدول', format('%s.%s', n.nspname, c.relname), string_agg(format('%s %s', t.tgenabled, pg_get_triggerdef(t.oid)), E'\n' order by t.tgname)
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid
  where not t.tgisinternal and 'public'::regnamespace in (p.pronamespace, c.relnamespace) group by 2
  union all
  select 'سياسات RLS', format('%s.%s', schemaname, tablename), string_agg(format('%s %s %s %s %s %s', policyname, permissive, roles, cmd, qual, with_check), E'\n' order by policyname)
  from pg_policies where schemaname = 'public' or (schemaname = 'storage') group by 2
  union all
  -- صلاحيات الجدول والأعمدة للي بيدخل من الإنترنت. TRUNCATE والباقي Supabase بيديهم افتراضيًا، ومفيش طريق ليهم من الـ API
  select 'صلاحيات جدول', r.relname, coalesce((select string_agg(format('%s %s %s', x.who, x.col, x.priv), ',' order by x.who, x.col, x.priv) from (
      select g.rolname who, '' col, p priv from pg_roles g cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
        where g.rolname in ('anon', 'authenticated', 'service_role') and has_table_privilege(g.oid, r.oid, p)
      union all
      select coalesce(g.rolname, 'PUBLIC'), a.attname, e.privilege_type from pg_attribute a cross join aclexplode(a.attacl) e left join pg_roles g on g.oid = e.grantee
        where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped and coalesce(g.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated', 'service_role') and e.privilege_type <> 'REFERENCES') x), '')
  from r
  union all
  select 'دالة', format('%s(%s)', p.proname, pg_get_function_identity_arguments(p.oid)),
    format('%s %s %s %s %s %s %s %s', p.proowner::regrole, p.prokind, pg_get_function_result(p.oid), p.prosecdef, p.provolatile, p.proisstrict, p.proconfig, pg_get_function_arguments(p.oid)) || p.prosrc
      || (select string_agg(g.rolname || has_function_privilege(g.oid, p.oid, 'EXECUTE')::text, ',' order by g.rolname) from pg_roles g where g.rolname in ('anon', 'authenticated', 'service_role'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
    -- Supabase نفسه بيعملها لو اختيار «Enable automatic RLS» مفتوح وقت عمل المشروع
    and not (p.proname = 'rls_auto_enable' and p.prorettype = 'event_trigger'::regtype)
  union all
  select 'نوع', t.typname, string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_type t join pg_enum e on e.enumtypid = t.oid where t.typnamespace = 'public'::regnamespace group by 2
  union all
  select 'مخزن صور', id, format('%s %s %s', public, file_size_limit, allowed_mime_types) from storage.buckets
  union all
  select 'مخزن صور', 'storage.objects RLS', c.relrowsecurity::text from pg_class c where c.oid = 'storage.objects'::regclass
  union all
  select 'تحديث لحظي', tablename, format('%s %s', attnames, rowfilter) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  union all
  select 'دور', rolname, format('%s %s %s', rolsuper, rolbypassrls, has_schema_privilege(oid, 'public', 'CREATE')) from pg_roles where rolname in ('anon', 'authenticated')
  union all
  -- الخطط الثابتة اللي الملفات نفسها بتكتبها
  select 'خطط', 'plans', case when to_regclass('public.plans') is not null then
    query_to_xml('select code, max_devices_month, max_staff, ai_daily, max_videos, sort, deleted_at from public.plans order by code', true, true, '')::text end
), actual as (
  -- نفس النص على أي نسخة Postgres، ولو الملف اتنسخ من ويندوز
  select kind, replace(replace(name::text, 'extensions.', ''), 'public.', '') name, left(md5(replace(replace(replace(fact, E'\r', ''), 'extensions.', ''), 'public.', '')), 12) hash from facts
), diff as (
  select case when a.name is null then 'ناقص' when e.name is null then 'زيادة مش في الملفات' else 'مختلف عن الملفات' end status, coalesce(e.kind, a.kind) kind, coalesce(e.name, a.name) name
  from expected e full join actual a on a.kind = e.kind and a.name = e.name where a.hash is distinct from e.hash
  union all
  select 'ناقص', 'مهمة يومية', 'warsha-daily-backup' where not (case when to_regclass('cron.job') is null then false
    else query_to_xml($q$select 1 from cron.job where jobname = 'warsha-daily-backup' and active and schedule = '0 1 * * *' and command = 'select public.daily_backups()'$q$, false, true, '')::text like '%row%' end)
  union all
  select 'زيادة مش في الملفات', 'مهمة مجدولة', 'cron.job' where to_regclass('cron.job') is not null
    and query_to_xml($q$select 1 from cron.job where jobname is null or jobname not in ('warsha-daily-backup', 'gawalak-push')$q$, false, true, '')::text like '%row%'
  union all
  -- رسايل تليجرام والإشعارات بتتبعت بيها
  select 'ناقص', 'إضافة', 'pg_net' where to_regnamespace('net') is null
  union all
  -- plans بتتقارن فوق. غيرها لازم يبقى فاضي (مفيش محلات ولا بيانات تجربة)
  select 'فيه بيانات', 'جدول', r.relname from r where r.relkind = 'r' and r.relname <> 'plans' and query_to_xml(format('select 1 from public.%I limit 1', r.relname), false, true, '')::text like '%row%'
  union all
  select 'فيه بيانات', 'مستخدمين', 'auth.users' where exists (select 1 from auth.users)
)
select status as "النتيجة", kind as "النوع", name as "الاسم" from diff
union all
select 'مطابق', 'كل حاجة', format('%s حاجة اتقارنت', (select count(*) from expected)) where not exists (select 1 from diff)
order by 1, 2, 3;
