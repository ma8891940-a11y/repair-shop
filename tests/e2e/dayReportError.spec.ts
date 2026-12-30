import { expect, test, type Page } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const cairoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const fail = { status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'forced failure' }) };
const CASH = '**/rpc/day_cash_report';

// واحد بس من التلات طلبات بيفشل: الورقة ما تفضلش تحمّل للأبد، وما تتطبعش ناقصة
test('تقرير اليوم: فشل التحميل بيظهر برسالة وزرار إعادة، ومفيش طباعة لحد ما يكمل', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  const count = () => {
    window.print = () => {
      const w = window as unknown as { printed?: number };
      w.printed = (w.printed ?? 0) + 1;
    };
  };
  await page.addInitScript(count);
  await registerShop(page, uniq('dayerr'), 'محل تجريبي');
  const printed = (p: Page) => p.evaluate(() => (window as unknown as { printed?: number }).printed ?? 0);
  const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/screens/${info.project.name}-dayerr-${name}.png`, animations: 'disabled' });
  const open = async (p: Page, daysAgo = 0) => {
    await p.goto(`/#/print/day/${cairoDay(daysAgo)}`);
    await p.reload();
    await afterSplash(p);
  };

  await page.route(CASH, (r) => r.fulfill(fail));
  await open(page);
  await page.waitForTimeout(3000);
  await shot(page, 'ar');
  const button = page.getByRole('button', { name: 'طباعة', exact: true });
  expect.soft(await button.isDisabled(), 'زرار الطباعة مقفول').toBe(true);
  expect.soft(await printed(page)).toBe(0);
  await expect(page.getByText('تقرير اليوم ما اتحمّلش')).toBeVisible({ timeout: 3000 });

  // الإعادة وهي لسه فاشلة: نفس الرسالة. وبعد ما تنجح: التقرير بيظهر وبيتطبع مرة واحدة
  // الرسالة بتفضل ظاهرة والإعادة شغالة، فنستنى رد الإعادة نفسها قبل ما الشبكة ترجع (من غيره الإعادة دي ممكن تنجح والزرار يختفي)
  const refused = page.waitForResponse((r) => r.url().includes('/rpc/day_cash_report') && r.status() === 500);
  await page.getByRole('button', { name: 'حاول تاني' }).click();
  await refused;
  await expect(page.getByText('تقرير اليوم ما اتحمّلش')).toBeVisible();
  await page.unroute(CASH);
  await page.getByRole('button', { name: 'حاول تاني' }).click();
  await expect(page.getByTestId('day-collections')).toBeVisible();
  await expect(button).toBeEnabled();
  await expect.poll(() => printed(page)).toBe(1);
  await shot(page, 'after-retry');

  // تقرير يوم اتحمّل، واليوم اللي بعده فشل: أرقام اليوم الأول ما تظهرش تحت تاريخ التاني
  await page.route(CASH, (r) => r.fulfill(fail));
  await page.evaluate((d) => (location.hash = `#/print/day/${d}`), cairoDay(1));
  await expect(page.getByText('تقرير اليوم ما اتحمّلش')).toBeVisible();
  await expect(page.getByTestId('day-collections')).toHaveCount(0);
  await expect(button).toBeDisabled();
  expect(await printed(page)).toBe(1);

  // الإنجليزي
  await page.evaluate(() => localStorage.setItem('lang', 'en'));
  await open(page);
  await expect(page.getByText("The daily report didn't load")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await shot(page, 'en');
  await page.unroute(CASH);

  // جهاز جديد وقايمة الفروع نفسها فشلت: البرنامج كله بيستناها (1.8)، برسالة وزرار إعادة، ومن غير طباعة
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL });
  const p2 = await ctx.newPage();
  await prefs(p2, info);
  await p2.addInitScript(count);
  await p2.route('**/rest/v1/branches*', (r) => r.fulfill(fail));
  await p2.goto(`/#/print/day/${cairoDay(0)}`);
  await expect(p2.getByTestId('branches-wait').getByText('الفروع ما اتحمّلتش')).toBeVisible({ timeout: 20_000 });
  expect(await printed(p2)).toBe(0);
  await p2.unroute('**/rest/v1/branches*');
  await p2.getByRole('button', { name: 'حاول تاني' }).click();
  await expect(p2.getByTestId('day-collections')).toBeVisible();
  await expect.poll(() => printed(p2)).toBe(1);
  await ctx.close();
});
