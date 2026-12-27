import { expect, test } from '@playwright/test';
import pg from 'pg';
import { fillAmount, prefs, quickIntake, registerShop, uniq, sign } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// الإيصال الحراري بالمقاس الحقيقي (80مم في وضع الطباعة): التليفون مش لازق في العنوان، والميعاد سطر عنوان وتحته القيمة،
// ومفيش حاجة أقرب من 3مم (هامش الطابعة) لحافة الورقة
test('الإيصال الحراري 80مم: مسافة قبل التليفون، والميعاد متنظم، وهامش 3مم من الناحيتين', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('rcpt80');
  await registerShop(page, email, 'محل الحراري');
  const url = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الحراري');
  const id = url.split('/').pop()!;
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const shop = (await db.query(`select shop_id from profiles where email = $1`, [email])).rows[0].shop_id;
    await db.query(`update shops set address = 'شارع 9، المعادي', phone = '01000000001' where id = $1`, [shop]);
    await db.query(`update devices set pickup_on = '2030-01-15' where id = $1`, [id]);
  } finally {
    await db.end();
  }
  await page.setViewportSize({ width: 302, height: 1200 }); // 80مم = 302 بكسل
  await page.goto(`/#/print/receipt/${id}`);
  await page.reload(); // بيانات المحل اتغيّرت في القاعدة بعد الدخول
  const r = page.getByTestId('print-receipt');
  await expect(r.getByTestId('receipt-pickup')).toContainText('15/01/2030');
  // (أ) مسافة حقيقية بين العنوان والتليفون
  expect(await page.getByTestId('shop-address-line').evaluate((e) => e.textContent)).toContain('شارع 9، المعادي 01000000001');
  await page.emulateMedia({ media: 'print' });
  const m = await r.evaluate((art) => {
    const mm = 96 / 25.4;
    const box = art.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(art).paddingLeft);
    const padR = parseFloat(getComputedStyle(art).paddingRight);
    let out = 0;
    for (const el of art.querySelectorAll('*')) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.left < box.left + 3 * mm - 0.5 || b.right > box.right - 3 * mm + 0.5) out++;
    }
    const row = art.querySelector('[data-block="pickup"]')!;
    const [label, value] = [row.children[0] as HTMLElement, row.children[1] as HTMLElement];
    const lh = parseFloat(getComputedStyle(label).lineHeight);
    return { width: box.width / mm, pad: pad / mm, padR: padR / mm, out, labelLines: Math.round(label.getBoundingClientRect().height / lh), stacked: value.getBoundingClientRect().top >= label.getBoundingClientRect().bottom - 1 };
  });
  // (ج) الإيصال بعرض الورقة 80مم، والهامش 3مم جوه من الناحيتين، ومفيش عنصر داخل في الهامش
  expect(Math.round(m.width)).toBe(80);
  expect(m.pad).toBeCloseTo(3, 1);
  expect(m.padR).toBeCloseTo(3, 1);
  expect(m.out).toBe(0);
  // (ب) "ميعاد الاستلام المتوقع" سطر واحد، والتاريخ تحته
  expect(m.labelLines).toBe(1);
  expect(m.stacked).toBe(true);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-receipt-80mm.png`, fullPage: true });
});

// الخطوة 3: إيصال الاستلام (80مم وA4) فيه المدفوع والباقي وميعاد الاستلام، وبنفس أرقام كارت الجهاز
test('إيصال الاستلام: من غير تسعير نصوص مش صفر، وبعد التسعير والدفع نفس أرقام الكارت', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('receipt'), 'محل الإيصال');
  const url = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الإيصال');
  const id = url.split('/').pop()!;

  // الكارت كمان من غير صفر
  await expect(page.getByTestId('device-due')).toHaveText('في انتظار الفحص والتسعير');
  // لسه من غير تسعير: "في انتظار الفحص والتسعير" بدل الصفر، والميعاد "يُحدد بعد الفحص"
  await page.goto(`/#/print/receipt/${id}`);
  const r = page.getByTestId('print-receipt');
  await expect(r).toBeVisible();
  await expect(r.getByTestId('receipt-estimate')).toHaveText('في انتظار الفحص والتسعير');
  await expect(r.getByTestId('receipt-paid')).toHaveText(/^0\s/);
  await expect(r.getByTestId('receipt-due')).toHaveText('في انتظار الفحص والتسعير');
  await expect(r.getByTestId('receipt-pickup')).toHaveText('يُحدد بعد الفحص');

  // تسعير 500 ودفعة 200
  await page.goto(url);
  await page.getByLabel('التكلفة التقديرية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  // من غير تكلفة نهائية الزرار اسمه "عربون"
  await page.getByRole('button', { name: 'عربون', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await fillAmount(dlg, '200');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);
  // الكارت: المتوقعة ثم المدفوع ثم الباقي
  await expect(page.getByTestId('device-estimate')).toHaveText('500');
  await expect(page.getByTestId('device-due')).toHaveText('300');

  for (const kind of ['receipt', 'receipt-a4'] as const) {
    await page.goto(`/#/print/${kind}/${id}`);
    const doc = page.getByTestId(`print-${kind}`);
    await expect(doc).toBeVisible();
    await expect(doc.getByTestId('receipt-estimate')).toContainText('500');
    await expect(doc.getByTestId('receipt-paid')).toContainText('200');
    await expect(doc.getByTestId('receipt-due')).toContainText('300');
    // الترتيب: التكلفة ثم المدفوع ثم الباقي ثم الميعاد، والأرقام بأرقام ثابتة العرض
    const order = await doc.locator('[data-testid^=receipt-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(order).toEqual(['receipt-estimate', 'receipt-paid', 'receipt-due', 'receipt-pickup']);
    for (const k of ['receipt-estimate', 'receipt-paid', 'receipt-due']) expect(await doc.getByTestId(k).evaluate((e) => getComputedStyle(e).fontVariantNumeric)).toContain('tabular-nums');
    // مفيش تكلفة داخلية ولا قطع ولا مورد على ورقة العميل
    await expect(doc).not.toContainText('تكلفة القطع');
    await expect(doc).not.toContainText('المورد');
    // الطباعة الحقيقية (PDF بمقاس @page): A4 صفحة واحدة؛ والحراري بعرض 80مم وطول كبير = مفيش حاجة بتطلع برا العرض ولا بتتقسم
    const pdf = (await page.pdf(kind === 'receipt-a4' ? { preferCSSPageSize: true } : { width: '80mm', height: '600mm' })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page[^s]/g)?.length).toBe(1);
    if (kind === 'receipt') expect(await doc.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${kind}.png`, fullPage: true });
  }
});

// 0094: ميعاد الاستلام بيتكتب في الاستلام، ويتغيّر من صفحة الجهاز، ويتطبع على الإيصال dd/mm/yyyy
test('ميعاد الاستلام: من الاستلام للإيصال، والتعديل من صفحة الجهاز', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('pickup'), 'محل الميعاد');
  await page.goto('/#/intake');
  await page.locator('#intake-phone').fill(`010${String(Date.now()).slice(-8)}`);
  await page.getByLabel('اسم العميل').fill('عميل الميعاد');
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة مكسورة');
  // الخانة dd/mm/yyyy زي الإيصال: الشُرط لوحدها، والأرقام العربية بتتحول
  const pk = page.getByTestId('intake-pickup');
  await expect(pk).toHaveAttribute('placeholder', 'dd/mm/yyyy');
  await pk.pressSequentially('٣١٠٢٢٠٣٠');
  await expect(pk).toHaveValue('31/02/2030');
  // 31 فبراير مش تاريخ: الحفظ بيترفض برسالة الخانة
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('التاريخ مش سليم').first()).toBeVisible();
  await pk.fill('');
  await pk.pressSequentially('15012030');
  await expect(pk).toHaveValue('15/01/2030');
  // النتيجة: بتفتح على شهر التاريخ المكتوب (يناير 2030 و15 متعلّم)، والشهر الجاي، واختيار يوم بيملا الخانة dd/mm/yyyy
  await page.getByTestId('intake-pickup-cal').click();
  const cal = page.getByTestId('date-picker');
  await expect(cal).toBeVisible();
  await expect(page.getByTestId('date-picker-day-2030-01-15')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-date-picker.png` });
  await page.getByTestId('date-picker-next').click();
  await page.getByTestId('date-picker-day-2030-02-03').click();
  await expect(cal).toHaveCount(0);
  await expect(pk).toHaveValue('03/02/2030');
  // غلط 31/02 القديم اختفى
  await expect(page.getByText('التاريخ مش سليم')).toHaveCount(0);
  await pk.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -160));
  await page.screenshot({ path: `test-results/screens/${info.project.name}-intake-pickup.png` });
  await sign(page);
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await page.getByRole('button', { name: 'فتح الجهاز' }).click();
  await expect(page.getByTestId('device-pickup')).toHaveValue('03/02/2030');
  const url = page.url().replace(/^.*#/, '/#');
  const id = url.split('/').pop()!;

  await page.goto(`/#/print/receipt/${id}`);
  await expect(page.getByTestId('receipt-pickup')).toContainText('03/02/2030');

  // التعديل من صفحة الجهاز بالنتيجة: بيتحفظ أول ما تختار (من غير ما تسيب الخانة)، وبعدين المسح يرجّع "يُحدد بعد الفحص"
  await page.goto(url);
  // بنستنى طلب الحفظ نفسه (مش رسالة ممكن تكون قديمة)
  const saved = () => page.waitForResponse((r) => r.url().includes('/rest/v1/devices') && r.request().method() === 'PATCH');
  let s = saved();
  await page.getByTestId('device-pickup-cal').click();
  await page.getByTestId('date-picker-day-2030-02-01').click();
  expect((await s).ok()).toBe(true);
  await expect(page.getByTestId('device-pickup')).toHaveValue('01/02/2030');
  await page.goto(`/#/print/receipt-a4/${id}`);
  await expect(page.getByTestId('receipt-pickup')).toContainText('01/02/2030');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-pickup-a4.png`, fullPage: true });
  await page.goto(url);
  await expect(page.getByTestId('device-pickup')).toHaveValue('01/02/2030');
  s = saved();
  await page.getByTestId('device-pickup').fill('');
  await page.getByTestId('device-pickup').blur();
  expect((await s).ok()).toBe(true);
  await page.goto(`/#/print/receipt/${id}`);
  await expect(page.getByTestId('receipt-pickup')).toHaveText('يُحدد بعد الفحص');
});
