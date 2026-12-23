import { expect, test } from '@playwright/test';
import { fillAmount, prefs, quickIntake, registerShop, uniq } from './helpers';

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
