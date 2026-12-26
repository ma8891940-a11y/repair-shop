# معمارية المشروع

الكلام هنا عن الحالة على كوميت `3726f06` (main). لو حاجة اتغيّرت بعده، حدّث الملف في نفس الـ PR.

## 1. الشكل العام

- **الواجهة:** React + Vite + TypeScript في `src/`، تطبيق صفحة واحدة بـ React Router (`src/App.tsx`).
- **الخلفية:** Supabase — Postgres + Auth + RLS + دوال PL/pgSQL في `supabase/migrations/`.
- **النشر:** Vercel بينشر `main` بعد الدمج على طول. مفيش خطوة بناء يدوية.
- **PWA:** فيه service worker (`registerSW.js`)، فالنسخة اللي في المتصفح ممكن تفضل قديمة لحد ما الكاش يتشال.

## 2. الشاشات الأساسية

من `src/App.tsx`:

| المسار | الشاشة | بتعمل إيه |
| --- | --- | --- |
| `/` | `DashboardScreen` | ملخص اليوم: أعداد الأجهزة وحالاتها، المتأخر، وإيراد وربح اليوم لصاحب المحل |
| `/intake` | `IntakeScreen` | استلام جهاز جديد وفتح أمر شغل |
| `/devices` | `DevicesScreen` | كل الأجهزة، بحث وفلاتر بالحالة والفرع |
| `/devices/:id` | `DeviceDetailScreen` | الجهاز الواحد: الحالة، التكلفة، القطع، الفني، الرسايل، التحويل بين الفروع |
| `/customers` | `CustomersScreen` | العملاء وملفاتهم |
| `/finance` | `FinanceScreen` | الخزن والقيود والعمليات المالية، ومعاها `/finance/trial` و`/pl` و`/vat` و`/cheques` و`/finance/entry/:id` |
| `/inventory` و`/categories` | `InventoryScreen` / `CategoriesScreen` | المخزون والأصناف والأسعار |
| `/used` | `UsedDevicesScreen` | شراء وبيع الأجهزة المستعملة |
| `/work` | `WorkScreen` | شغل الفنيين |
| `/reports` و`/analytics` | `ReportsScreen` / `AnalyticsScreen` | التقارير والتحليلات |
| `/drawer` | `DrawerScreen` | ورديات الخزائن (فتح وقفل) وتقفيل الدرج |
| `/users` | `TeamScreen` | الفريق والدعوات والأدوار (صاحب المحل بس) |
| `/attendance` | `AttendanceScreen` | حضور وانصراف الفريق |
| `/audit` | `AuditScreen` | سجل التغييرات |
| `/settings` | `SettingsScreen` | إعدادات المحل والفروع والقوالب والمظهر |
| `/marketing` | `MarketingScreen` | تذكيرات التسويق (دور التسويق بس) |
| `/t` و`/t/:token` | `TrackingScreen` | صفحة تتبع العميل برمز التتبع |
| `/w/:token` و`/c/:token` و`/up/:token` | `PortalScreen` / `CatalogScreen` / `PhoneUploadScreen` | صفحات عامة برابط: بوابة عميل الجملة (رصيده وكشوفه)، الكتالوج، ورفع صور الاستلام من موبايل العميل |

وفيه مسارات طباعة (`/print/...`) بتظهر حسب الصلاحيات.

## 3. الفلوس

