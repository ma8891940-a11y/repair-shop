import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

// الجرد K11: السيرفر بيرجّع 1000 صف بالكتير، فمحل فيه 1300 جهاز كان بيشوف 1,000 في اللوحة، و500 في الأجهزة، وعملاء بـ0 أجهزة، والجديد مختفي
test('محل فيه 1300 جهاز وعميل و1100 صنف: الأرقام كلها صح والجديد ظاهر', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const email = uniq('big');
  await registerShop(page, email);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const [{ shop_id: shop }] = (await db.query('select shop_id from profiles where email = $1', [email])).rows;
    // بيانات وهمية على مرة واحدة من غير تريجرات (حد الباقة وسجل النشاط مش موضوعنا). الجهاز رقم 1 هو الأحدث، و1100 جوه المحل و200 اتسلّموا
    await db.query(
      `begin;
       set local session_replication_role = replica;
       create temp table big on commit drop as select n, gen_random_uuid() c, gen_random_uuid() d from generate_series(1, 1300) n;
       insert into customers (id, shop_id, name, phone, created_at) select c, '${shop}', 'عميل ' || n, '010' || lpad(n::text, 8, '0'), now() - n * interval '1 minute' from big;
       insert into devices (id, shop_id, branch_id, customer_id, order_no, brand, model, issue, status, received_at, delivered_at)
         select d, '${shop}', (select id from branches where shop_id = '${shop}' limit 1), c, 'BIG-' || lpad(n::text, 4, '0'), 'Samsung', 'A35', 'شاشة',
                (case when n > 1100 then 'delivered' else 'inspecting' end)::device_status, now() - n * interval '1 minute', case when n > 1100 then now() end from big;
       insert into device_costs (id, shop_id, device_id, final_cost) select gen_random_uuid(), '${shop}', d, 10000 from big where n > 1100;
       insert into items (id, shop_id, kind, name) select gen_random_uuid(), '${shop}', 'part', 'قطعة ' || lpad(n::text, 4, '0') from big where n <= 1100;
       commit;`,
    );
  } finally {
    await db.end();
  }

  await page.goto('/#/customers');
  await expect(page.getByText('عميل 1', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('more-rows')).toContainText('1,300');
  // أول 200: كل واحد ليه جهاز واحد
  await expect.poll(() => page.locator('button', { hasText: 'عميل ' }).locator('span.num.hidden').evaluateAll((els) => [els.length, els.filter((e) => e.textContent !== '1').length])).toEqual([200, 0]);
  await page.getByTestId('more-rows').getByRole('button').click();
  await expect(page.locator('button', { hasText: 'عميل ' })).toHaveCount(400);

  await page.goto('/#/devices');
  await expect(page.getByRole('tab', { name: /الكل/ })).toContainText('1,300', { timeout: 20_000 });
  await expect(page.getByRole('tab', { name: /تم التسليم/ })).toContainText('200');
  await expect(page.getByRole('link', { name: /BIG-0001/ }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId('more-rows')).toContainText('1,300');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-big-devices.png`, animations: 'disabled' });
  await page.getByTestId('more-rows').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-big-more.png`, animations: 'disabled' });
  // Enter على «عرض المزيد» بيزوّد، مش بيفتح جهاز
  await page.getByTestId('more-rows').getByRole('button').press('Enter');
  await expect(page.getByTestId('more-rows')).toContainText('معروض 400 من');
  await expect(page).toHaveURL(/#\/devices$/);
  // بحث والسيرفر بطيء: تحميل، مش «مفيش نتايج»
  let slow = true;
  await page.route('**/rest/v1/devices_list*', async (r) => {
    if (slow) await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  await page.getByPlaceholder(/ابحث برقم الطلب/).fill('BIG-1299');
  await expect(page.getByTestId('devices-loading')).toBeVisible();
  await expect(page.getByText('مفيش أجهزة')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /BIG-1299/ }).filter({ visible: true })).toBeVisible();
  slow = false;
  await page.getByPlaceholder(/ابحث برقم الطلب/).fill('');
  await expect(page.getByRole('tab', { name: /الكل/ })).toContainText('1,300');
  // التصدير: كله، مش اللي على الشاشة بس
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('devices-export').click().then(() => page.getByTestId('devices-export-csv').click())]);
  expect(readFileSync((await file.path())!, 'utf8').match(/BIG-\d{4}/g)).toHaveLength(1300);

  await page.goto('/#/');
  await expect(page.getByText('1,100 جهاز')).toBeVisible({ timeout: 20_000 });

  await page.goto('/#/inventory');
  await page.getByRole('textbox', { name: /بحث بالاسم/ }).fill('قطعة 1099');
  await expect(page.getByText('قطعة 1099').filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
});
