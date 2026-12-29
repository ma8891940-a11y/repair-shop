import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterSplash, fillAmount, prefs, quickIntake, registerShop, uniq, confirmDelivery, sign } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

// S5 (تعديل صاحب المشروع): استيكر صغير وبسيط بمقاسات، و"طباعة وإرسال" في شاشة الاستلام نفسها وصفحة الجهاز
const PRESETS = ['30x20', '38x25', '40x30', '50x25', '50x30', '58x40', '60x40'];

/** كل سطر في الاستيكر جوه حدوده (من غير ما يطلع بره)، والمحتوى كله داخل في الارتفاع */
async function fitsInside(page: Page, testid: string) {
  return page.getByTestId(testid).first().evaluate((el) => {
    const box = el.getBoundingClientRect();
    // السطور نفسها (مش الأجزاء اللي جوه سطر الفلوس، دي بتتقص بـ "..." جوه السطر)
    const lines = [...el.children] as HTMLElement[];
    const out = lines
      .filter((c) => {
        const r = c.getBoundingClientRect();
        return !(r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 && r.left >= box.left - 0.5 && r.right <= box.right + 0.5);
      })
      .map((c) => `${c.dataset.testid}:${Math.round(c.getBoundingClientRect().bottom - box.bottom)}`);
    return { inside: out.length === 0, out: out.join(','), fitsHeight: el.scrollHeight <= el.clientHeight + 1, sh: el.scrollHeight, ch: el.clientHeight, lines: lines.length };
  });
}

test('الاستيكر: المقاسات السبعة كل البيانات جوه حدوده، والمقاس باليد والإطار والإزاحة والنسخ بيتحفظوا', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await registerShop(page, uniq('stk'), 'محل الاستيكر');
  await page.goto('/#/settings?tab=print');
  const ps = page.getByTestId('print-settings');
  // الافتراضي: 40×30، ومفيش حاجة تلقائي
  await expect(ps.getByTestId('preset-40x30')).toHaveAttribute('aria-pressed', 'true');
  for (const a of ['طباعة حرارية (إيصال الاستلام)', 'طباعة ورقية (إيصال A4)', 'استيكر الجهاز', 'ملصق QR للتتبع', 'إرسال واتساب للعميل']) {
    await expect(ps.getByRole('checkbox', { name: a })).toHaveAttribute('data-state', 'unchecked');
  }
  await expect(ps).toContainText('ومن غير هوامش');
  await expect(ps).not.toContainText('None');
  // المعاينة الحية: كل مقاس، والبيانات كلها جوه
  for (const p of PRESETS) {
    await ps.getByTestId(`preset-${p}`).click();
    await expect(ps.getByTestId('preview-sticker')).toHaveAttribute('data-size', p);
    const r = await fitsInside(page, 'preview-sticker');
    // استيكر الاستلام: الرأس و4 صفوف (الاسم والعطل والموبايل والجهاز)، وكله جوه
    expect(r, p).toMatchObject({ inside: true, fitsHeight: true, lines: 5 });
    expect(await fitsInside(page, 'preview-sticker-out'), `out ${p}`).toMatchObject({ inside: true, fitsHeight: true, lines: 6 });
  }
  // المقاس باليد، والإطار، والإزاحة، والنسخ ← بعد إعادة التحميل زي ما هي
  await ps.getByTestId('sticker-w').fill('45');
  await ps.getByTestId('sticker-h').fill('28');
  await ps.getByRole('button', { name: 'احفظ المقاس' }).click();
  await expect(ps.getByTestId('preview-sticker')).toHaveAttribute('data-size', '45x28');
  await ps.getByRole('checkbox', { name: 'طباعة الإطار حوالين الاستيكر' }).click();
  // كل تغيير بيتحفظ على السيرفر بالترتيب: نستنى الحفظ اللي فيه القيمة الجديدة يوصل (مش وقت ثابت ولا أي حفظ)
  const saved = (has: string) =>
    page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/set_shop_extras') && (r.request().postData() ?? '').includes(has) && r.ok());
  let done = saved('"dx":1.5');
  await ps.getByTestId('sticker-dx').fill('1.5');
  await ps.getByTestId('sticker-dx').blur();
  await done;
  done = saved('"copies":2');
  await ps.getByTestId('sticker-copies').fill('2');
  await done;
  await page.reload();
  await afterSplash(page);
  await expect(page.getByTestId('preview-sticker')).toHaveAttribute('data-size', '45x28');
  await expect(page.getByRole('checkbox', { name: 'طباعة الإطار حوالين الاستيكر' })).toHaveAttribute('data-state', 'checked');
  await expect(page.getByTestId('sticker-dx')).toHaveValue('1.5');
  await expect(page.getByTestId('sticker-copies')).toHaveValue('2');
  // طباعة اختبار (إطار ومسطرة) بالمقاس
  await page.goto('/#/print/sticker-test/test');
  await expect(page.getByTestId('sticker-test')).toContainText('45 × 28 mm');
});

