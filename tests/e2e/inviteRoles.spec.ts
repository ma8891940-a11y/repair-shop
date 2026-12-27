import { expect, test } from '@playwright/test';
import { activateInvite, afterSplash, prefs, quickIntake, registerShop, uniq } from './helpers';

// الدعوة بالدور الصح من الأول: كاشير المبيعات بيدخل كاشير على طول، من غير ما صاحب المحل يغيّر دوره بعد التفعيل
test('دعوة موظف: الأدوار الستة بالترتيب ← كاشير مبيعات من الدعوة نفسها ← قايمته من غير أجهزة ← والفني زي ما هو', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  await prefs(page, info);
  await registerShop(page, uniq('invroles'), 'محل الدعوات');
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الدعوات');

  await page.goto('/#/users');
  const role = page.getByLabel('الدور');
  await expect(role).toHaveValue('reception');
  expect((await role.locator('option').allTextContents()).map((x) => x.trim())).toEqual(['مدير فرع', 'استقبال', 'فني', 'كاشير مبيعات', 'محاسب', 'مدير التسويق']);

  const invite = async (name: string, em: string, value: string, label: string) => {
    await page.getByLabel('الاسم').fill(name);
    await page.getByLabel('الإيميل').fill(em);
    await role.selectOption(value);
    await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
    await expect(page.getByText('اتعملت الدعوة')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: em }).getByTestId('invite-role')).toHaveText(label);
  };
  const em = uniq('invcashier');
  await invite('منى', em, 'cashier', 'كاشير مبيعات');
  await invite('سامي', uniq('invtech'), 'technician', 'فني');
  await invite('هدى', uniq('invmkt'), 'marketing', 'مدير التسويق');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-invite-roles.png`, animations: 'disabled', fullPage: true });

  // الكاشير: من غير أجهزة ولا استلام، من أول دخول
  const { ctx, page: c } = await activateInvite(browser, info, em);
  await expect(c.getByTestId('dashboard-sales-only')).toBeVisible();
  await expect(c.getByRole('link', { name: 'الأجهزة' })).toHaveCount(0);
  await expect(c.getByRole('link', { name: 'استلام جهاز' })).toHaveCount(0);
  await expect(c.locator('nav[aria-label]').getByText('الأجهزة', { exact: true })).toHaveCount(0);
  // ولا حتى بالرابط
  await c.goto('/#/devices');
  await afterSplash(c);
  await expect(c.getByText('عميل الدعوات')).toHaveCount(0);
  await ctx.close();
});
