# AGENTS.md — تطبيق "جوالك" (Gawalak) لإدارة محلات صيانة الموبايل

الملف ده لأي وكيل برمجة بيشتغل على المستودع (OpenCode وغيره). نفس قواعد `CLAUDE.md`، ولازم يفضلوا متطابقين:
**أي تغيير في `CLAUDE.md` لازم يتعمل هنا كمان في نفس الـ PR.**
لو أي طلب اتعارض مع القواعد دي، نبّه صاحب المشروع قبل التنفيذ.

## طريقة الشغل (من 2026-11-17): Claude مدير المشروع، وOpenCode مطوّر
- **من 2026-11-23 (قرار صاحب المشروع): OpenCode بدل Codex.** Claude هو الجلسة الوحيدة على المشروع (مدير ومراجع)، وOpenCode بيكتب الواجهات بس:
  - موديل مجاني دايمًا (مثلًا `opencode/qwen4-max-free`).
  - في worktree منفصل على فرع `opencode/<اسم>` (مفيهوش `.env.local`)، ومن غير push، وما يلمسش `main`.
  - المهمة في `docs/tasks/opencode-<رقم>-<اسم>.md` بنفس شكل مهام Codex، وبنفس قواعد `AGENTS.md`.
  - التشغيل (من Bash، جوه فولدر الـ worktree):
    ```
    git worktree add ../repair-shop-oc -b opencode/<اسم> && cd ../repair-shop-oc && npm ci
    opencode run -m opencode/qwen4-max-free "اقرأ AGENTS.md والتزم بيه، ونفّذ docs/tasks/opencode-<رقم>-<اسم>.md بالظبط. اكتب الاختبارات وشغّلها، واعمل commit على الفرع ده بس. ممنوع push، وممنوع تلمس main، وفي الآخر اكتب ملخص." < /dev/null
    ```
  - الموديل المجاني بيرد "overloaded" أحيانًا وبيعيد لوحده. الإصدار المجرّب: 2.3.0.
  - مفيش Supabase على الجهاز، فـ OpenCode ما يقدرش يجرّب الشاشات: Claude بيشغّل Playwright على GitHub قبل الدمج.
  - لو فشل أو كان ضعيف: Claude يعملها بنفسه، ويكتب السبب في الـ PR.
- **دقايق GitHub Actions:** على كل PR `checks` و`db` وPlaywright اللي ليه علاقة بالتعديل بس. الـ full run مرة بعد كل كام PR. لو الاستهلاك وصل 1700 دقيقة: وقّف وقول لصاحب المشروع.
- **Claude هو مدير المشروع**، وبيكتب لـ OpenCode المهام في `docs/tasks/opencode-<رقم>-<اسم>.md`. **المهمة دي هي المرجع بتاعك بالظبط**:
  - المطلوب.
  - الملفات المسموح تلمسها بس.
  - الممنوع.
  - الاختبارات المطلوبة.
- **ممنوع تلمس أي ملف برّه "الملفات المسموح بيها" في المهمة.** لو محتاج ملف تاني عشان تخلّص، وقّف واكتب ده في الملخص بدل ما تلمسه.
- **إنت شغال في فولدر منفصل (git worktree)** على فرع `opencode/<اسم>` بس:
  - commit على الفرع ده بس.
  - **ممنوع `git push`، وممنوع تلمس `main` أو أي فرع تاني، وممنوع أي حاجة على GitHub.**
  - Claude بيراجع ويفتح PR، و**صاحب المشروع هو اللي بيدمج** في `main`.
- **الحاجات الحساسة:**
  - الحاجات دي:
    - حسابات الفلوس.
    - القيود المحاسبية.
    - RLS والصلاحيات.
    - ملفات SQL/migrations.
  - ما تلمسهاش إلا لو المهمة بتقول كده صراحة، وClaude بيراجعها سطر سطر.
- **جدول المهام الوحيد `docs/WORKBOARD.md` بيحدّثه Claude**، وإنت ما تعدّلوش (ولا `PROGRESS.md`، ده للتاريخ بس).
- **في آخر كل مهمة اكتب ملخص فيه:**
  - الملفات اللي اتغيرت.
  - نتيجة كل اختبار بالأرقام.
  - أي حاجة ما اتعملتش، أو ما اتختبرتش (مثلًا: Docker مش موجود).
- لو المهمة فيها تعارض مع الملف ده، أو مش واضحة: وقّف واكتب السؤال في الملخص، وما تخمّنش.

## صاحب المشروع
- مش مبرمج. أي شرح أو ملخص يكون **بالعربي وبكلام بسيط**، والمصطلحات الفنية بالإنجليزي عادي.

