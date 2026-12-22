import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// 0093: رصيد العميل متقسّم: العربون على جهاز لسه عندنا "عربون" (مش رصيد له ولا دين بالسالب)، وبعد التسليم الزيادة "رصيد للعميل"
test('رصيد العميل: عربون قبل التسليم، ورصيد له بعد التسليم، ومفيش رقم بالسالب', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('custmoney');
  await registerShop(page, email, 'محل الأرصدة');
  const devUrl = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل العربون');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '700');
  // لو تأكيد الزيادة موجود (الخطوة 2، PR #99) نعلّمه
  const tick = page.getByRole('dialog').getByText('تسجيل الزيادة كرصيد للعميل');
  if (await tick.count()) await tick.click();
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const cust = (await db.query(`select c.id from customers c join profiles p on p.shop_id = c.shop_id where p.email = $1 limit 1`, [email]).finally(() => db.end())).rows[0].id;

  // قبل التسليم: الدين صفر، والـ700 عربون (مش "رصيد للعميل")
  await page.goto(`/#/finance/customer/${cust}`);
  await afterSplash(page);
  const bal = page.getByTestId('statement-balance');
  await expect(bal).not.toHaveAttribute('data-credit', 'true');
  await expect(bal).toHaveText(/^\s*0\s/);
  await expect(bal).not.toContainText('-');
  await expect(page.getByTestId('statement-deposits')).toContainText('700');
  await page.reload();
  await afterSplash(page);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-custmoney-deposit.png` });
  await page.goto('/#/finance/balances/customers');
  await afterSplash(page);
  await expect(page.getByTestId('balance-deposits')).toContainText('700');
  await expect(page.getByTestId('balance-credit')).toHaveCount(0);
  await expect(page.getByTestId('balances-deposits')).toContainText('700');
  await noHorizontalScroll(page);

  // التسليم: الزيادة 200 بقت رصيد للعميل، والعربون راح
  await page.goto(devUrl);
  await afterSplash(page);
  for (const st of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: st, exact: true }).click();
    await expect(page.getByRole('button', { name: st, exact: true })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await page.getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByRole('button', { name: 'تم التسليم', exact: true })).toHaveCount(0);

  await page.goto(`/#/finance/customer/${cust}`);
  await afterSplash(page);
  await expect(bal).toHaveAttribute('data-credit', 'true');
  await expect(bal).toContainText('200');
  await expect(bal).not.toContainText('-');
  await expect(page.getByTestId('statement-deposits')).toHaveCount(0);
  await page.reload();
  await afterSplash(page);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-custmoney-credit.png` });
  await page.goto('/#/finance/balances/customers');
  await afterSplash(page);
  await expect(page.getByTestId('balance-credit')).toHaveCount(1);
  await expect(page.getByTestId('balance-credit')).toContainText('200');
  await expect(page.getByTestId('balances-total')).toHaveText(/^\s*0\s/);
  await page.reload();
  await afterSplash(page);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-custmoney-balances.png` });
  await noHorizontalScroll(page);
});
