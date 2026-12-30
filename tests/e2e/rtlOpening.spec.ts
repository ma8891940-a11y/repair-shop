import { expect, test } from '@playwright/test';
import { prefs, registerShop, uniq } from './helpers';

// الجرد K8: كل الإعدادات كانت من الشمال لليمين، لأن Radix Tabs بيكتب dir="ltr" لوحده لو ما اتقالوش
test('الإعدادات وقوايم الجرس من اليمين لليسار', async ({ page }, info) => {
  await prefs(page, info);
  await registerShop(page, uniq('rtl'));
  await page.getByTestId('bell').click();
  await expect.soft(page.getByRole('menu')).toHaveCSS('direction', 'rtl');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-bell-rtl.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await page.goto('/#/settings');
  const tabs = page.getByRole('tab');
  await expect(tabs.nth(5)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-settings-rtl.png`, animations: 'disabled' });
  for (let i = 0; i < (await tabs.count()) && !test.info().errors.length; i++) {
    await tabs.nth(i).click();
    await expect.soft(page.getByRole('tabpanel')).toHaveCSS('direction', 'rtl');
  }
  // أول تبويب على اليمين
  const [a, b] = [await tabs.nth(0).boundingBox(), await tabs.nth(1).boundingBox()];
  expect(a!.x).toBeGreaterThan(b!.x);
});

// الجرد K10: على الموبايل الاسم والتليفون والمبلغ كانوا فوق بعض، وخانة الصنف بتبيّن أول كلمة بس
test('الأرصدة الافتتاحية: كل خانة لوحدها وواسعة كفاية للكتابة', async ({ page }, info) => {
  await prefs(page, info);
  await registerShop(page, uniq('openw'));
  await page.goto('/#/opening');
  await page.getByTestId('opening-step-stock').click();
  const item = page.getByTestId('opening-row').first().locator('[data-cell="0-0"]');
  await item.fill('شاشة سامسونج A35 أصلية');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-opening-stock.png`, animations: 'disabled' });
  expect.soft((await item.boundingBox())!.width).toBeGreaterThanOrEqual(170);
  // الجدول أعرض من الموبايل: بيتسحب جوه مكانه لآخر عمود، والصفحة نفسها مش أعرض من الشاشة
  const cost = page.getByTestId('opening-row').first().locator('[data-cell^="0-"]').last();
  await cost.scrollIntoViewIfNeeded();
  await expect(cost).toBeInViewport({ ratio: 0.9 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  for (const kind of ['customer', 'supplier']) {
    await page.getByTestId(`opening-step-${kind}s`).click();
    const row = page.getByTestId(`opening-${kind}-row`).first();
    const inputs = row.locator('input:not([type=checkbox])');
    await inputs.nth(0).fill('محمد عبد الرحمن السيد');
    await inputs.nth(1).fill('01012345678');
    await inputs.nth(2).fill('12500');
    await page.screenshot({ path: `test-results/screens/${info.project.name}-opening-${kind}s.png`, animations: 'disabled' });
    const boxes = [];
    for (const el of [row.locator('input[type=checkbox]'), inputs.nth(0), inputs.nth(1), inputs.nth(2), row.getByRole('combobox'), row.getByRole('button', { name: /حذف/ })]) boxes.push((await el.boundingBox())!);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [p, q] = [boxes[i], boxes[j]];
        expect.soft(p.x + p.width <= q.x + 1 || q.x + q.width <= p.x + 1 || p.y + p.height <= q.y + 1 || q.y + q.height <= p.y + 1, `خانة ${i} فوق ${j}`).toBe(true);
      }
    for (const [i, min] of [[1, 140], [2, 115], [3, 100], [4, 90]]) expect.soft(boxes[i].width, `عرض خانة ${i}`).toBeGreaterThanOrEqual(min);
  }
});
