import { expect, test } from '@playwright/test';
import { afterSplash, fillField, prefs, registerShop, uniq } from './helpers';

// نافذة الشراء بتتفتح والمورد الجديد لسه بيحمّل (نت بطيء): كانت بتقول «اختار الطرف» والمورد ظاهر في الخانة
test('شراء بعد إضافة أول مورد والنت بطيء: «سجّل» بيستنى المورد يوصل ويتختار', async ({ page }, info) => {
  test.setTimeout(90_000);
  await prefs(page, info);
  await registerShop(page, uniq('buy-sup'), 'محل الشراء');
  await page.goto('/#/inventory?tab=suppliers');
  await afterSplash(page);
  // أول تحميل يخلص قبل ما نبطّأ النت، وإلا الشاشة نفسها تفضل بتحمّل والنافذة ما تتفتحش
  await expect(page.getByRole('main').getByText('لسه مفيش موردين')).toBeVisible();
  await page.getByRole('button', { name: 'مورد جديد' }).click();
  let hold: () => void = () => undefined;
  const gate = new Promise<void>((r) => (hold = r));
  await page.route('**/rest/v1/suppliers?select*', async (route) => {
    await Promise.race([gate, new Promise((r) => setTimeout(r, 30_000))]);
    await route.continue().catch(() => undefined);
  });
  await fillField(page.getByRole('dialog').getByLabel('اسم المورد'), 'مورد الشاشات');
  await page.getByRole('dialog').getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('اتضاف المورد')).toBeVisible();
  await page.getByRole('tab', { name: 'الأصناف' }).click();
  await page.getByRole('button', { name: 'شراء', exact: true }).click();
  const dlg = page.getByRole('dialog');
  const save = dlg.getByTestId('lines-save');
  await expect(dlg.getByLabel('المورد')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(save).toBeDisabled();
  await dlg.screenshot({ path: `test-results/screens/${info.project.name}-purchase-wait.png`, animations: 'disabled' });
  hold();
  await expect(dlg.getByLabel('المورد').locator('option:checked')).toHaveText('مورد الشاشات');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dlg.getByText('اختار الطرف')).toHaveCount(0);
});
