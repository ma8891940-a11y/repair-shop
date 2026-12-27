import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { activateInvite, afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const plain = (x: string) => x.replace(/[\u2066-\u2069]/g, '');

// محتاج 0100. أحمد شغال في الفرعين: جوالك 300 + 200 = 500، والمعادي 300. وسامي في المعادي بس: 150
// جوالك 500، المعادي 300 + 150 = 450، الكل 500 + 450 = 950 (نفس مجموع تقرير الأعطال في نفس الشاشة)
test('التقارير: إيراد الفني للفرع المختار بس، ومدير الفرع بيشوف فرعه', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  const mobile = info.project.name.startsWith('mobile');
  const size = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  await prefs(page, info);
  await page.setViewportSize(size);
  const email = uniq('techbr');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const one = async (sql: string, params: unknown[] = []) => Object.values((await db.query(sql, params)).rows[0])[0] as string;
  const shop = await one('select shop_id from profiles where email = $1', [email]);
  /** الأوامر الجاية باسم المستخدم ده وفي الفرع ده */
  const act = async (who: string, branch: string) => {
    await db.query(`select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) from profiles where email = $1`, [who]);
    await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-branch-id': branch })]);
  };
  const b: Record<string, string> = {};
  for (const n of [MAIN, MAADI]) b[n] = await one('select id from branches where shop_id = $1 and name = $2', [shop, n]);
  const people = { ahmed: uniq('techbr-a'), sami: uniq('techbr-s'), mgr: uniq('techbr-m') };
  await act(email, b[MAIN]);
  const invite = (em: string, name: string, role: string, preset: string, branches: string[]) =>
    db.query(
      `insert into staff_invites(shop_id, email, full_name, role, role_ids, branch_ids) values ($1, $2, $3, $4, array(select id from roles where shop_id = $1 and preset = $5), $6)`,
      [shop, em, name, role, preset, branches],
    );
  await invite(people.ahmed, 'أحمد', 'technician', 'technician', [b[MAIN], b[MAADI]]);
  await invite(people.sami, 'سامي', 'technician', 'technician', [b[MAADI]]);
  await invite(people.mgr, 'مدير المعادي', 'reception', 'branch_manager', [b[MAADI]]);
  await (await activateInvite(browser, info, people.ahmed)).ctx.close();
  await (await activateInvite(browser, info, people.sami)).ctx.close();
  const M = await activateInvite(browser, info, people.mgr);

  const cust = randomUUID();
  // تجهيز مباشر: الإثبات (0107) مش موضوع الاختبار ده
  await db.query(`set app.no_proof = 'on'`);
  await db.query(`insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل', '01055556677')`, [cust, shop]);
  const route = await one(`select id from routes where shop_id = $1 and code = 'screen_battery'`, [shop]);
  for (const [who, branch, cost] of [['ahmed', MAIN, 30000], ['ahmed', MAIN, 20000], ['ahmed', MAADI, 30000], ['sami', MAADI, 15000]] as const) {
    const dev = randomUUID();
    await act(email, b[branch]);
    await db.query(`insert into devices(id, shop_id, customer_id, brand, model, issue, branch_id) values ($1, $2, $3, 'Samsung', 'A54', 'شاشة', $4)`, [dev, shop, cust, b[branch]]);
    await db.query(`select set_route($1, $2)`, [dev, route]);
    await db.query(`update repair_steps set technician_id = (select id from profiles where email = $2) where device_id = $1`, [dev, people[who]]);
    const step = await one(`select id from repair_steps where device_id = $1 and status = 'pending' order by step_no limit 1`, [dev]);
    await act(people[who], b[branch]);
    await db.query(`select start_step($1)`, [step]);
    await db.query(`select finish_step($1, '{"wifi":"ok","charging":"ok","screen_touch":"ok"}'::jsonb)`, [step]);
    await act(email, b[branch]);
    await db.query(`insert into device_costs(id, shop_id, device_id, final_cost) values ($1, $2, $3, $4)`, [randomUUID(), shop, dev, cost]);
    const box = await one(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b[branch]]);
    await db.query(`select record_payment($1, $2, $3, $4, $5)`, [randomUUID(), cust, box, cost, dev]);
    await db.query(`update devices set status = 'delivered' where id = $1`, [dev]);
  }
  await db.end();

  /** {الفني: [أجهزة، إيراد]} من الجدول نفسه، وإجمالي إيراد تقرير الأعطال في نفس الشاشة */
  const read = async (p: Page, key: string) => {
    const tech = p.getByTestId('report-tech');
    await expect(tech).toBeVisible();
    await p.waitForTimeout(800);
    await tech.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await p.screenshot({ path: `test-results/screens/${info.project.name}-tech-${key}.png`, animations: 'disabled' });
    if (mobile) {
      // الإيراد آخر عمود، والجدول بيتزحلق على الموبايل
      await tech.locator('.overflow-x-auto').evaluate((e) => (e.scrollLeft = -9999));
      await p.screenshot({ path: `test-results/screens/${info.project.name}-tech-${key}-end.png`, animations: 'disabled' });
    }
    const num = (x: string) => Number(plain(x).replace(/[^\d.]/g, ''));
    const got: Record<string, number[]> = {};
    for (const tr of await tech.locator('tbody tr').all()) {
      const c = await tr.locator('td').allInnerTexts();
      got[c[0].trim()] = c.length > 5 ? [num(c[1]), num(c[5].split(/\s/)[0])] : [];
    }
    console.log('TECH', key, JSON.stringify(got));
    return got;
  };
  // محاكاة الموبايل بتصغّر الصورة، فالقراءة والتصوير في صفحة عادية بنفس العرض (زي dayReportBranch)
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: size, isMobile: false });
  const own = await ctx.newPage();
  await prefs(own, info);
  for (const [label, key, want] of [
    [MAIN, 'main', { أحمد: [2, 500], سامي: [0, 0] }],
    [MAADI, 'maadi', { أحمد: [1, 300], سامي: [1, 150] }],
    ['كل الفروع', 'all', { أحمد: [3, 800], سامي: [1, 150] }],
  ] as const) {
    await own.goto('/#/finance');
    await afterSplash(own);
    await own.getByTestId('branch-switcher').selectOption({ label });
    await own.goto('/#/reports');
    await own.reload();
    await afterSplash(own);
    expect.soft(await read(own, key), key).toEqual(want);
  }
  await ctx.close();

  await M.page.setViewportSize(size);
  await M.page.goto('/#/reports');
  await M.page.reload();
  await afterSplash(M.page);
  expect.soft(await read(M.page, 'manager'), 'مدير المعادي').toEqual({ أحمد: [1, 300], سامي: [1, 150] });
  await M.ctx.close();
});