## Git
- **الريبو Public (من 2026-11-25):** أي دراسة منافسين أو خطة بيزنس جديدة تتكتب في "دراسة وتطوير" (في `.gitignore`)، مش في `docs/`. وممنوع أي سر أو بيانات حقيقية في الكود أو الـ commits أو وصف الـ PR.
- **ممنوع force push على أي فرع.**
- الـ commit `f52eb3b` متعلّم Unverified على GitHub، ويفضل زي ما هو.
- فرع `old-v1` مرجع بس، ما يتعدلش.
- رسائل الـ commit واضحة وبالعربي.

## المهارات (قرار صاحب المشروع 2026-11-23)
لكل دور مهارة واحدة. دي المهارات المتسطّبة فعلًا، وما يتسطّبش جديد من غير إذن.
| الدور | المهارة |
|---|---|
| أي bug (اختبار يفشل الأول) | `diagnosing-bugs` |
| فلوس، أو مخزون، أو صلاحيات | `tdd` (نقطة الاختبار المتفق عليها: دوال الـ RPC والـ API في `tests/db`) |
| قبل ما يتقال إن PR فيه كود جاهز للدمج | `code-review` (subagent مستقل)، وملاحظاتها بـ `receiving-code-review`. PR فيه ملفات `.md` بس: مش لازم |
| قبل كلمة "خلص" | `verification-before-completion` (ومعاها بوابة الجودة) |
| طول الشغل | `karpathy-guidelines` |
| تقسيم البنود الكبيرة (نقطة البيع 8، والموبايلات بالـ IMEI 9) قبل التنفيذ | `to-tickets` |
| الجلسة طولت جدًا | `handoff`، والملف في `docs/HANDOFF.md` (مش الفولدر المؤقت)، وقول لصاحب المشروع يفتح جلسة جديدة |
| كل فترة، أو غلطة اتكررت | `claude-md-improver`: اعرض الـ diff واستنى الموافقة |
- `to-tickets` و`handoff` ما بيشتغلوش غير لما صاحب المشروع يكتبهم (`/to-tickets` و`/handoff`): اطلبهم منه وقت الحاجة. التذاكر بعد موافقته في `docs/tasks/`.
- **ممنوع تشغيل:** `headroom`، و`replica-all`، و`task-observer`، و`graphify`.

## الجهاز والأدوات
- المشروع في `E:\mahmoud\repair-shop` (مش `System32`): اتأكد من الفولدر الأول.
- مفيش Docker ولا PostgreSQL على الجهاز: `test:db` وPlaywright على GitHub Actions بس. اختبارات معيّنة:
  `gh workflow run quality.yml --ref <فرع> -f specs="tests/e2e/a.spec.ts" -f projects='["desktop-dark"]'`
- الترقية أجزاء في `supabase/upgrade/upgrade_part_N.sql` (بتتولد بـ `npm run db:setup-file`). أي PR فيه SQL: اكتب في وصفه وفي التقرير أنهي جزء يتشغّل على طول بعد ما صاحب المشروع يدمج (Vercel بينشر `main` فورًا).
- `npm test` على ويندوز: 3 بيفشلوا (التباين بسبب CRLF، ومهلة `ledger`) وبيعدّوا على GitHub.
- فولدر "دراسة وتطوير" ما بيترفعش.

## المنتج
- تطبيق مثبّت (PWA)، مش موقع. ممنوع أي صفحة تسويقية أو Landing Page.
- الأساس الكمبيوتر، ولازم يشتغل كويس على الموبايل. والوضع الداكن هو الأساسي، وفيه وضع فاتح كامل.
- **العربي أولًا من اليمين لليسار**، والإنجليزي كامل كمان. لغة واحدة وثيم واحد متسقين في كل الشاشات.
- الصفحات العامة (من غير تسجيل دخول) بـ token عشوائي بس: التتبع (`#/t/`)، ورفع صور الاستلام (`#/up/`)، والكتالوج (`#/c/`)، وبوابة الجملة (`#/w/`). الـ token هو الطريق الوحيد، وعمرها ما بتعرض بيانات عميل تاني ولا تكلفة على المحل. وصفحة التتبع (قرار صاحب المشروع 2026-12-03) بتعرض حالة الجهاز ده وتواريخها، والموديل، والإجمالي والمدفوع والمتبقي بتوعه بس، وعمرها ما بتعرض اسم العميل ولا رقمه ولا أجهزته التانية ولا دينه الكلي.