test('طباعة وإرسال في شاشة الاستلام: التلقائي بيتعمل لوحده، وكل زرار بضغطة وعلامة، والاستيكر فيه الباقي صح، ورقم محفوظ، وصفحة الجهاز فيها نفس الأزرار', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await page.addInitScript(() => {
    window.print = () => undefined;
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u: string) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return {} as Window;
    }) as typeof window.open;
  });
  await registerShop(page, uniq('psend'), 'محل الطباعة');
  // تلقائي بعد الاستلام: الاستيكر والورقي والـ QR
  await page.goto('/#/settings?tab=print');
  const ps = page.getByTestId('print-settings');
  for (const a of ['استيكر الجهاز', 'طباعة ورقية (إيصال A4)', 'ملصق QR للتتبع']) {
    await ps.getByRole('checkbox', { name: a }).click();
    await expect(ps.getByRole('checkbox', { name: a })).toHaveAttribute('data-state', 'checked');
  }

  // الاستلام بتقدير 500، وEnter في آخر خانة بيحفظ
  const phone = `010${String(Date.now()).slice(-8)}`;
  await page.goto('/#/intake');
  await afterSplash(page);
  await page.locator('#intake-phone').fill(phone);
  await page.getByLabel('اسم العميل').fill('عميل الطباعة');
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة مكسورة');
  await page.getByLabel('التكلفة التقديرية').fill('500');
  await sign(page);
  // Enter في آخر خانة بيحفظ، و"طباعة وإرسال" بيظهر على طول في نفس الشاشة
  await page.getByLabel('التكلفة التقديرية').press('Enter');
  const panel = page.getByTestId('print-send');
  await expect(panel).toBeVisible();
  // اللي متعلّم تلقائي اتعمل من نفس الشاشة، والباقي لسه
  for (const a of ['sticker', 'paper', 'qr']) await expect(panel.getByTestId(`ps-${a}-done`)).toHaveAttribute('data-done', 'true', { timeout: 30_000 });
  for (const a of ['thermal', 'whatsapp']) await expect(panel.getByTestId(`ps-${a}-done`)).toHaveAttribute('data-done', 'false');
  await expect(page).toHaveURL(/#\/intake/);
  // الفورم ورا النافذة اتفضّى، والنافذة من غير تمرير جانبي، والرقم المحفوظ مقفول لحد ما حد يفتحه
  await expect(page.getByLabel('الموديل')).toHaveValue('');
  expect(await page.getByRole('dialog').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await expect(panel.getByTestId('saved-number')).toHaveCount(0);
  // الحراري بضغطة
  await panel.getByTestId('ps-thermal').click();
  await expect(panel.getByTestId('ps-thermal-done')).toHaveAttribute('data-done', 'true', { timeout: 30_000 });
  // واتساب: رسالة الاستلام برابط التتبع
  await panel.getByTestId('ps-whatsapp').click();
  await expect(panel.getByTestId('ps-whatsapp-done')).toContainText('اتبعت');
  const wa = (await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).find((u) => u.startsWith('https://wa.me/'))!;
  expect(decodeURIComponent(wa)).toMatch(/#\/t\/[0-9a-f]{24}/);
  // رقم محفوظ: بيفضل بعد إعادة التحميل، وبيتطبع على الاستيكر لو اتختار
  await panel.getByTestId('saved-number-open').click();
  await panel.getByTestId('saved-number').fill('A-777');
  await panel.getByTestId('saved-number-use').click();
  await panel.getByTestId('ps-sticker').click();
  await expect.poll(() => page.locator('[data-testid="print-frame"]').last().getAttribute('src').catch(() => ''), { timeout: 10_000 }).toContain('no=A-777');
  await page.keyboard.press('Escape');

  // صفحة الجهاز: نفس الأزرار والعلامات، ودفعة 200 ← الاستيكر: التكلفة 500 والمقدم 200 والباقي 300
  await page.goto('/#/devices');
  await page.getByText('عميل الطباعة').filter({ visible: true }).first().click();
  const id = page.url().split('/devices/')[1];
  const dp = page.getByTestId('print-send');
  await expect(dp.getByTestId('ps-thermal-done')).toHaveAttribute('data-done', 'true');
  await expect(dp.getByTestId('saved-number')).toHaveValue('A-777');
  // من غير تكلفة نهائية: المتوقعة والباقي المتوقع بنفس حساب الاستيكر (500، مش 0)
  await expect(page.getByTestId('device-estimate')).toHaveText('500');
  await expect(page.getByTestId('device-due')).toHaveText('500');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '200');
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية')).toBeVisible();
  // استيكر الاستلام (على الجهاز): من غير فلوس ولا QR
  await page.goto(`/#/print/sticker/${id}`);
  const st = page.getByTestId('sticker');
  await expect(st).toHaveAttribute('data-kind', 'intake');
  await expect(st.getByTestId('sticker-customer')).toHaveText('عميل الطباعة');
  await expect(st.getByTestId('sticker-phone')).toHaveText(phone);
  await expect(st.getByTestId('sticker-issue')).toContainText('شاشة مكسورة');
  await expect(st.getByTestId('sticker-money')).toHaveCount(0);
  await expect(st.locator('img, svg')).toHaveCount(0); // من غير لوجو ولا QR ولا باركود
  expect(await fitsInside(page, 'sticker')).toMatchObject({ inside: true, fitsHeight: true });
  // استيكر التسليم (للعميل): الإجمالي 500 والعربون 200 والباقي 300، ومن غير QR لأن مفيش رابط لصفحة المحل
  await page.goto(`/#/print/sticker-out/${id}`);
  const out = page.getByTestId('sticker');
  await expect(out).toHaveAttribute('data-kind', 'delivery');
  await expect(out.getByTestId('sticker-total')).toContainText('500');
  await expect(out.getByTestId('sticker-paid')).toContainText('200');
  await expect(out.getByTestId('sticker-due')).toContainText('300');
  await expect(out.getByTestId('sticker-qr')).toHaveCount(0);
  expect(await fitsInside(page, 'sticker')).toMatchObject({ inside: true, fitsHeight: true });
  // ملصق الـ QR للتتبع (منفصل عن الاستيكر)
  await page.goto(`/#/print/label/${id}`);
  await expect(page.getByTestId('qr-img')).toBeVisible();
  // رقم الطلب كله على سطر واحد جنب الـ QR (الشرطة كانت بتكسره: 2026- ثم 0001)
  const no = page.getByTestId('qr-label').locator('[dir=ltr]');
  await page.getByTestId('qr-label').screenshot({ path: `test-results/screens/${info.project.name}-qr-label.png` });
  expect(await no.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; })).toBe(1);
  expect(await no.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const lc = new pg.Client({ connectionString: DB });
  await lc.connect();
  const { order_no } = (await lc.query('select order_no from devices where id = $1', [id]).finally(() => lc.end())).rows[0];
  await expect(no).toHaveText(order_no);

  // التسليم ← فاتورة التسليم فيها المدفوع والفاضل والضمان
  await page.goto(`/#/devices/${id}`);
  await afterSplash(page);
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '300');
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  for (const s of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.getByRole('button', { name: s, exact: true })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await confirmDelivery(page);
  await expect(page.getByText('اتسلّم الجهاز. اطبع فاتورة التسليم؟')).toBeVisible();
  await page.getByRole('button', { name: 'فاتورة التسليم' }).click();
  const inv = page.getByTestId('print-invoice');
  await expect(inv.getByTestId('invoice-paid')).toContainText('500');
  await expect(inv.getByTestId('invoice-due')).toContainText('0');
  await expect(inv).toContainText('الضمان');
});

