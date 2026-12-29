import { expect, test } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const EQ = ['eq-assets', 'eq-liabilities', 'eq-equity', 'eq-earnings'];

// نفس أرقام netWorthBranch: «عليّا للناس» 0 في جوالك، و500 في المعادي، و500 للكل. وصافي القيمة 9,900 / 2,100 / 12,000
test('الوضع المالي: المعادلة للمحل كله ومكتوب عليها كده، والكروت للفرع المختار وباسمه', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const size = info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  await page.setViewportSize(size);
  const email = uniq('finlabels');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const { id: uid, shop_id: shop } = (await db.query('select id, shop_id from profiles where email = $1', [email])).rows[0];
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  const branchId = async (name: string) => (await db.query('select id from branches where shop_id = $1 and name = $2', [shop, name])).rows[0].id as string;
  const at = async (name: string) => {
    const b = await branchId(name);
    await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-branch-id': b })]);
    return (await db.query(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b])).rows[0].id as string;
  };
  const [item, cust, sup] = [randomUUID(), randomUUID(), randomUUID()];
  await db.query(`insert into items(id, shop_id, kind, name) values ($1, $2, 'accessory', 'جراب')`, [item, shop]);
  await db.query(`insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل آجل', '01055557777')`, [cust, shop]);
  await db.query(`insert into suppliers(id, shop_id, name) values ($1, $2, 'مورد')`, [sup, shop]);
  const buy = (qty: number) => JSON.stringify([{ item, qty, unit_cost: 10000 }]);
  const two = JSON.stringify([{ item, qty: 2, price: 15000 }]);

  const cashMain = await at(MAIN);
  await db.query(`select owner_capital($1, $2, 1000000, 'اختبار')`, [randomUUID(), cashMain]);
  await db.query(`select record_purchase($1, $2, $3::jsonb, $4)`, [randomUUID(), sup, buy(10), cashMain]);
  await db.query(`select record_expense($1, (select id from accounts where shop_id = $2 and code = 'exp_rent'), $3, 20000)`, [randomUUID(), shop, cashMain]);
  await db.query(`select record_sale($1, $2::jsonb, null, $3)`, [randomUUID(), two, cust]);
  // معدات بـ 1,000 من الخزنة
  await db.query('begin');
  const e = (await db.query(`insert into journal_entries (shop_id, branch_id, source_type) values ($1, $2, 'transfer') returning id`, [shop, await branchId(MAIN)])).rows[0].id;
  await db.query(
    `insert into journal_lines (shop_id, entry_id, account_id, debit, credit) values
      ($1, $2, (select id from accounts where shop_id = $1 and code = 'fixed_assets'), 100000, 0), ($1, $2, $3, 0, 100000)`,
    [shop, e, cashMain],
  );
  await db.query('commit');

  const cashMaadi = await at(MAADI);
  await db.query(`select owner_capital($1, $2, 200000, 'اختبار')`, [randomUUID(), cashMaadi]);
  await db.query(`select record_purchase($1, $2, $3::jsonb)`, [randomUUID(), sup, buy(5)]);
  await db.query(`select record_sale($1, $2::jsonb, $3)`, [randomUUID(), two, cashMaadi]);
  await db.end();

  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: size, isMobile: false });
  const own = await ctx.newPage();
  await prefs(own, info);
  const seen: string[][] = [];
  for (const [label, key, worth, owed] of [
    [MAIN, 'main', '9,900', '0'],
    [MAADI, 'maadi', '2,100', '500'],
    ['كل الفروع', 'all', '12,000', '500'],
  ] as const) {
    await own.goto('/#/finance');
    await afterSplash(own);
    await own.getByTestId('branch-switcher').selectOption({ label });
    await own.reload();
    await afterSplash(own);
    const card = own.getByTestId('kpi-net_worth');
    await expect(card.locator('.num')).toHaveText(worth);
    await expect(own.getByTestId('kpi-payables').locator('.num')).toHaveText(owed);
    const name = key === 'all' ? 'صافي قيمة المحل' : 'صافي قيمة الفرع';
    await expect(card).toContainText(name);
    await expect(own.getByTestId('eq-scope')).toHaveCount(key === 'all' ? 0 : 1);
    if (key !== 'all') await expect(own.getByTestId('eq-scope')).toHaveText('المعادلة دي للمحل كله، مش للفرع المختار');
    const panel = own.locator('#equation');
    await expect(panel).toContainText('صافي الأصول');
    await expect(panel).toContainText('صافي الالتزامات');
    seen.push(await Promise.all(EQ.map((x) => own.getByTestId(x).innerText())));
    await own.waitForTimeout(400);
    await own.screenshot({ path: `test-results/screens/${info.project.name}-finance-labels-${key}.png`, animations: 'disabled', fullPage: true });

    // التفاصيل: نفس اسم الكارت ومجموعه، و«عليّا للناس» تحت اسمها مش تحت «صافي الالتزامات»
    await card.click();
    const sheet = own.getByTestId('kpi-sheet');
    await expect(sheet).toContainText(name);
    await expect(sheet.getByTestId('kpi-total')).toContainText(worth);
    await expect(sheet).not.toContainText('صافي الالتزامات');
    if (owed !== '0') await expect(sheet.getByTestId('kpi-row').filter({ hasText: 'عليّا للناس' }).getByText('عليّا للناس', { exact: true })).toHaveCount(2); // الاسم والنوع
    await own.keyboard.press('Escape');
  }
  console.log('EQUATION', JSON.stringify(seen));
  expect(seen[0].every((x) => /\d/.test(x))).toBe(true);
  expect(seen[1]).toEqual(seen[0]);
  expect(seen[2]).toEqual(seen[0]);
  await ctx.close();
});