## قواعد ثابتة (ما تتكسرش)
- **الفلوس بالقروش أعداد صحيحة (integer).** ممنوع أي عدد عشري في أي حساب. التحويل لجنيه في العرض بس.
- **الدفتر المحاسبي:** كل قيد متوازن (مدين = دائن). **القيد ما بيتعدلش ولا بيتحذف**، والتصحيح بقيد عكسي (`reverse_entry`) بس. الأرصدة ما بتتخزنش، بتتحسب من القيود. كل حساب فلوس بدالة RPC جوه transaction.
- **الحذف soft delete بس** (`deleted_at`). الحذف الفعلي ممنوع (فيه trigger `block_delete`).
- **أعمدة كل جدول:** `id` (UUID من التطبيق)، `shop_id`، `created_at`، `updated_at`، `deleted_at`.
- **الحماية في قاعدة البيانات مش في الشاشة:** RLS على كل جدول بتعزل كل محل، وكل فرع (`can_branch` / `all_my_branches`). الصلاحيات بـ `perm_require` / `grant_require` / `ledger_require`. الموظف بيشوف فرعه بس، والفني ما يشوفش أسعار ولا أرباح ولا بيانات عملاء.
- **سجل النشاط (`audit_log`)** إضافة بس، ما بيتعدلش ولا بيتحذف حتى لصاحب المحل.
- **الأسرار:** في `.env.local` (صاحب المشروع بيكتبها بنفسه): **ممنوع تقراه أو تطبعه أو تعمله commit**. ممنوع مفتاح `service_role` في كود الواجهة، وممنوع تطبع أي مفتاح. الأسرار التانية (رقم البطاقة، كلمة سر الجهاز، token تيليجرام) في Vault.
- **ممنوع أي خدمة مدفوعة.** الواتساب روابط `wa.me` بس، ومن غير SMS.
- **ممنوع تبني:** خانة "جهاز مشبوه"، والصيانة الخارجية، والفاتورة الإلكترونية للضرائب (مكانها في القاعدة بس)، وأي مشاركة بيانات بين المحلات.
- **ممنوع نسخ** كود أو نصوص أو صور أو براند من أي برنامج تاني. أفكار بس.
- مكتبات معروفة بس، واتأكد من اسم الحزمة وإصدارها، وقول محتاجها ليه قبل ما تثبّتها.

## التصميم
- كل الألوان والمقاسات من `src/styles/tokens.css`. ممنوع ألوان أو مقاسات مكتوبة مباشرة.
- IBM Plex Sans Arabic للكلام، وIBM Plex Mono للأرقام (`.num`). الحركة 150–250ms وبتتلغي مع `prefers-reduced-motion`.
- كل شاشة ليها: تحميل (skeleton)، وحالة فاضية مفيدة، وخطأ واضح بالعربي. WCAG AA، وكل حاجة بالكيبورد، وfocus ظاهر.
- ممنوع الإيموجي في الواجهة، وممنوع الشكل الافتراضي لأي مكتبة من غير تخصيص.

## الترجمة (اختبارات بتفرضها)
- **ممنوع نص عربي مكتوب في ملفات `.ts`/`.tsx`.** كل الكلام في `src/i18n/ar.json` و`src/i18n/en.json` (نفس المفاتيح في الاتنين). والبيانات الثابتة في `src/data/*.json`.
- ممنوع `rpc<T[]>(` بالـ generics جوه ملفات `.tsx` (الاختبار بيعتبرها نص إنجليزي). استخدم `(await rpc(...)) as T[]`، أو حط المساعدات في ملف `.ts`.
- أي جدول جديد عليه `zz_audit` محتاج اسم عربي في `audit.entities.<table>`، وأي action جديد في `audit_log` محتاج `audit.actions` و`audit.sentence`.

## ملفات SQL (Supabase)
1. **ملف جديد مرقّم بس:** `supabase/migrations/NNNN_<اسم>.sql` (الرقم اللي بعد آخر ملف). **ممنوع تعدّل ملف اتعمل merge في `main`** (أصحاب المحلات شغّلوه خلاص).
2. لتعديل دالة موجودة: انسخ **آخر تعريف** ليها (دوّر في كل الملفات على آخر `create or replace function public.<name>`)، وعدّل عليه، واكتب فوقها تعليق `-- <name>: (src: NNNN_...) + التعديل`. ما تنسخش تعريف قديم (هيرجّع ميزات اتشالت).
3. كل جدول جديد: الأعمدة الخمسة، و`enable row level security` وسياساته، و`set_updated_at`، و`block_delete`، و`a_force_shop_id` لو مناسب، و`zz_audit`.
4. أي جدول جديد فيه بيانات محل لازم يتضاف لـ `backup_snapshot` و`restore_backup` (آخر تعريف ليهم)، بالترتيب الصح للـ foreign keys.
5. أي دالة الزائر (anon) يقدر يشغّلها لازم تتضاف لقايمة `allowed` في `tests/db/security.test.ts` (وده مقصود يفرض المراجعة).
6. **بعد أي تعديل في الـ migrations شغّل:** `npm run db:setup-file`
   - بيعمل `supabase/setup_all.sql` (مشروع جديد فاضي) و`supabase/upgrade_existing.sql` (ترقية مشروع شغّال: بيشوف الموجود ويشغّل الناقص بس).
   - فيه اختبار وحدة بيفشل لو الملفين مش محدّثين.
   - كل ملف لازم يبقى ليه "بصمة" (جدول، أو عمود، أو index، أو trigger، أو policy، أو سطر مميز في دالة) عشان `upgrade_existing.sql` يعرف إنه اتشغّل. لو الملف بيعدّل دوال بس، خلّي فيه حاجة جديدة مميزة.
