import { expect, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';

/** اسم قاعدة الجهاز (IndexedDB) للمشروع اللي الاختبار شغال عليه: نفس projectRef في src/lib/project.ts */
export const DEVICE_DB = `warsha-${new URL(process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:24321').host.replace(/[^a-z0-9]+/g, '-')}`;

/** يظبط اللغة والوضع والمؤثرات قبل ما الصفحة تفتح */
export async function prefs(page: Page, info: TestInfo, o: { lang?: 'ar' | 'en'; effects?: boolean } = {}) {
  const theme = (info.project.metadata as { theme?: string }).theme ?? 'dark';
  await page.addInitScript(
    ([t, l, e]) => {
      try {
        if (!sessionStorage.getItem('__prefs_set')) {
          localStorage.setItem('theme', t);
          localStorage.setItem('lang', l);
          localStorage.setItem('effects', e);
          sessionStorage.setItem('__prefs_set', '1');
        }
      } catch {
        /* */
      }
    },
    [theme, o.lang ?? 'ar', o.effects ? '1' : '0'] as const,
  );
  watchNetwork(page, info);
}

/**
 * تشخيص: الطلبات اللي فشلت أو رجعت خطأ من السيرفر، وأخطاء الكونسول. بتتطبع بس لو الاختبار فشل،
 * عشان لو حاجة فشلت تحت ضغط التشغيل الكامل يبان السبب بالظبط (من غير ما نعيد التشغيل).
 */
function watchNetwork(page: Page, info: TestInfo) {
  const log: string[] = [];
  const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  const t0 = Date.now();
  const short = (u: string) => u.replace(/^https?:\/\/[^/]+/, '').slice(0, 140);
  page.on('requestfailed', (r) => log.push(`${at()} FAILED ${r.method()} ${short(r.url())} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 500 || (r.status() >= 400 && r.url().includes('/rest/v1/'))) {
      const line = `${at()} HTTP ${r.status()} ${r.request().method()} ${short(r.url())}`;
      log.push(line);
      // رسالة السيرفر نفسها (كود الخطأ من PostgreSQL) عشان السبب يبان من غير إعادة تشغيل
      void r
        .text()
        .then((b) => {
          const i = log.indexOf(line);
          if (i >= 0) log[i] = `${line} ${b.replace(/\s+/g, ' ').slice(0, 240)}`;
        })
        .catch(() => undefined);
    }
  });
  page.on('console', (m) => m.type() === 'error' && log.push(`${at()} CONSOLE ${m.text().slice(0, 200)}`));
  page.on('pageerror', (e) => log.push(`${at()} PAGEERROR ${String(e).slice(0, 200)}`));
  page.on('close', () => {
    if (info.status !== info.expectedStatus && log.length) console.log(`--- network/console (${info.title}) ---\n${log.slice(-60).join('\n')}`);
  });
}

/**
 * نافذة فلوس بتختار الخزنة لوحدها: قايمة الخزن بتتأخر عن قصد، والحفظ لازم يفضل مقفول لحد ما توصل.
 * open بيفتح النافذة. لو الحفظ مفتوح والقايمة لسه في السكة، الضغطة السريعة بتطلع "اختار الخزنة" والخزنة ظاهرة مختارة.
 */
export async function saveWaitsForBoxes(page: Page, open: () => Promise<void>, save: Locator, box?: Locator) {
  let release!: () => void;
  const gate = new Promise<void>((ok) => (release = ok));
  const cash = (u: URL) => u.pathname.endsWith('/rest/v1/accounts') && u.searchParams.get('kind') === 'eq.cash';
  await page.route(cash, async (r) => {
    await gate;
    await r.continue();
  });
  try {
    await open();
    await expect(save).toBeVisible();
    await expect(save).toBeDisabled();
  } finally {
    release();
  }
  await expect(save).toBeEnabled();
  if (box) await expect(box.locator('option').first()).toBeAttached();
  await page.unroute(cash);
}

/** يستنى الشاشة الافتتاحية تختفي */
export async function afterSplash(page: Page) {
  await page.waitForFunction(() => !document.querySelector('.z-\\[100\\]'), null, { timeout: 15_000 });
}

/** كود التأكيد من صندوق البريد المحلي (Mailpit) */
export async function otpFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(`http://127.0.0.1:24324/api/v1/search?query=${encodeURIComponent('to:' + email)}`)).json();
    if (r.messages?.length) {
      const m = await (await fetch(`http://127.0.0.1:24324/api/v1/message/${r.messages[0].ID}`)).json();
      const code = (m.Text.match(/\b\d{6}\b/) || [])[0];
      if (code) return code;
    }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error('no otp for ' + email);
}

export const uniq = (p: string) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;

export const PASS = 'Secure#2026x';

export async function noHorizontalScroll(page: Page) {
  // عرض الشاشة المطلوب، مش innerWidth: على الموبايل بيكبر مع الصفحة الأعرض، فكان بيقول صفر والعيب موجود
  const width = page.viewportSize()!.width;
  const overflow = (await page.evaluate(() => document.documentElement.scrollWidth)) - width;
  expect(overflow).toBeLessThanOrEqual(1);
}

/**
 * بيكتب في الخانة ويتأكد إن النص وصل. أول تحميل على سيرفر التطوير بطيء، والخطوة اللي قبلها بتفضل ظاهرة
 * لحظة وهي بتختفي، فالكتابة ممكن تروح لنسخة بتتشال. لو ده حصل بيكتب تاني.
 */
export async function fillSure(page: Page, selector: string, index: number, value: string) {
  for (let i = 0; i < 4; i++) {
    const el = page.locator(selector).nth(index);
    await el.fill(value);
    if ((await el.inputValue().catch(() => '')) === value) return;
    await page.waitForTimeout(300);
  }
  await expect(page.locator(selector).nth(index)).toHaveValue(value);
}

/** رابط التأكيد من الإيميل (Mailpit المحلي) */
export async function linkFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(`http://127.0.0.1:24324/api/v1/search?query=${encodeURIComponent('to:' + email)}`)).json();
    if (r.messages?.length) {
      const m = await (await fetch(`http://127.0.0.1:24324/api/v1/message/${r.messages[0].ID}`)).json();
      const href = (/href="(http[^"]*verify[^"]*)"/.exec(m.HTML ?? '') || [])[1];
      if (href) return href.replace(/&amp;/g, '&');
    }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error('no link for ' + email);
}

/** التسجيل لحد خطوة تأكيد الإيميل */
export async function startRegister(page: Page, email: string, shopName = 'مركز الاختبار', ownerName = 'محمود حسن') {
  await page.goto('/#/register');
  await afterSplash(page);
  // (أول فتح على npm run dev ممكن الشاشة تترسم تاني وتمسح اللي اتكتب في أول جزء من الثانية)
  await fillSure(page, 'form input', 0, shopName);
  await fillSure(page, 'form input', 1, ownerName);
  await page.getByRole('button', { name: 'التالي' }).click();
  await page.locator('input[type=email]').fill(email);
  await fillSure(page, 'input[type=password]', 0, PASS);
  await fillSure(page, 'input[type=password]', 1, PASS);
  await expect(page.locator('input[type=password]').nth(0)).toHaveValue(PASS);
  await page.getByRole('button', { name: 'التالي' }).click();
  await page.locator('input[autocomplete=one-time-code]').waitFor();
}

/** باقي خطوات المعالج (البلد، والدفع، والهوية، والمظهر) لحد لوحة التحكم */
export async function finishWizard(page: Page) {
  await expect(page.getByRole('heading', { name: 'البلد والعملة' })).toBeVisible();
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(page.getByRole('heading', { name: 'طرق الدفع' })).toBeVisible();
  await page.getByRole('button', { name: 'التالي' }).click();
  // U1: شكل الشغل (الافتراضي محل واحد)
  await expect(page.getByRole('heading', { name: 'شكل شغلك' })).toBeVisible();
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(page.getByRole('heading', { name: 'هوية المحل' })).toBeVisible();
  await page.getByRole('button', { name: 'تخطّي' }).click();
  await expect(page.getByRole('heading', { name: 'المظهر' })).toBeVisible();
  await page.getByRole('button', { name: 'ابدأ الشغل' }).click();
  await expect(page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
}

/** 0104: الوردية مطلوبة افتراضيًا قبل أي كاش. الاختبارات القديمة مش عن الورديات، فالإلزام بيتقفل للمحل بعد التسجيل */
async function shiftOptional(page: Page) {
  const status = await page.evaluate(
    async ([url, anon]) => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      const token = JSON.parse(localStorage.getItem(key)!).access_token as string;
      const r = await fetch(`${url}/rest/v1/rpc/set_shop_extras`, {
        method: 'POST',
        headers: { apikey: anon, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_patch: { shift: { required: false } }, p_merge: true }),
      });
      return r.status;
    },
    [process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:24321', process.env.E2E_SUPABASE_ANON_KEY ?? ''] as const,
  );
  expect(status).toBeLessThan(300);
}

/** shift: true = المحل بالسلوك الافتراضي الحقيقي (الوردية مطلوبة) */
export async function registerShop(page: Page, email: string, shopName = 'مركز الاختبار', opts: { branches?: { name: string; kind?: 'both' | 'repair' | 'sales' }[]; shift?: boolean } = {}) {
  await startRegister(page, email, shopName);
  await page.locator('input[autocomplete=one-time-code]').click();
  await page.keyboard.type(await otpFor(email));
  await expect(page.getByRole('heading', { name: 'البلد والعملة' })).toBeVisible();
  if (!opts.shift) await shiftOptional(page);
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(page.getByRole('heading', { name: 'طرق الدفع' })).toBeVisible();
  await page.getByRole('button', { name: 'التالي' }).click();
  // U1: شكل الشغل (الافتراضي محل واحد)
  await expect(page.getByRole('heading', { name: 'شكل شغلك' })).toBeVisible();
  if (opts.branches?.length) {
    await page.getByRole('radio', { name: /محل ليه فروع/ }).click();
    for (let i = 2; i < opts.branches.length; i++) await page.getByTestId('layout-add').click();
    for (const [i, b] of opts.branches.entries()) {
      await fillField(page.getByLabel(`اسم الفرع ${i + 1}`, { exact: true }), b.name);
      if (b.kind) await page.getByLabel(`نوع الفرع ${i + 1}`, { exact: true }).selectOption(b.kind);
    }
  }
  await page.getByRole('button', { name: 'التالي' }).click();
  // هوية المحل: خطوة اختيارية
  await expect(page.getByRole('heading', { name: 'هوية المحل' })).toBeVisible();
  await page.getByRole('button', { name: 'تخطّي' }).click();
  await expect(page.getByRole('heading', { name: 'المظهر' })).toBeVisible();
  await page.getByRole('button', { name: 'ابدأ الشغل' }).click();
  await expect(page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
}


export async function activateInvite(browser: Browser, info: TestInfo, email: string, landing = 'لوحة التحكم') {
  const ctx = await browser.newContext(info.project.use);
  const page = await ctx.newPage();
  await prefs(page, info);
  await page.goto('/#/join');
  await afterSplash(page);
  await expect(page.getByRole('heading', { name: 'تفعيل حساب موظف' })).toBeVisible();
  await page.locator('input[type=email]').fill(email);
  await fillSure(page, 'input[type=password]', 0, PASS);
  await fillSure(page, 'input[type=password]', 1, PASS);
  await expect(page.locator('input[type=password]').nth(0)).toHaveValue(PASS);
  await page.getByRole('button', { name: 'التالي' }).click();
  await page.locator('input[autocomplete=one-time-code]').waitFor();
  await page.locator('input[autocomplete=one-time-code]').click();
  await page.keyboard.type(await otpFor(email));
  await expect(page.getByRole('heading', { name: landing })).toBeVisible();
  return { ctx, page };
}


/** كام حركة حوالين نص مربع التوقيع (شاشة المحل الكاملة، أو صفحة العميل). hover بيستنى المربع يثبت وبيتأكد إنه مش متغطي */
export async function draw(page: Page) {
  const area = page.getByLabel('مكان التوقيع');
  await area.hover();
  const b = (await area.boundingBox())!;
  const at = (i: number) => page.mouse.move(b.x + b.width / 2 - 60 + i * 15, b.y + b.height / 2 + (i % 2 ? 15 : -10));
  await at(0);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await at(i);
  await page.mouse.up();
}

/** الشاشة الكاملة المفتوحة: يوقّع ويدوس "تم" */
export async function signOpen(page: Page) {
  await draw(page);
  await page.getByTestId('sign-fullscreen-done').click();
  await expect(page.getByTestId('sign-fullscreen')).toHaveCount(0);
}

/** العميل بيوقّع على شاشة المحل قبل الحفظ (من زرار "افتح شاشة التوقيع") */
export async function sign(page: Page) {
  await page.getByTestId('sign-open').click();
  await signOpen(page);
  await expect(page.getByTestId('proof-preview')).toBeVisible();
}

/** العميل بيقول اسمه: الاستقبال بيكتبه ويعلّم على الموافقة */
export async function signTyped(page: Page, name: string) {
  await page.getByLabel('العميل كتب اسمه').check();
  await fillField(page.getByTestId('proof-name-input'), name);
  await page.getByTestId('proof-picker').getByRole('checkbox').check();
}

/** العميل بيفتح رابط الكود المعروض من موبايله (متصفح تاني من غير دخول) ويوقّع */
export async function signByPhone(page: Page, browser: Browser, info: TestInfo, seen?: (phone: Page) => Promise<void>) {
  const url = await page.getByTestId('sign-qr-link').innerText();
  const ctx = await browser.newContext(info.project.use);
  const phone = await ctx.newPage();
  await prefs(phone, info);
  await phone.goto(url.replace(/^.*#/, '/#'));
  await expect(phone.getByTestId('sign-page')).toBeVisible();
  await seen?.(phone);
  await draw(phone);
  await phone.getByTestId('sign-page-done').click();
  await expect(phone.getByText('تم التوقيع. ارجع للمحل')).toBeVisible();
  await ctx.close();
}

/** نافذة تأكيد التسليم: "تأكيد" بتفتح شاشة التوقيع، وبعد "تم" التسليم بيكمّل لوحده */
export async function confirmDelivery(page: Page) {
  await page.getByTestId('deliver-signature').waitFor();
  await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await signOpen(page);
}

/** استلام جهاز سريع، وبيرجّع رابط صفحة الجهاز */
export async function quickIntake(page: Page, phone: string, name = 'عميل') {
  await page.goto('/#/intake');
  await page.locator('#intake-phone').fill(phone);
  await page.getByLabel('اسم العميل').fill(name);
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة مكسورة');
  await sign(page);
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await page.getByRole('button', { name: 'فتح الجهاز' }).click();
  await expect(page.getByRole('button', { name: 'جاري الفحص', exact: true })).toBeVisible();
  return page.url().replace(/^.*#/, '/#');
}

/**
 * كتابة المبلغ في نافذة فلوس: بيستنى النافذة تبقى جاهزة الأول (القوايم وصلت والمبلغ المستحق اتحط)،
 * لأن الكتابة في أول جزء من الثانية بعد الفتح (تحت ضغط) كانت ممكن تضيع والمستحق يتسجل بدالها.
 * وبيتأكد إن المبلغ اتكتب فعلًا.
 */
export async function fillAmount(dlg: Locator, value: string) {
  const form = dlg.locator('form[data-ready]');
  if (await form.count()) await expect(form.first()).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  const input = dlg.getByLabel('المبلغ');
  await expect(input).toBeEditable();
  await fillField(input, value);
}

/**
 * بيكتب في خانة (Locator) ويتأكد إن النص وصل، ولو ضاع بيكتب تاني (لحد 4 مرات).
 * اتأكدنا بالتتبع (trace) إن تحت ضغط التشغيل الكامل، أول كتابة بعد ما نافذة تفتح على طول ممكن توصل للمتصفح
 * من غير ما React يستلمها، فالخانة بترجع فاضية. النتيجة المطلوبة نفسها ما بتتغيرش: القيمة لازم توصل.
 */
export async function fillField(input: Locator, value: string) {
  for (let i = 0; i < 4; i++) {
    await input.fill(value);
    try {
      await expect(input).toHaveValue(value, { timeout: 1500 });
      return;
    } catch {
      /* ضاعت: نكتب تاني */
    }
  }
  await expect(input).toHaveValue(value);
}

/**
 * S6: خانة الصنف بحث وكتابة: بنكتب جزء من الاسم ونختار النتيجة (ولو query فاضي: أول صنف).
 * qty (اختياري): الكمية المتاحة اللي لازم تبان جنب النتيجة.
 */
export async function pickItem(scope: Page | Locator, query: string | null, opts: { label?: string; name?: string; qty?: number } = {}) {
  const page = 'page' in scope && typeof (scope as Locator).page === 'function' ? (scope as Locator).page() : (scope as Page);
  const box = scope.getByRole('combobox', { name: opts.label ?? 'الصنف', exact: true });
  await box.click();
  if (query) await fillField(box, query);
  const all = page.getByTestId('picker-option');
  let opt = all;
  if (opts.name) opt = opt.filter({ hasText: opts.name });
  else if (query) opt = opt.filter({ hasText: query });
  opt = opt.first();
  await expect(opt).toBeVisible();
  if (opts.qty != null) await expect(opt.getByTestId('picker-qty')).toContainText(String(opts.qty));
  // بالكيبورد (الأسهم وEnter) زي المستخدم. بس الأول نستنى القايمة تثبت (البيانات ممكن لسه بتوصل
  // تحت الضغط)، عشان Enter ما يقعش على "صنف جديد" بدل الصنف المطلوب
  let names = await all.allInnerTexts();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = await all.allInnerTexts();
    if (now.join('|') === names.join('|')) break;
    names = now;
  }
  const target = await opt.innerText();
  const at = Math.max(0, names.indexOf(target));
  for (let i = 0; i < at; i++) await box.press('ArrowDown');
  await box.press('Enter');
  await expect(page.getByTestId('picker-option')).toHaveCount(0);
  // الصنف اتختار فعلًا، مش فورم "صنف جديد"
  await expect(page.getByTestId('new-item-inline')).toHaveCount(0);
}

/**
 * تشخيص الخلفية المتحركة (قرار صاحب المشروع: لو اختبار الحركة فشل في تشغيل كامل، يبان السبب بالظبط):
 * بيطبع حالة الحارس وآخر قراءات الإطارات لو الشرط فشل، وبعدين بيرمي نفس الخطأ.
 */
export async function withMotionDiag<T>(page: Page, what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const d = await page
      .evaluate(() => {
        const m = (window as unknown as { __motionDiag?: { log: unknown[] } & Record<string, unknown> }).__motionDiag;
        // قراءات لحظة الوقوف (محفوظة على الجهاز، فبتفضل حتى بعد إعادة تحميل الصفحة)
        let why: string | null = null;
        try {
          why = localStorage.getItem('bg-still-why');
        } catch {
          why = null;
        }
        return (m ? JSON.stringify({ ...m, log: m.log.slice(-25) }) : 'no __motionDiag') + `\nlast trip: ${why ?? 'none'}`;
      })
      .catch((x) => `diag failed: ${String(x)}`);
    console.log(`--- motion diag (${what}) ---\n${d}`);
    throw e;
  }
}


/**
 * رصيد افتتاح في «كاش الدرج» (إضافة رأس مال بسبب): من 0095 الخزنة ما تبقاش بالسالب،
 * فأي اختبار بيشتري أو بيصرف من محل جديد لازم يحط فلوس الأول.
 */
export async function addCapital(page: Page, amount: string) {
  await page.goto('/#/finance');
  await afterSplash(page);
  await page.getByRole('button', { name: 'إضافة رأس مال', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('الخزنة').selectOption({ label: 'كاش الدرج' });
  await fillAmount(dlg, amount);
  await fillField(dlg.getByLabel('السبب'), 'رصيد الافتتاح');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  await expect(dlg).toHaveCount(0);
}
