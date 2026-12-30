import { expect, test } from '@playwright/test';
import pg from 'pg';
import { fillAmount, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const RECORD = '**/rest/v1/rpc/record_payment';

// النت رجع والمتصفح قال «متصل» في نص محاولة إرسال، والمحاولة دي وقعت: مفيش حدث «متصل» تاني هييجي بعدها.
// المحاولة اللي بعدها بتنجح لوحدها، فالمؤشر لازم يرجع «متصل»، ومايفضلش «بدون نت» والدفعة اتسجلت
test('محاولة مزامنة وقعت بعد ما النت رجع: المؤشر بيرجع متصل لوحده، والدفعة مرة واحدة', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const email = uniq('backon');
  await registerShop(page, email, 'محل رجوع النت');
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل رجوع النت');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('500');
  const badge = page.getByTestId('connection');
  const dlg = page.getByRole('dialog');

  let calls = 0;
  await page.route(RECORD, async (r) => {
    calls++;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await r.abort();
  });
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await expect(dlg.locator('form[data-ready="true"]')).toBeVisible();
  await fillAmount(dlg, '100');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(badge).toHaveAttribute('data-state', 'offline');
  await expect(badge).toContainText('1');
  expect(calls).toBeGreaterThan(1); // الدفعة نفسها، وبعدها محاولة المزامنة

  await page.unroute(RECORD);
  // المحاولة التلقائية كل 20 ثانية
  await expect(badge).toHaveAttribute('data-state', 'online', { timeout: 30_000 });
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { rows } = await db.query(`select p.amount::int a from payments p join profiles u on u.shop_id = p.shop_id where u.email = $1`, [email]);
    expect(rows).toEqual([{ a: 10_000 }]);
  } finally {
    await db.end();
  }
});
