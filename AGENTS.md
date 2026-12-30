# AGENTS.md — الدليل التقني لتطبيق "جوالك" (Gawalak)

**القواعد كلها (الدمج، والفروع، والفلوس، والأمان، والتصميم، والمنتج) في `CLAUDE.md`، وهو المرجع الوحيد.** اقراه الأول. الملف ده فيه التفاصيل التقنية بس، ومفيهوش نسخة تانية من القواعد عشان الملفين ما يختلفوش.

## الحماية في الكود
- **الحماية في قاعدة البيانات مش في الشاشة:** RLS على كل جدول بتعزل كل محل، وكل فرع (`can_branch` / `all_my_branches`). الصلاحيات بـ `perm_require` / `grant_require` / `ledger_require`. الموظف بيشوف فرعه بس، والفني ما يشوفش أسعار ولا أرباح ولا بيانات عملاء.
- كل حساب فلوس بدالة RPC جوه transaction، والتصحيح بـ `reverse_entry` بس. الحذف الفعلي ممنوع (`block_delete`).
- الأسرار التانية (رقم البطاقة، كلمة سر الجهاز، token تيليجرام) في Vault.
- **ممنوع أي خدمة مدفوعة.** الواتساب روابط `wa.me` بس، ومن غير SMS. وممنوع أي مشاركة بيانات بين المحلات.
- الصفحات العامة بـ token عشوائي بس: التتبع (`#/t/`)، ورفع صور الاستلام (`#/up/`)، وتوقيع العميل (`#/s/`)، والكتالوج (`#/c/`)، وبوابة الجملة (`#/w/`).

## الترجمة (اختبارات بتفرضها)
- **ممنوع نص عربي مكتوب في ملفات `.ts`/`.tsx`.** كل الكلام في `src/i18n/ar.json` و`src/i18n/en.json` (نفس المفاتيح في الاتنين). والبيانات الثابتة في `src/data/*.json`.
- ممنوع `rpc<T[]>(` بالـ generics جوه ملفات `.tsx` (الاختبار بيعتبرها نص إنجليزي). استخدم `(await rpc(...)) as T[]`، أو حط المساعدات في ملف `.ts`.
- أي جدول جديد عليه `zz_audit` محتاج اسم عربي في `audit.entities.<table>`، وأي action جديد في `audit_log` محتاج `audit.actions` و`audit.sentence`.

## ملفات SQL (Supabase)
1. **ملف جديد مرقّم بس:** `supabase/migrations/NNNN_<اسم>.sql` (الرقم اللي بعد آخر ملف). **ممنوع تعدّل ملف اندمج في `next` أو `main`** (اللي لحد 0110 اتشغّل على القاعدة الحقيقية خلاص).
2. لتعديل دالة موجودة: انسخ **آخر تعريف** ليها (دوّر في كل الملفات على آخر `create or replace function public.<name>`)، وعدّل عليه، واكتب فوقها تعليق `-- <name>: (src: NNNN_...) + التعديل`. ما تنسخش تعريف قديم (هيرجّع ميزات اتشالت).
3. كل جدول جديد: الأعمدة الخمسة، و`enable row level security` وسياساته، و`set_updated_at`، و`block_delete`، و`a_force_shop_id` لو مناسب، و`zz_audit`.
4. أي جدول جديد فيه بيانات محل لازم يتضاف لـ `backup_snapshot` و`restore_backup` (آخر تعريف ليهم)، بالترتيب الصح للـ foreign keys.
5. أي دالة الزائر (anon) يقدر يشغّلها لازم تتضاف لقايمة `allowed` في `tests/db/security.test.ts` (وده مقصود يفرض المراجعة).
6. **بعد أي تعديل في الـ migrations شغّل:** `npm run db:setup-file`
   - بيعمل `supabase/setup_all.sql` (مشروع جديد فاضي) و`supabase/upgrade_existing.sql` (ترقية مشروع شغّال: بيشوف الموجود ويشغّل الناقص بس).
   - فيه اختبار وحدة بيفشل لو الملفين مش محدّثين.
   - كل ملف لازم يبقى ليه "بصمة" (جدول، أو عمود، أو index، أو trigger، أو policy، أو سطر مميز في دالة) عشان `upgrade_existing.sql` يعرف إنه اتشغّل. لو الملف بيعدّل دوال بس، خلّي فيه حاجة جديدة مميزة.
7. شغّل `npm run test:upgrade` بعد أي migration جديد.

## تشغيل الاختبارات
- **الوحدة:** `npm test`
- **قاعدة البيانات:** `npm run test:db` (محتاج PostgreSQL 16 متثبّت: `/usr/lib/postgresql/16/bin`. بيشغّل Postgres مؤقت ويطبّق `tests/db/supabase-stub.sql` و`supabase/setup_all.sql`). ملف واحد: `DB_TEST_FILTER=tests/db/<file>.test.ts npm run test:db`.
- **ملف SQL جديد:** بعد `npm run db:setup-file` شغّل `npm run db:check-file` (بيحدّث `supabase/check_database.sql`، و`test:db` بيفشل لو نسيته).
- **الترقية:** `npm run test:upgrade` (حالات محددة: `UPGRADE_CASES="0 28 57" npm run test:upgrade`).
- **لو Docker مش موجود:** شغّل الوحدة وtypecheck وlint (وtest:db لو PostgreSQL 16 متثبّت)، واكتب صريح إن e2e ما اتشغّلش.
- **e2e (Playwright):**
  1. Supabase محلي: `npx supabase start` (Docker)، وطبّق `supabase/setup_all.sql` على قاعدة `postgres` في `127.0.0.1:24322`.
     - لـ 2FA: في `supabase/config.toml` المحلي `[auth.mfa.totp] enroll_enabled = true` و`verify_enabled = true`.
  2. `E2E_SUPABASE_URL=http://127.0.0.1:24321 E2E_SUPABASE_ANON_KEY=<PUBLISHABLE_KEY من supabase status> npm run test:e2e -- --trace off`
  3. ملف واحد أو مشروع واحد: `... npx playwright test tests/e2e/<file>.spec.ts --project=desktop-dark`.
  - المشاريع: `desktop-dark` و`desktop-light` و`mobile-dark` و`mobile-light`.
  - ما تشغّلش اختبارات تقيلة (test:db أو e2e) بالتوازي مع الاختبار الكامل: الضغط على الجهاز بيعمل فشل وهمي في اختبارات التوقيت.
- **e2e على GitHub** (من السحابة): بيشتغل لوحده على كل PR. ملفات معيّنة وإنت شغال: `gh workflow run quality.yml --ref <فرع> -f specs="tests/e2e/a.spec.ts" -f projects='["desktop-dark"]'`.
- **e2e محليًا على السحابة** (للتجربة والصور قبل وبعد): `sudo dockerd &`، ثم `npx supabase@3.2.0 start -x studio,imgproxy,logflare,vector,supavisor,postgres-meta`، ثم حط `API_URL` و`PUBLISHABLE_KEY` من `supabase status -o env` في `E2E_SUPABASE_URL` و`E2E_SUPABASE_ANON_KEY`، ومعاهم `E2E_PROD=1`، وشغّل `npx playwright test <ملف> --project=desktop-dark --workers=1 --trace off`. صور GitHub (artifacts) ممكن ما تتحمّلش من السحابة، فالصور للمراجعة بتتاخد من هنا.
