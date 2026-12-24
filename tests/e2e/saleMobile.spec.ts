import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterSplash, fillField, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const NAME = 'شاحن سريع 25 وات أصلي بكابل تايب سي';
const PART = 'شاشة أصلية بالإطار لموبايل سامسونج A35';

/** محل فيه إكسسوار وقطعة صيانة، من كل واحد 3 */
async function seed(email: string) {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { id: uid, shop_id: shop } = (await db.query(`select id, shop_id from profiles where email = $1`, [email])).rows[0];
    const as = async (sql: string, params: unknown[]) => {
      await db.query('begin');
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      await db.query('set local role authenticated');
      await db.query(sql, params);
      await db.query('commit');
    };
    const cash = (await db.query(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' order by created_at limit 1`, [shop])).rows[0].id;
    const [sup, acc, part] = [randomUUID(), randomUUID(), randomUUID()];
    await as(`insert into suppliers(id, shop_id, name) values ($1, gen_random_uuid(), 'مورد')`, [sup]);
    await as(`insert into items(id, shop_id, kind, name, sale_price) values ($1, gen_random_uuid(), 'accessory', $2, 45000), ($3, gen_random_uuid(), 'part', $4, 90000)`, [acc, NAME, part, PART]);
    await as(`select owner_capital($1, $2, 1000000, 'سبب اختبار')`, [randomUUID(), cash]);
    await as(`select record_purchase($1, $2, $3::jsonb, $4)`, [randomUUID(), sup, JSON.stringify([{ item: acc, qty: 3, unit_cost: 27000 }, { item: part, qty: 3, unit_cost: 50000 }]), cash]);
  } finally {
    await db.end();
  }
}

const cut = (l: Locator) => l.evaluate((e) => e.scrollWidth > e.clientWidth);

/** قايمة الأصناف كلها جوه الشاشة، واسم الصنف ظاهر من غير قص */
async function menuInside(page: Page, testid: string, name: string) {
  const menu = page.getByTestId(`${testid}-menu`);
  await expect(menu).toBeVisible();
  // في RTL اللي طالع يمين ما بيبانش في scrollWidth، فبنقيس مكان القايمة نفسها
  const b = (await menu.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
  await noHorizontalScroll(page);
  const text = menu.getByTestId('picker-option').filter({ hasText: name }).locator('span').first();
  await expect(text).toBeInViewport({ ratio: 1 });
  expect(await cut(text)).toBe(false);
}

test('شاشة البيع على 390: قايمة الأصناف جوه الشاشة، واسم الصنف المختار ظاهر كله', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('sale-390');
  await registerShop(page, email, 'محل الموبايل');
  await seed(email);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/inventory');
  await afterSplash(page);
  await page.getByTestId('op-sale').click();
  const dlg = page.getByRole('dialog');
  const item = dlg.getByTestId('line-item');
  await item.click();
  await menuInside(page, 'line-item', NAME);
  await page.getByTestId('picker-option').filter({ hasText: NAME }).click();
  await expect(item).toHaveValue(NAME);
  await expect(item).toBeInViewport({ ratio: 1 });
  expect(await cut(item)).toBe(false);
  await noHorizontalScroll(page);

  // نفس القايمة في صفحة الجهاز (من غير نافذة)
  await quickIntake(page, '01012345678');
  const part = page.getByTestId('part-item');
  await part.click();
  await menuInside(page, 'part-item', PART);
});

test('شاشة البيع: رسالة الكمية بتختفي أول ما تتصلح، وأيقونة الباركود جوه خانتها (390 و1280)', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('sale-qty');
  await registerShop(page, email, 'محل الكمية');
  await seed(email);
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#/inventory');
    await afterSplash(page);
    await page.getByTestId('op-sale').click();
    const dlg = page.getByRole('dialog');

    const box = (await dlg.getByLabel('باركود', { exact: true }).boundingBox())!;
    const icon = (await dlg.locator('svg.lucide-scan-barcode').boundingBox())!;
    expect(icon.x).toBeGreaterThan(box.x);
    expect(icon.x + icon.width).toBeLessThan(box.x + box.width);
    expect(icon.y).toBeGreaterThan(box.y);
    expect(icon.y + icon.height).toBeLessThan(box.y + box.height);

    await dlg.getByTestId('line-item').click();
    await page.getByTestId('picker-option').filter({ hasText: NAME }).click();
    const qty = dlg.getByTestId('line').getByLabel('الكمية');
    const alert = dlg.getByRole('alert').filter({ hasText: 'الكمية مش كفاية' });
    await fillField(qty, '5');
    await dlg.getByTestId('lines-save').click();
    await expect(alert).toBeVisible();
    // لسه أكتر من المتاح: الرسالة بتفضل
    await fillField(qty, '4');
    await expect(alert).toBeVisible();
    // بقت صح: بتختفي من غير "سجّل"
    await fillField(qty, '3');
    await expect(alert).toHaveCount(0);
    await dlg.getByRole('button', { name: 'إلغاء' }).click();
    await expect(dlg).toHaveCount(0);
  }
});
