-- 0102: شيل بواقي المساعد والفيديوهات والمجتمع من القاعدة (الشاشات اتشالت في #130، والدوال كانت لسه بتتنادى من الـ API).
-- تنبيه: بيمسح جدولين المجتمع بمنشوراتهم وبلاغاتهم نهائي (قرار صاحب المشروع).
-- بيفضل زي ما هو: ai_usage وrepair_videos وصندوق ملفات repair-videos، وplans.ai_daily وplans.max_videos (plan_usage وtech_report والنسخة الاحتياطية بيقروهم).
-- من غير cascade: لو حاجة تانية لسه معتمدة عليهم، الملف كله بيقف من غير أي تغيير.
drop table if exists public.community_reports;
drop table if exists public.community_posts;

drop function if exists public.community_feed(uuid, integer);
drop function if exists public.community_post(uuid, text, text, uuid, text[]);
drop function if exists public.community_report(uuid, text);
drop function if exists public.admin_reports();
drop function if exists public.admin_moderate(uuid, boolean);
drop function if exists public.add_video(uuid, text, text, uuid, text);
drop function if exists public.review_video(uuid, boolean, integer, text);
drop function if exists public.ai_take();
drop function if exists public.ai_take_area(text);
drop function if exists public.assistant_info();
drop function if exists public.assistant_settings(uuid);
drop function if exists public.assistant_area_roles(text);

-- الآخر: كانت community_post وadd_video بيستخدموها
drop function if exists public.has_private_data(text);
