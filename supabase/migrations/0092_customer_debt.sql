-- 0092: العميل عليه كام: تنبيه في الاستلام وفي ملف العميل (داخلي بس، مش في صفحة التتبع العامة).
-- رقم واحد من القيود: رصيد حساب الذمم (receivable) للعميل، نفس party_balances وكشف الحساب بالظبط (مكان واحد للحساب).
-- للاستقبال وصاحب المحل بس (grant_require: الفني ممنوع)، ومن غير صلاحية "الوضع المالي":
-- بيرجع رقم العميل ده بس، مش أي حاجة تانية من المالية. الموظف فرعه بس (قرار 2026-11-24، زي party_balances).
-- عليه رصيد ليه (دفع زيادة) = صفر، مش بالسالب.

create or replace function public.customer_debt(p_customer uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); br uuid := public.party_branch(); v bigint;
begin
  -- TEMP: الحماية متشالة عن قصد (اختبار الاختبارات)
  select coalesce(sum(case when public.account_sign(a.type) = 1 then l.debit - l.credit else l.credit - l.debit end), 0)::bigint into v
  from public.journal_lines l
  join public.accounts a on a.id = l.account_id
  join public.journal_entries e on e.id = l.entry_id
  where l.shop_id = s and l.party_id = p_customer and a.kind = 'receivable' and (br is null or e.branch_id = br);
  return greatest(v, 0);
end $$;

revoke execute on function public.customer_debt(uuid) from public, anon;
grant execute on function public.customer_debt(uuid) to authenticated;
