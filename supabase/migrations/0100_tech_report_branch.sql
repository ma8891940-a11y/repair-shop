-- 0100: تقرير الفنيين بالفرع، زي issue_report و models_report (باقي الشاشة).
-- قبل كده: أرقام المحل كله مهما كان الفرع المختار، والموظف اللي مش معاه كل الفروع (مدير الفرع) ممنوع منه خالص.
-- p_branch = null: المحل كله زي الأول، فالواجهة القديمة بتفضل شغالة. مفيش بيانات بتتغير.
drop function if exists public.tech_report(timestamptz, timestamptz);

-- tech_report: (src: 0038_roles_grant.sql) + p_branch
create or replace function public.tech_report(p_from timestamptz, p_to timestamptz, p_branch uuid default null)
returns table(tech_id uuid, name text, devices integer, steps integer, avg_minutes integer, returns integer, return_rate integer, revenue bigint, rating numeric, ratings integer, points integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare s uuid := public.current_shop_id();
begin
  perform public.grant_require('reports', 'view');
  -- الموظف: فروعه بس (لو مش معاه كل الفروع)
  if not public.all_my_branches() and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  return query
  with closed as (
    select distinct on (x.device_id) x.device_id, x.technician_id, x.finished_at, d.branch_id
    from public.repair_steps x join public.devices d on d.id = x.device_id
    where x.shop_id = s and x.status = 'done' and x.technician_id is not null
    order by x.device_id, x.step_no desc
  ),
  done as (
    select x.technician_id, x.started_at, x.finished_at
    from public.repair_steps x join public.devices d on d.id = x.device_id
    where x.shop_id = s and x.status = 'done' and x.finished_at >= p_from and x.finished_at < p_to and (p_branch is null or d.branch_id = p_branch)
  )
  select p.id, p.full_name,
    (select count(*)::int from closed c where c.technician_id = p.id and c.finished_at >= p_from and c.finished_at < p_to and (p_branch is null or c.branch_id = p_branch)),
    (select count(*)::int from done x where x.technician_id = p.id),
    (select round(avg(extract(epoch from x.finished_at - x.started_at) / 60))::int from done x where x.technician_id = p.id and x.started_at is not null),
    (select count(*)::int from public.devices d where d.return_of_tech = p.id and d.updated_at >= p_from and d.updated_at < p_to and (p_branch is null or d.branch_id = p_branch)),
    case when (select count(*) from closed c where c.technician_id = p.id and (p_branch is null or c.branch_id = p_branch)) = 0 then 0
         else ((select count(*) from public.devices d where d.return_of_tech = p.id and (p_branch is null or d.branch_id = p_branch)) * 100
               / (select count(*) from closed c where c.technician_id = p.id and (p_branch is null or c.branch_id = p_branch)))::int end,
    -- الإيراد بفرع القيد نفسه (زي الأرباح والخسائر): جهاز اتنقل بعد التسليم إيراده ما بيتنقلش معاه
    (select coalesce(sum(l.debit), 0)::bigint from closed c
       join public.journal_entries e on e.source_type = 'delivery' and e.source_id = c.device_id and e.occurred_at >= p_from and e.occurred_at < p_to
         and (p_branch is null or e.branch_id = p_branch)
         and not exists (select 1 from public.journal_entries r where r.reverses_id = e.id)
       join public.journal_lines l on l.entry_id = e.id and l.debit > 0
     where c.technician_id = p.id),
    -- التقييمات والنقط بتاعة الفني نفسه، مش الفرع (مش معروضة في التقرير)
    (select round(avg(r.stars)::numeric, 1) from public.device_ratings r where r.technician_id = p.id),
    (select count(*)::int from public.device_ratings r where r.technician_id = p.id),
    (select coalesce(sum(v.points), 0)::int from public.repair_videos v where v.technician_id = p.id and v.status = 'approved' and v.deleted_at is null)
  from public.profiles p
  where p.shop_id = s and p.role = 'technician' and p.deleted_at is null
  order by 3 desc, 2;
end $$;
revoke execute on function public.tech_report(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.tech_report(timestamptz, timestamptz, uuid) to authenticated;
