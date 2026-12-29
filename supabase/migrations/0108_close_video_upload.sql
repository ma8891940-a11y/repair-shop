-- 0108: قفل رفع الفيديوهات (قرار صاحب المشروع 2026-12-27). الشاشة اتشالت في #130، والرفع كان لسه مفتوح لصاحب المحل والفني.
-- بيفضل زي ما هو: videos_read (قراية الملفات القديمة)، وصندوق repair-videos وملفاته، وجدول repair_videos.
drop policy if exists videos_upload on storage.objects;
