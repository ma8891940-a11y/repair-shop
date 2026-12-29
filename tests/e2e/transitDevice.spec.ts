import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { activateInvite, afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const A = 'جوالك';
const B = 'فرع المعادي';

/** نفس الرقم من الشاشتين: كارت "أجهزة اليوم" في اللوحة، وتابات صفحة الأجهزة (الكل، واتستلم)، والجهاز نفسه في القايمة */
async function read(p: Page) {
  await p.goto('/#/');
  const card = p.locator('a[aria-label^="أجهزة اليوم: "]');
  await expect(card).toHaveAttribute('aria-label', /: \d+$/);
  const dashboard = Number((await card.getAttribute('aria-label'))!.split(': ')[1]);
  await p.goto('/#/devices');
  const tab = async (name: RegExp) => Number(/\d+$/.exec((await p.getByRole('tab', { name }).innerText()).trim())?.[0]);
  // كل فرع فيه جهاز واحد على الأقل: لحد ما القايمة تحمّل التابات بتقول صفر
  await expect(p.locator('main').getByText(/جهاز (منقول|ثابت)/).filter({ visible: true }).first()).toBeVisible();
  return { dashboard, all: await tab(/^الكل/), received: await tab(/^تم الاستلام/), listed: await p.locator('main').getByText('جهاز منقول').filter({ visible: true }).count() };
}

test('الجهاز اللي في الطريق من فرع لفرع: على الفرع المستلم بس، في لوحة التحكم وصفحة الأجهزة', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('transit');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: A }, { name: B }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const shop = (await db.query('select shop_id from profiles where email = $1', [email])).rows[0].shop_id as string;
  const id = async (name: string) => (await db.query('select id from branches where shop_id = $1 and name = $2', [shop, name])).rows[0].id as string;
  const [a, b] = [await id(A), await id(B)];
  await db.query(`select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) from profiles where email = $1`, [email]);
  await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-branch-id': a })]);
  // تجهيز مباشر: الإثبات (0107) مش موضوع الاختبار ده
  await db.query(`set app.no_proof = 'on'`);
  const [cust, dev, stay] = [randomUUID(), randomUUID(), randomUUID()];
  await db.query(`insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل تجريبي', '01055556677')`, [cust, shop]);
  // جهاز تاني فاضل في الفرع اللي بعت: الصفر وقت التحميل ما يعدّيش على إنه نتيجة
  for (const [x, model] of [[dev, 'جهاز منقول'], [stay, 'جهاز ثابت']]) await db.query(`insert into devices(id, shop_id, customer_id, brand, model, issue, branch_id) values ($1, $2, $3, 'Samsung', $5, 'شاشة', $4)`, [x, shop, cust, a, model]);
  await db.query('select send_device($1, $2)', [dev, b]);
  // موظف بالفرع اللي بعت بس (من غير مبدّل فروع)
  const staff = uniq('transit-s');
  await db.query(
    `insert into staff_invites(shop_id, email, full_name, role, role_ids, branch_ids) values ($1, $2, 'موظف جوالك', 'reception', array(select id from roles where shop_id = $1 and preset = 'branch_manager'), $3)`,
    [shop, staff, [a]],
  );
  await db.end();

  const TO = { dashboard: 1, all: 1, received: 1, listed: 1 };
  const FROM = { dashboard: 1, all: 1, received: 1, listed: 0 };
  const ALL = { dashboard: 2, all: 2, received: 2, listed: 1 };
  await page.goto('/#/');
  await page.reload();
  await afterSplash(page);
  for (const [branch, want] of [[B, TO], [A, FROM], ['كل الفروع', ALL]] as const) {
    await page.getByTestId('branch-switcher').selectOption({ label: branch });
    await expect.soft.poll(() => read(page), { message: branch, timeout: 15_000 }).toEqual(want);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-transit-${branch === B ? 'to' : branch === A ? 'from' : 'all'}.png`, animations: 'disabled' });
  }
  const S = await activateInvite(browser, info, staff);
  await expect(S.page.getByTestId('branch-switcher')).toHaveCount(0);
  await expect.soft.poll(() => read(S.page), { message: 'موظف الفرع اللي بعت', timeout: 15_000 }).toEqual(FROM);
  await S.ctx.close();
});
