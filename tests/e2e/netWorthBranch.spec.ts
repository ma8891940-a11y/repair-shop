import { expect, test } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const plain = (x: string) => x.replace(/[\u2066-\u2069]/g, '');
const pounds = (x: string) => Number([...plain(x).matchAll(/-?[\d,]+(\.\d+)?/g)].at(-1)![0].replace(/,/g, ''));

// تفاصيل كارت «صافي قيمة المحل» لازم تجمع على رقم الكارت نفسه في كل فرع. الأرقام متحسبة باليد:
// جوالك:   خزنة 7,800 + ليّا 300 + مخزون 800 + معدات 1,000 − عليّا 0   = 9,900
// المعادي: خزنة 2,300 + ليّا 0   + مخزون 300 + معدات 0     − عليّا 500 = 2,100
// الكل:    10,100     + 300     + 1,100     + 1,000       − 500       = 12,000
test('صافي قيمة المحل: التفاصيل بتطابق الكارت في كل فرع وفي كل الفروع', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const size = info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  await page.setViewportSize(size);
  const email = uniq('networth');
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

  const want = {
    main: { card: 9900, rows: [7800, 1000, 800, 300] },
    maadi: { card: 2100, rows: [2300, 300, -500] },
    all: { card: 12000, rows: [10100, 1100, 1000, 300, -500] },
  };
  // محاكاة الموبايل بتصغّر الصورة، فالقراءة والتصوير في صفحة عادية بنفس العرض (زي dayReportBranch)
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: size, isMobile: false });
  const own = await ctx.newPage();
  await prefs(own, info);
  for (const [label, key] of [[MAIN, 'main'], [MAADI, 'maadi'], ['كل الفروع', 'all']] as const) {
    await own.goto('/#/finance');
    await afterSplash(own);
    await own.getByTestId('branch-switcher').selectOption({ label });
    await own.reload();
    await afterSplash(own);
    const card = own.getByTestId('kpi-net_worth');
    await expect(card).toContainText(want[key].card.toLocaleString('en-US'));
    await card.click();
    await expect(own.getByTestId('kpi-rows')).toBeVisible();
    await own.waitForTimeout(400);
    await own.screenshot({ path: `test-results/screens/${info.project.name}-networth-${key}.png`, animations: 'disabled' });
    const rows = (await own.getByTestId('kpi-row').allInnerTexts()).map(pounds);
    const total = pounds(await own.getByTestId('kpi-total').innerText());
    console.log('NETWORTH', key, 'card', want[key].card, 'rows', JSON.stringify(rows), 'total', total);
    expect.soft(total, `${key}: المجموع = الكارت`).toBe(want[key].card);
    expect.soft(rows, key).toEqual(want[key].rows);
    await own.keyboard.press('Escape');
  }
  await ctx.close();
});
