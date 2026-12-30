import { expect, test } from '@playwright/test';
import pg from 'pg';
import { fillAmount, prefs, registerShop, sign, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

// الجرد K5 (2026-12-30): «150,50» كانت بتتسجل 15,050 جنيه من غير تنبيه
test('الفاصلة في المبلغ: 150,50 بتتسجل 150.50 في الاستلام والدفعة، والمبلغ الملخبط بيترفض', async ({ page }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  const email = uniq('comma');
  await registerShop(page, email);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const [{ shop_id: shop }] = (await db.query('select shop_id from profiles where email = $1', [email])).rows;
    await page.goto('/#/intake');
    await page.locator('#intake-phone').fill('01155558888');
    await page.getByLabel('اسم العميل').fill('عميل الفاصلة');
    await page.getByRole('button', { name: 'Samsung', exact: true }).click();
    await page.getByLabel('الموديل').fill('A35');
    await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة');
    const est = page.getByLabel('التكلفة التقديرية');
    await est.fill('1,50,0');
    await sign(page);
    await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
    await expect(est).toHaveAttribute('aria-invalid', 'true');
    await est.fill('١٥٠،٥٠');
    await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
    await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
    expect((await db.query('select estimated_cost::int c from device_costs where shop_id = $1', [shop])).rows).toEqual([{ c: 15050 }]);
    await page.getByRole('button', { name: 'فتح الجهاز' }).click();
    await page.getByRole('button', { name: 'عربون' }).click();
    const dlg = page.getByRole('dialog');
    await fillAmount(dlg, '100,25');
    await dlg.getByRole('button', { name: 'سجّل' }).click();
    await expect(dlg).toHaveCount(0);
    expect((await db.query(`select l.debit::int d from journal_lines l join journal_entries e on e.id = l.entry_id where e.shop_id = $1 and e.source_type = 'payment' and l.debit > 0`, [shop])).rows).toEqual([{ d: 10025 }]);
  } finally {
    await db.end();
  }
});
