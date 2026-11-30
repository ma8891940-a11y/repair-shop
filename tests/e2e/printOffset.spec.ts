import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// 50.7ج: إزاحة الطابعة بالمللي من صف الطابعة ← رقم غلط مرفوض برسالة ← الطباعة التجريبية بمقاس الطابعة وإزاحتها وخطوط الإرشاد
test('إزاحة الطابعة: غلط مرفوض، والصح بيتحفظ، والطباعة التجريبية بالمقاس والإزاحة', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('offset'), 'محل الإزاحة');
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  const s = page.getByTestId('printers-settings');
  await s.getByTestId('printer-preset').selectOption({ label: 'Xprinter XP-365B · ملصقات' });
  await s.getByTestId('printer-add').click();
  const row = s.getByTestId('printer-row');
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId('printer-offset-x')).toHaveValue('0');

  // غلط: بره الحدود، وبكسرين
  await row.getByTestId('printer-offset-x').fill('12');
  await row.getByTestId('printer-offset-x').blur();
  await expect(page.getByText('الإزاحة رقم من -10 لـ 10 مللي').first()).toBeVisible();
  await expect(row.getByTestId('printer-offset-x')).toHaveValue('0');
  await row.getByTestId('printer-offset-y').fill('1.25');
  await row.getByTestId('printer-offset-y').blur();
  await expect(row.getByTestId('printer-offset-y')).toHaveValue('0');

  // صح (والأرقام العربي كمان)
  // كيبورد عربي: أرقام عربي والعلامة العشرية العربي
  await row.getByTestId('printer-offset-x').fill('١٫٥');
  await row.getByTestId('printer-offset-x').blur();
  await row.getByTestId('printer-offset-y').fill('-٢');
  await row.getByTestId('printer-offset-y').blur();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-printer-offset.png`, fullPage: true });
  await page.reload();
  await afterSplash(page);
  await expect(s.getByTestId('printer-row').getByTestId('printer-offset-x')).toHaveValue('1.5');
  await expect(s.getByTestId('printer-row').getByTestId('printer-offset-y')).toHaveValue('-2');

  // الطباعة التجريبية: مقاس الطابعة (40×30) وإزاحتها، وخطوط الإرشاد
  const href = await s.getByTestId('printer-test').getAttribute('href');
  expect(href).toMatch(/^#\/print\/test\/sticker\?printer=/);
  await page.goto(`/${href}`);
  await expect(page.getByTestId('test-print')).toHaveAttribute('data-size', '40x30');
  await expect(page.getByTestId('print-guides')).toBeVisible();
  expect(await page.getByTestId('print-guides').evaluate((e) => (e.closest('article')!.parentElement as HTMLElement).style.transform)).toBe('translate(1.5mm, -2mm)');
});
