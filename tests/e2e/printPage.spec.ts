import { expect, test, type Page } from '@playwright/test';
import { prefs, registerShop, uniq } from './helpers';

// WORKBOARD (الستيكر 1): صفحة الطباعة ما بتطبعش لوحدها، والزرار بيطبع مرة، و"رجوع" شغال حتى في تاب جديد،
// والمعاينة مكتوب إنها بالمقاس الحقيقي، ومفيش "None" إنجليزي في التلميح
const countPrints = (p: Page) =>
  p.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed++;
    };
  });
const printed = (p: Page) => p.evaluate(() => (window as unknown as { printed: number }).printed);

test('صفحة طباعة الستيكر: الطباعة بالزرار بس، ورجوع من تاب جديد، والمقاس الحقيقي', async ({ page }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  await registerShop(page, uniq('printpage'), 'محل الطباعة');

  // تاب جديد (زي "طباعة تجريبية" من المصمم): مفيش صفحة قبلها في التطبيق
  const tab = await page.context().newPage();
  await countPrints(tab);
  await tab.goto('/#/print/sticker/sample');
  await expect(tab.getByTestId('sticker')).toBeVisible();
  const go = tab.getByTestId('print-go');
  await expect(go).toBeEnabled();
  // ما بتطبعش لوحدها
  await tab.waitForTimeout(1500);
  expect(await printed(tab)).toBe(0);
  await expect(tab.getByTestId('print-real-size')).toHaveText('المعاينة بالمقاس الحقيقي: 40 × 30 مم');
  await expect(tab.locator('body')).not.toContainText('None');

  // الزرار = طباعة واحدة
  await go.click();
  await expect.poll(() => printed(tab)).toBe(1);

  // رجوع من تاب جديد: للإعدادات ← الطابعات (مش ولا حاجة)
  await tab.getByTestId('print-back').click();
  await expect(tab).toHaveURL(/#\/settings\?tab=printers/);
  await expect(tab.getByTestId('print-designer')).toBeVisible();

  // نفس التاب (فيه صفحة قبلها): رجوع = الصفحة اللي قبلها
  await page.goto('/#/settings?tab=printers');
  await expect(page.getByTestId('print-designer')).toBeVisible();
  await page.goto('/#/print/test/sticker');
  await page.getByTestId('print-back').click();
  await expect(page).toHaveURL(/#\/settings\?tab=printers/);
  await tab.close();
});