- **دفتر قيود مزدوج:** `journal_entries` + `journal_lines` (`supabase/migrations/0008_ledger.sql`). كل حركة = قيد بسطور، ومجموع المدين = مجموع الدائن.
- **الأرصدة مش متخزنة:** بتتحسب من السطور (`ledger_balance`، `party_balances`، `financial_position`).
- **القيد ما بيتعدلش ولا بيتحذف:** الغلط بيتصلح بقيد عكسي (`reverse_entry`، والربط بعمود `journal_entries.reverses_id`).
- **منع التكرار:** `journal_entries.idem_key` بيمنع تسجيل نفس العملية مرتين لو اتبعتت مرتين.
- **الخزنة:** حساب في `accounts` بـ `kind = 'cash'`، وله `method` (نقدي/محفظة/إنستاباي) و`branch_id` و`holder_id` (الموظف المسؤول). يعني كل فرع ليه خزنه.
- **تقفيل الدرج:** `drawer_closings` لكل خزنة: المتوقع والمعدود والفرق.
- **الوردية (0104):** جدول `shifts`، وواحدة بس مفتوحة لكل خزنة. الربط بيحصل لوحده من trigger على `journal_lines` (`tg_line_shift` بيملا `journal_entries.shift_id`)، فأي دالة فلوس جديدة بتتربط من غير كود زيادة. كاش من غير وردية مرفوض (`E_SHIFT_REQUIRED`) إلا لو المحل قفل `extras.shift.required`. القفل بيستخدم `close_drawer` نفسها. التحويل بين خزنتين: القيد بيتربط بوردية الخزنة المستلمة، ومجاميع كل وردية بتتحسب من سطور خزنتها.
- كل عملية مالية دالة واحدة في القاعدة (transaction واحدة): يا كله يتسجل يا ولا حاجة.

## 4. الأدوار وفين بتتنفذ

- **الدور:** `public.app_role` = `owner`, `reception`, `technician`, `marketing` (`0001_phase1.sql` و`0017_growth.sql`).
- **فوقه صلاحيات دقيقة:** جدول `roles` بعمود `perms` (jsonb) وقوالب جاهزة في `preset_perms` (`0036_roles.sql`).
- **في القاعدة (الحماية الحقيقية):** كل جدول عليه RLS، والقرار بيعتمد على `current_shop_id()`، `current_app_role()`، `has_perm(section, op)`، `can_branch()`، `my_branch_ids()`، `mfa_ok()`.
- **في الواجهة:** `src/App.tsx` بيخفي المسارات بـ `may()` و`grant()` من `src/app/perms.tsx`، والقايمة الجانبية من `src/app/navGroups.ts`. ده إخفاء للراحة، مش حماية.
- **مدير التسويق:** شجرة مسارات منفصلة (`MarketingRoutes` في `src/App.tsx`) فيها `marketing` و`settings` بس، وأي مسار تاني بيرجّعه لـ `/marketing`.

## 5. دوال القاعدة المهمة

| الدالة | بتعمل إيه |
| --- | --- |
| `bootstrap_account` | أول دخول: بيعمل البروفايل، ولو فيه دعوة بضمت الموظف للمحل |
| `current_shop_id` / `current_app_role` / `has_perm` | أساس كل سياسات RLS |
| `my_branch_ids` / `can_branch` | فروع الموظف، والتحقق من فرع معيّن |
| `ledger_post` / `ledger_post_at` / `reverse_entry` | تسجيل قيد، وتسجيل القيد العكسي |
| `financial_position` / `party_balances` | الوضع المالي والأرصدة، للفرع أو للمحل كله |
| `device_paid` / `device_money` | دفعات الجهاز وتكلفته |
| `send_device` / `receive_device` / `cancel_device_transfer` | تحويل جهاز بين الفروع واستلامه وإلغاء التحويل |
| `stock_in` / `write_off` / `post_stock_count` | إدخال مخزون، هالك، واعتماد جرد |
| `marketing_due` / `log_marketing_message` | قايمة تذكيرات التسويق، وتسجيل التذكير (`0103_marketing_role.sql`) |

## 6. النشر والترقية

- **الواجهة:** الدمج على `main` ← Vercel بينشر تلقائيًا.
- **SQL:** بيتشغّل بإيد من Supabase SQL Editor — ملفات `supabase/upgrade/upgrade_part_*.sql` بالترتيب (الشرح في `README.md`، قسم الترقية). مفيش تطبيق تلقائي للميجريشنز.
- **الملفات دي مولّدة:** `npm run db:setup-file` (بيشتغل من `scripts/build-setup.mjs`). أي تعديل بإيد عليها بيتمسح في التوليد اللي بعده.
- **CI:** `.github/workflows/quality.yml` — على كل PR: `checks` (typecheck + lint + vitest + audit:prod) و`db` (Postgres مؤقت + اختبار الترقية). الـ `e2e` بيتشغّل بلابل `e2e` على الـ PR أو يدوي من Actions.
