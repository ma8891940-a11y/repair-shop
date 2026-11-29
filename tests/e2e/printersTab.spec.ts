import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// الإعدادات ← الطابعات: من غير طابعات (فاضي) ← ضغطتين على "أضف الطابعة" = طابعة واحدة باسم الموديل ← من غير QZ Tray
test('الطابعات: فاضي ← ضغطتين على "أضف" = طابعة واحدة باسمها ← رسالة الطباعة من غير QZ', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const mobile = info.project.name.startsWith('mobile');
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('printers'), 'محل الطابعات');
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  const s = page.getByTestId('printers-settings');
  await expect(s.getByTestId('printer-row')).toHaveCount(0);
  await expect(s).toContainText('مفيش طابعات متسجلة');

  await s.getByTestId('printer-preset').selectOption({ label: 'Xprinter XP-80 / XP-N160 · حرارية 80مم' });
  await s.getByTestId('printer-add').dblclick();
  await expect(s.getByTestId('printer-row')).toHaveCount(1);
  await page.waitForTimeout(1500);
  await expect(s.getByTestId('printer-row')).toHaveCount(1);
  await expect(s.getByTestId('printer-row').getByLabel('اسم الطابعة')).toHaveValue('Xprinter XP-80 / XP-N160');
  // الاسم الإنجليزي في خانة ضيقة على صفحة عربي: أوله باين (مش متزحلق بره الخانة ويبان فاضي)
  expect(await s.getByTestId('printer-row').getByLabel('اسم الطابعة').evaluate((e) => getComputedStyle(e).direction)).toBe('ltr');

  // ضغطة تانية بعد ما الأولى خلصت = طابعة تانية (مقصودة)، والاتنين بأسماءهم
  await s.getByTestId('printer-add').click();
  await expect(s.getByTestId('printer-row')).toHaveCount(2);
  for (const v of await s.getByTestId('printer-row').getByLabel('اسم الطابعة').all()) await expect(v).toHaveValue('Xprinter XP-80 / XP-N160');

  await expect(s).not.toContainText('QZ');
  await expect(s).toContainText('مش مدعومة');
  await s.screenshot({ path: `test-results/screens/${info.project.name}-printers.png` });
});
