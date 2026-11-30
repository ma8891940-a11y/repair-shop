import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// 50.10د: 3 أشكال جاهزة للستيكر: "رقم كبير" ← "مع QR" ← تراجع مرتين ← حفظ "مع QR" والطباعة فيها كود التتبع
test('الأشكال الجاهزة: رقم كبير، ومع QR، والتراجع، والطباعة بالكود', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('presets'), 'محل الأشكال');
  await page.goto('/#/settings?tab=printers&doc=sticker');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');
  const pv = d.getByTestId('tpl-preview').getByTestId('sticker-preview');
  await expect(d.getByTestId('tpl-field')).toHaveCount(8);
  await expect(d.getByTestId('tpl-undo')).toHaveCount(0);
  const ptOf = async () => parseFloat(await pv.locator('[data-field=orderNo]').evaluate((e) => (e as HTMLElement).style.fontSize));
  const before = await ptOf();

  await d.getByTestId('tpl-preset-big').click();
  await expect(d.getByTestId('tpl-field')).toHaveCount(3);
  expect(await ptOf()).toBeGreaterThan(before * 1.5);

  await d.getByTestId('tpl-preset-qr').click();
  await expect(d.getByTestId('tpl-field')).toHaveCount(5);
  await expect(pv.locator('[data-field=qr]')).toBeVisible();
  // البيانات جنب الكود داخلة في مكانها (التليفون مش متقص)
  for (const k of ['orderNo', 'phone'])
    expect(await pv.locator(`[data-field=${k}]`).evaluate((e) => e.scrollWidth <= e.clientWidth + 1), k).toBe(true);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-presets.png`, fullPage: false });

  // تراجع: QR ← رقم كبير ← الافتراضي
  await d.getByTestId('tpl-undo').click();
  await expect(d.getByTestId('tpl-field')).toHaveCount(3);
  await d.getByTestId('tpl-undo').click();
  await expect(d.getByTestId('tpl-field')).toHaveCount(8);
  await expect(d.getByTestId('tpl-undo')).toHaveCount(0);

  // حفظ "مع QR" والطباعة (الجهاز التجريبي): كود حقيقي في مكانه
  await d.getByTestId('tpl-preset-qr').click();
  await d.getByTestId('tpl-save').click();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await page.goto('/#/print/sticker/sample?preview=1');
  await expect(page.getByTestId('sticker').locator('[data-field=qr] img')).toBeVisible();
  await expect(page.getByTestId('sticker').locator('[data-field=customer]')).toHaveText('أحمد محمود');
});
