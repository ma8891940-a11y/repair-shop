import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { prefs, registerShop, sign, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** أول إضافة على الجدول بيرد عليها السيرفر بخطأ 500 (recorded: بعد ما سجّلها فعلًا) */
async function failOnce(page: Page, table: string, recorded = false) {
  let n = 0;
  await page.route(`**/rest/v1/${table}*`, async (r) => {
    if (r.request().method() !== 'POST' || n++) return r.continue();
    if (recorded) await r.fetch();
    await r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'internal error' }) });
  });
}

// الجرد K6 (2026-12-30): الاستلام كان بيقف في النص: الجهاز اتسجل والتكلفة لأ، والحفظ تاني «فيه عميل بنفس الرقم» ومفيش خروج
test('الاستلام لما السيرفر يقع في النص: تذكرة واحدة وعميل واحد، والتكلفة بتكمّل لوحدها، والموظف بيخرج', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const email = uniq('partial');
  await registerShop(page, email);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const [{ shop_id: shop }] = (await db.query('select shop_id from profiles where email = $1', [email])).rows;
    const state = async () =>
      (
        await db.query(
          `select right(c.phone, 10) phone, c.name, count(distinct c.id)::int customers, count(distinct d.id)::int devices, max(k.estimated_cost)::int cost from customers c
           left join devices d on d.customer_id = c.id left join device_costs k on k.device_id = d.id where c.shop_id = $1 group by 1, 2 order by 1`,
          [shop],
        )
      ).rows;
    const fill = async (phone: string, name: string) => {
      await page.goto('/#/intake');
      await page.locator('#intake-phone').fill(phone);
      await page.getByLabel('اسم العميل').fill(name);
      await page.getByRole('button', { name: 'Samsung', exact: true }).click();
      await page.getByLabel('الموديل').fill('A35');
      await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة');
      await page.getByLabel('التكلفة التقديرية').fill('300');
      await sign(page);
    };
    const save = page.getByRole('button', { name: 'حفظ الاستلام' });
    const done = page.getByRole('dialog');

    // 1) الجهاز اتسجل، وحفظ التكلفة وقع
    await failOnce(page, 'device_costs');
    await fill('01155550001', 'أول عميل');
    await save.click();
    await expect(done.getByText('باقي بياناته')).toBeVisible();
    await expect(done.getByRole('button', { name: 'فتح الجهاز' })).toBeVisible();
    await page.waitForTimeout(400); // حركة فتح النافذة
    await page.screenshot({ path: `test-results/screens/${info.project.name}-intake-partial.png`, animations: 'disabled' });
    const one = { phone: '1155550001', name: 'أول عميل', customers: 1, devices: 1, cost: 30000 };
    await expect.poll(state, { timeout: 15_000 }).toEqual([one]);
    await done.getByRole('button', { name: 'استلام جهاز تاني' }).click();

    // 2) العميل اتسجل، وحفظ الجهاز نفسه وقع: الحفظ تاني بيكمّل
    await failOnce(page, 'devices');
    await fill('01155550002', 'تاني عميل');
    await save.click();
    await expect(page.getByText('حصلت مشكلة').first()).toBeVisible();
    await page.getByLabel('اسم العميل').fill('تاني عميل صح');
    await save.click();
    await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
    const two = { phone: '1155550002', name: 'تاني عميل صح', customers: 1, devices: 1, cost: 30000 };
    await expect.poll(state).toEqual([one, two]);
    await done.getByRole('button', { name: 'استلام جهاز تاني' }).click();

    // 3) الجهاز اتسجل والرد كان خطأ: الحفظ تاني نفس التذكرة
    await page.unrouteAll({ behavior: 'wait' });
    await failOnce(page, 'devices', true);
    await fill('01155550003', 'تالت عميل');
    await save.click();
    await expect(page.getByText('حصلت مشكلة').first()).toBeVisible();
    await save.click();
    await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
    await expect.poll(state).toEqual([one, two, { phone: '1155550003', name: 'تالت عميل', customers: 1, devices: 1, cost: 30000 }]);
  } finally {
    await db.end();
  }
});
