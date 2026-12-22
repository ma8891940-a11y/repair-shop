-- 0093: رصيد العميل متقسّم (قرار صاحب المشروع 22 ديسمبر 2026، البند 4 من الخطوة 2):
--   دين فعلي (debt) + عربون على أجهزة لسه ما اتسلمتش (deposits) + رصيد ليه فعلًا (credit). ومفيش رقم بالسالب.
-- قراءة بس: مفيش أي تعديل في الجداول ولا في شكل القيد ولا في قواعد المحاسبة.
-- ليه: الذمم بتاخد تكلفة الجهاز وقت التسليم بس، فقبل التسليم العربون بيخلي رصيد الذمم بالسالب، وده مش "رصيد للعميل".
-- الجهاز "مفتوح" لو لسه ما اتسلمش (delivered_at فاضي)، ومش ممسوح، ومالوش قيد تسليم مش ملغي. أي حركة ذمم مربوطة بجهاز مفتوح
-- (دفعة، أو إلغاؤها بقيد عكسي بنفس device_id) بتتحسب عربون، والباقي (أجهزة اتسلمت، وبيع آجل، ودفعات على الحساب) دين أو رصيد.
-- الصلاحيات زي customer_debt (0092): الاستقبال وصاحب المحل (الفني ممنوع)، والموظف فرعه بس، ومحل تاني ما يشوفش حاجة.
-- قايمة كل العملاء (من غير p_customer) محتاجة كمان صلاحية المالية، زي party_balances.
-- الموظف اللي شايف فرعه بس: "الرصيد له" بيبان صفر (زي 0092)، لأن تسليم الجهاز ممكن يكون اتقيد في فرع تاني.

create or replace function public.customer_money(p_customer uuid default null)
returns table (customer_id uuid, debt bigint, deposits bigint, credit bigint)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); br uuid := public.party_branch();
begin
  perform public.grant_require('customers', 'view');
  if p_customer is null then perform public.grant_require('finance', 'view'); end if;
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

revoke execute on function public.customer_money(uuid) from public, anon;
grant execute on function public.customer_money(uuid) to authenticated;
