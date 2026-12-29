import { expect, test } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

// جدول التحصيل على 390: ولا رقم فوق رقم ولا برّه الشاشة، حتى بمبالغ كبيرة. وعلى الكمبيوتر والورقة: عمودين زي ما هم
test('تقرير اليوم على الموبايل: جدول التحصيل مقروء ومن غير تداخل', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  await page.addInitScript(() => {
    window.print = () => {};
  });
  const email = uniq('daymob');
  await registerShop(page, email, 'محل تجريبي');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const { id: uid, shop_id: shop } = (await db.query('select id, shop_id from profiles where email = $1', [email])).rows[0];
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  const cash = (await db.query(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' limit 1`, [shop])).rows[0].id;
  const [cust, srv] = [randomUUID(), randomUUID()];
  await db.query(`insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل التقرير', '01055558888')`, [cust, shop]);
  await db.query(`insert into items(id, shop_id, kind, name, sale_price) values ($1, $2, 'service', 'خدمة التقرير', 1000)`, [srv, shop]);
  for (const a of [250000, 50000]) await db.query(`select record_payment($1, $2, $3, $4, p_allow_overpay => true)`, [randomUUID(), cust, cash, a]);
  for (const p of [60000, 15025]) await db.query(`select record_sale($1, $2::jsonb, $3)`, [randomUUID(), JSON.stringify([{ item: srv, qty: 1, price: p }]), cash]);
  await db.end();

  const table = page.getByTestId('day-collections');
  const open = async (width: number) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/#/print/day/${today}`);
    await page.reload();
    await afterSplash(page);
    await expect(table).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
  };
  const shot = (name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-daymob-${name}.png`, fullPage: true, animations: 'disabled' });
  /** كل كلمة ورقم في الجدول بمكانه الحقيقي: اللي لازق أو فوق بعضه، واللي برّه عمود الورقة (الموبايل بيوسّع الصفحة لوحده، فعرض الشاشة ما ينفعش مقياس) */
  const bad = () =>
    table.evaluate((el) => {
      const seen: { s: string; r: DOMRect }[] = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const g = document.createRange();
        g.selectNodeContents(w.currentNode);
        const r = g.getBoundingClientRect();
        if (r.width && w.currentNode.textContent!.trim()) seen.push({ s: w.currentNode.textContent!, r });
      }
      const box = el.parentElement!.getBoundingClientRect();
      const out = seen.filter(({ r }) => r.left < box.left - 1 || r.right > box.right + 1).map((x) => `برّه: ${x.s}`);
      seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => {
        if (a.r.left < b.r.right + 2 && b.r.left < a.r.right + 2 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(`${a.s} × ${b.s}`);
      }));
      return out;
    });

  await open(390);
  await shot('390');
  const small = await bad();
  console.log('OVERLAP 390', JSON.stringify(small));
  expect.soft(small).toEqual([]);

  // محل شغله كبير: ملايين في كل خانة، ومرتجع وشيكات
  await page.route('**/rpc/day_cash_report', async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    j.collections = [
      { method: 'cash', payments: 123456789, sales: 987654321, cheques: 0, refunds: 1234550, total: 1109876560 },
      { method: 'bank_transfer', payments: 5000000, sales: 0, cheques: 250000075, refunds: 0, total: 255000075 },
    ];
    await r.fulfill({ response: res, json: j });
  });
  await open(390);
  await shot('390-large');
  const large = await bad();
  console.log('OVERLAP 390 large', JSON.stringify(large));
  expect.soft(large).toEqual([]);
  await page.unroute('**/rpc/day_cash_report');

  if (info.project.name.startsWith('desktop')) {
    await open(1280);
    await shot('1280');
    // عرض ورقة A4 من غير الهوامش (186مم): نفس تقسيمة العمودين
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 703, height: 1000 });
    await shot('a4');
    expect(await table.locator('thead').isVisible()).toBe(true);
  }
});