for (const lang of ['ar', 'en'] as const) {
  test(`جهاز من غير تكلفة ولا مدة (${lang}): الفاتورة "في انتظار التسعير"، واستيكر التسليم فاضي، والواتساب من غير جملة المدة، وكله بيرجع بعد التسعير`, async ({ page, browser }, info) => {
    test.setTimeout(240_000);
    const ar = lang === 'ar';
    const wait = ar ? 'في انتظار الفحص والتسعير' : 'Awaiting inspection and pricing';
    const eta = ar ? 'المدة المتوقعة' : 'Expected time';
    await prefs(page, info);
    const email = uniq('empty');
    await registerShop(page, email, 'محل تجريبي');
    const device = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل تجريبي');
    const id = device.split('/devices/')[1];

    // من غير محاكاة الموبايل، عشان الصور بعرضها الحقيقي
    const mobile = info.project.name.startsWith('mobile');
    const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: false, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await prefs(p, info, { lang });
    await p.addInitScript(() => {
      (window as unknown as { __opened: string[] }).__opened = [];
      window.open = ((u: string) => {
        (window as unknown as { __opened: string[] }).__opened.push(String(u));
        return {} as Window;
      }) as typeof window.open;
    });
    const shot = async (name: string) => {
      for (const width of mobile ? [360, 390] : [1280]) {
        await p.setViewportSize({ width, height: 900 });
        await p.screenshot({ path: `test-results/screens/${info.project.name}-empty-${lang}-${name}-${width}.png`, animations: 'disabled' });
      }
    };
    const inv = p.getByTestId('print-invoice');
    const out = p.getByTestId('sticker');
    /** رسالة الاستلام من زرار واتساب في صفحة الجهاز */
    const received = async (name: string) => {
      await p.goto(`/#/devices/${id}`);
      await afterSplash(p);
      await p.getByRole('button', { name: ar ? 'واتساب' : 'WhatsApp', exact: true }).first().click();
      const dlg = p.getByRole('dialog');
      await dlg.locator('select').selectOption('received');
      await expect(dlg.locator('textarea')).toHaveValue(/#\/t\//);
      await shot(name);
      return dlg.locator('textarea').inputValue();
    };
    /** نفس الرسالة من زرار "طباعة وإرسال" */
    const sent = async (reload = true) => {
      // النافذة مفتوحة وبتسأل قبل القفل (القالب اتغيّر)
      if (reload) {
        await p.reload();
        await afterSplash(p);
      }
      const n = await p.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length);
      await p.getByTestId('print-send').getByTestId('ps-whatsapp').click();
      await expect.poll(() => p.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length)).toBe(n + 1);
      return decodeURIComponent((await p.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).at(-1)!);
    };

    // 1) من غير تكلفة ولا مدة
    await p.goto(`/#/print/invoice/${id}`);
    await expect(inv.getByTestId('invoice-paid')).toBeVisible();
    await shot('invoice-none');
    await expect.soft(inv.getByTestId('invoice-total')).toHaveText(wait);
    await expect.soft(inv.getByTestId('invoice-due')).toHaveText(wait);

    await p.goto(`/#/print/sticker/${id}`);
    await expect(out).toHaveAttribute('data-kind', 'intake');
    await expect(out.getByTestId('sticker-money')).toHaveCount(0);
    await p.goto(`/#/print/sticker-out/${id}`);
    await expect(out).toHaveAttribute('data-kind', 'delivery');
    await shot('sticker-none');
    // العنوان موجود والقيمة فاضية (من غير شرطة ولا عملة)
    await expect.soft(out.getByTestId('sticker-money')).toContainText(ar ? 'الإجمالي:' : 'Total:');
    await expect.soft(out.getByTestId('sticker-total')).toHaveText(/^\s*$/);
    await expect.soft(out.getByTestId('sticker-due')).toHaveText(/^\s*$/);
    await expect.soft(out.getByTestId('sticker-paid')).toContainText('0');

    for (const text of [await received('wa-none'), await sent()]) {
      expect.soft(text).not.toContain(eta);
      expect.soft(text).not.toMatch(/[:.] ?\.| {2}/);
      expect.soft(text).toContain('#/t/');
    }

    // المدة اتحطت في نفس الصفحة: الزرار بياخدها من غير ما الصفحة تتحمّل
    const fresh = p.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/rest/v1/devices?') && r.url().includes('customer_id%2Cest_minutes'));
    await p.locator('select:has(option[value="4320"])').selectOption('120');
    await fresh;
    await expect.poll(() => sent(false), { timeout: 10_000 }).toMatch(new RegExp(`${eta}: [^.:]+\\. `));

    // 2) القالب الحر للفاتورة وللاستيكر: نفس القيم
    const db = new pg.Client({ connectionString: DB });
    await db.connect();
    try {
      const shop = Object.values((await db.query('select shop_id from profiles where email = $1', [email])).rows[0])[0];
      await db.query(`select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) from profiles where email = $1`, [email]);
      const field = (key: string, y: number) => ({ key, x: 2, y, w: 36, h: 10, font: 'sans', pt: 6, align: 'start', bold: false, cap: true });
      const tpl = (doc: string, w: number, h: number) =>
        db.query(`insert into print_templates(id, shop_id, doc, name, mode, blocks, layout, is_default) values ($1, $2, $3, 'حر', 'free', '[]', $4, true)`, [randomUUID(), shop, doc, JSON.stringify({ paper: { kind: 'custom', w, h }, fields: [field('price', 2), field('remaining', 12)] })]);
      await tpl('invoice', 210, 297);
      await tpl('sticker', 40, 30);
      for (const [doc, value] of [['invoice', wait], ['sticker', '']] as const) {
        await p.goto(`/#/print/${doc}/${id}`);
        for (const key of ['price', 'remaining']) {
          const f = p.locator(`[data-field=${key}]`);
          await expect(f).toBeVisible();
          // العنوان وبعده القيمة
          await expect.soft(f, `${doc} ${key}`).toHaveText(value ? new RegExp(`: ${wait}$`) : /:\s*$/);
        }
      }
      await db.query('update print_templates set deleted_at = now() where shop_id = $1', [shop]);
      // 3) بتكلفة نهائية (والمدة اتحطت فوق): كل الأرقام والجملة زي الأول
      await db.query(`insert into device_costs(id, shop_id, device_id, final_cost) values ($1, $2, $3, 70000) on conflict (device_id) do update set final_cost = 70000`, [randomUUID(), shop, id]);
    } finally {
      await db.end();
    }
    await p.goto(`/#/print/invoice/${id}`);
    await expect(inv.getByTestId('invoice-total')).toContainText('700');
    await expect(inv.getByTestId('invoice-due')).toContainText('700');
    await shot('invoice-cost');
    await p.goto(`/#/print/sticker-out/${id}`);
    await expect(out.getByTestId('sticker-total')).toContainText('700');
    await expect(out.getByTestId('sticker-due')).toContainText('700');
    await shot('sticker-cost');
    for (const text of [await received('wa-eta'), await sent()]) expect.soft(text).toMatch(new RegExp(`${eta}: [^.:]+\\. `));
    await ctx.close();
  });
}
