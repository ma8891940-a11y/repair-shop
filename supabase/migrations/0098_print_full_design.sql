-- 0098: نوع ورق تالت للتصميم المرفوع: full = «تصميم كامل»: الصورة بتتطبع لوحدها، من غير ولا حقل من التطبيق (ولا اللوجو).
-- preprinted (البيانات بس على ورق مطبوع جاهز) وblank (الصورة وفوقها البيانات) زي ما هم.
-- print_bg_ok: (src: 0089_print_background.sql) + 'full'
create or replace function public.print_bg_ok(p jsonb) returns boolean
language sql immutable as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(public.print_only_keys(p, array['file', 'stock', 'w', 'h'])
    and jsonb_typeof(p -> 'file') = 'string' and p ->> 'file' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$'
    and jsonb_typeof(p -> 'stock') = 'string' and p ->> 'stock' in ('preprinted', 'blank', 'full')
    and public.print_int(p -> 'w', 1, 10000) and public.print_int(p -> 'h', 1, 10000), false) else false end
$$;
revoke execute on function public.print_bg_ok(jsonb) from public, anon;
grant execute on function public.print_bg_ok(jsonb) to authenticated;