7. شغّل `npm run test:upgrade` بعد أي migration جديد.

## بوابة الجودة (قبل ما تقول خلصت)
| الأمر | لازم |
|---|---|
| `npm run typecheck` | من غير أخطاء |
| `npm run lint` | نضيف |
| `npm test` | كل اختبارات الوحدة (الحسابات والانتقالات والترجمة والملفات المولّدة) |
| `npm run test:db` | قاعدة بيانات حقيقية (Postgres 16 محلي، مؤقت) |
| `npm run test:upgrade` | لو فيه migration جديد |
| `npm run audit:prod` | من غير ثغرات high أو critical في البرنامج |
| `npm run test:e2e` | على الأربع مشاريع (كمبيوتر وموبايل، داكن وفاتح) |

- **الحالات الصعبة:** أرقام عربية، حقول فاضية، مبالغ كبيرة، مستخدم بدون صلاحية، انقطاع النت، فرعين.
- **اختبار الاختبارات:** اكسر حماية واحدة عن قصد في كل مهمة، واتأكد إن اختبار فشل، ورجّعها (واكتب ده في الملخص).
- **ممنوع تعطيل اختبار أو تخطيه أو تضعيفه عشان يعدّي.** لو فشل: صلّح السبب. لو الاختبار نفسه غلط، صلّحه واشرح ليه في الملخص.
- ممنوع تقول "خلص" قبل ما كل ده يعدّي.

## تشغيل الاختبارات
- **الوحدة:** `npm test`
- **قاعدة البيانات:** `npm run test:db` (محتاج PostgreSQL 16 متثبّت: `/usr/lib/postgresql/16/bin`. بيشغّل Postgres مؤقت ويطبّق `tests/db/supabase-stub.sql` و`supabase/setup_all.sql`). ملف واحد: `DB_TEST_FILTER=tests/db/<file>.test.ts npm run test:db`.
- **الترقية:** `npm run test:upgrade` (حالات محددة: `UPGRADE_CASES="0 28 57" npm run test:upgrade`).
- **لو Docker مش موجود:** شغّل الوحدة وtypecheck وlint (وtest:db لو PostgreSQL 16 متثبّت)، واكتب صريح إن e2e ما اتشغّلش.
- **e2e (Playwright):**
  1. Supabase محلي: `npx supabase start` (Docker)، وطبّق `supabase/setup_all.sql` على قاعدة `postgres` في `127.0.0.1:54322`.
     - لـ 2FA: في `supabase/config.toml` المحلي `[auth.mfa.totp] enroll_enabled = true` و`verify_enabled = true`.
  2. `E2E_SUPABASE_URL=http://127.0.0.1:54321 E2E_SUPABASE_ANON_KEY=<anon key من supabase status> npm run test:e2e -- --trace off`
  3. ملف واحد أو مشروع واحد: `... npx playwright test tests/e2e/<file>.spec.ts --project=desktop-dark`.
  - المشاريع: `desktop-dark` و`desktop-light` و`mobile-dark` و`mobile-light`.
  - ما تشغّلش اختبارات تقيلة (test:db أو e2e) بالتوازي مع الاختبار الكامل: الضغط على الجهاز بيعمل فشل وهمي في اختبارات التوقيت.

## بعد كل مهمة
- commit برسالة واضحة على فرعك، والملخص في الآخر.
- `docs/CHANGES.md` و`README.md` بس لو المهمة سمحت بيهم.

## Definition of done (mandatory before saying a task is finished)
1. Run build, lint, and typecheck. All must pass.
2. Open every changed page at 390px width (RTL) and on desktop width, and check it visually.
3. Test the edge cases: empty state (no data), invalid input (empty field, wrong number, negative amount), and double-click / double-submit on any save or payment button. A double-click must never create a duplicate sale, payment, or ticket.
4. Use the demo account only. Never use real customer data in tests.
5. Write a short report: what changed, what you tested, the result of each check, and anything you noticed but did not fix.
