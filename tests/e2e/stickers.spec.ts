import { expect, test, type Page } from '@playwright/test';
import { afterSplash, fillAmount, prefs, quickIntake, registerShop, uniq } from './helpers';

// استيكرين التذكرة بالتصميم المعتمد: الاستلام (على الجهاز، من غير QR ولا فلوس) والتسليم (للعميل، بالفلوس والـ QR لصفحة المحل)
// أبيض وأسود بس، والخطوط مش أقل من بكسل (الطابعة الحرارية 1-bit)

/** كل حاجة في الاستيكر أسود على أبيض: لون الكلام والحواف أسود، والخلفية أبيض أو شفافة، ومفيش شفافية، والخطوط ≥ 1px */
async function oneBit(page: Page) {
  return page.getByTestId('sticker').evaluate((root) => {
    const bad: string[] = [];
    for (const e of [root, ...root.querySelectorAll('*')] as HTMLElement[]) {
      const c = getComputedStyle(e);
      const id = e.dataset.testid ?? e.tagName;
      if (e.tagName !== 'IMG' && c.color !== 'rgb(0, 0, 0)') bad.push(`${id} color ${c.color}`);
      if (!['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'].includes(c.backgroundColor)) bad.push(`${id} bg ${c.backgroundColor}`);
      if (Number(c.opacity) < 1) bad.push(`${id} opacity ${c.opacity}`);
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        const w = parseFloat(c[`border${side}Width`]);
        if (c[`border${side}Style`] !== 'none' && w > 0) {
          if (w < 1) bad.push(`${id} border${side} ${w}px`);
          if (c[`border${side}Color`] !== 'rgb(0, 0, 0)') bad.push(`${id} border${side} ${c[`border${side}Color`]}`);
        }
      }
    }
    return bad;
  });
}

test('الاستيكرين: الاستلام من غير QR ولا فلوس، والتسليم بالفلوس والـ QR لصفحة المحل، وأبيض وأسود بس', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await registerShop(page, uniq('stk2'), 'محل الاستيكرين');

  // 1) رابط صفحة المحل: https وفيسبوك/واتساب بس
  await page.goto('/#/settings?tab=shop');
  await afterSplash(page);
  const sp = page.getByTestId('shop-page');
  const input = sp.getByTestId('shop-page-input');
  await input.fill('http://facebook.com/myshop');
  await expect(sp).toContainText('الرابط لازم يبدأ بـ https://');
  await expect(sp.getByTestId('shop-page-save')).toBeDisabled();
  await input.fill('https://evil.example/facebook.com');
  await expect(sp).toContainText('مسموح رابط فيسبوك أو واتساب بس.');
  await input.fill('https://wa.me/201012345678');
  const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/set_shop_extras') && r.ok());
  await sp.getByTestId('shop-page-save').click();
  await saved;

  // 2) جهاز: تكلفة نهائية 1,500 ودفعة 200
  const device = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'أحمد محمد');
  const id = device.split('/devices/')[1];
  await page.getByLabel('التكلفة النهائية').fill('1500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '200');
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية')).toBeVisible();
  await expect(page.getByTestId('print-sticker-out-link')).toBeVisible();

  // 3) استيكر الاستلام: من غير QR ولا فلوس، واسم المحل مكان الـ QR، و"العطل" مكتوبة صح
  await page.goto(`/#/print/sticker/${id}`);
  const st = page.getByTestId('sticker');
  await expect(st).toHaveAttribute('data-kind', 'intake');
  await expect(st.getByTestId('sticker-order')).toBeVisible();
  await expect(st.getByTestId('sticker-date')).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
  await expect(st.getByTestId('sticker-shop-name')).toHaveText('محل الاستيكرين');
  await expect(st.getByTestId('sticker-customer')).toHaveText('أحمد محمد');
  await expect(st.getByTestId('sticker-issue')).toHaveText('شاشة مكسورة');
  await expect(st.getByTestId('sticker-row-issue')).toContainText('العطل:');
  await expect(st.getByTestId('sticker-qr')).toHaveCount(0);
  await expect(st.getByTestId('sticker-money')).toHaveCount(0);
  expect(await oneBit(page)).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-sticker-intake.png`, clip: (await st.boundingBox())! });

  // 4) استيكر التسليم: الإجمالي والعربون والباقي (سطر عربون واحد)، والـ QR لصفحة المحل
  await page.goto(`/#/print/sticker-out/${id}`);
  const out = page.getByTestId('sticker');
  await expect(out).toHaveAttribute('data-kind', 'delivery');
  await expect(out.getByTestId('sticker-total')).toContainText('1,500');
  await expect(out.getByTestId('sticker-paid')).toContainText('200');
  await expect(out.getByTestId('sticker-due')).toContainText('1,300');
  await expect(out.getByTestId('sticker-money')).toContainText('العربون:');
  await expect(out.getByTestId('sticker-money')).not.toContainText('المدفوع');
  await expect(out.getByTestId('sticker-qr')).toBeVisible();
  await expect(page.getByTestId('print-go')).toBeEnabled();
  expect(await oneBit(page)).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-sticker-delivery.png`, clip: (await out.boundingBox())! });

  // 5) من غير رابط: الـ QR بيختفي
  await page.goto('/#/settings?tab=shop');
  await afterSplash(page);
  await page.getByTestId('shop-page-input').fill('');
  const cleared = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/set_shop_extras') && r.ok());
  await page.getByTestId('shop-page-save').click();
  await cleared;
  await page.goto(`/#/print/sticker-out/${id}`);
  await expect(page.getByTestId('sticker').getByTestId('sticker-total')).toContainText('1,500');
  await expect(page.getByTestId('sticker-qr')).toHaveCount(0);
});
