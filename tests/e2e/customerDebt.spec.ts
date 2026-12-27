import { expect, test } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, prefs, quickIntake, registerShop, uniq, sign } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// العميل عليه فلوس: تنبيه (مش منع) في الاستلام وملف العميل، للاستقبال وصاحب المحل. ومش في صفحة التتبع العامة
test('العميل عليه فلوس: تنبيه بالإجمالي في الاستلام وملف العميل، والاستلام بيكمّل، ومش في صفحة التتبع', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('debt');
  await registerShop(page, email, 'محل الديون');
  const phone = `012${String(Date.now()).slice(-8)}`;
  // أول جهاز: العميل اتسجل ومفيش عليه حاجة لسه ← مفيش تنبيه
  const first = await quickIntake(page, phone, 'عميل عليه دين');
  await expect(page.getByTestId('customer-debt')).toHaveCount(0);

  // بيع آجل 750 جنيه للعميل ده (قيد حقيقي بنفس دالة البيع، على قاعدة الاختبار المؤقتة)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  let customer = '';
  let token = '';
  try {
    const o = (await db.query(`select p.id, p.shop_id from profiles p where p.email = $1`, [email])).rows[0];
    const main = (await db.query(`select id from branches where shop_id = $1 and is_main`, [o.shop_id])).rows[0].id;
    customer = (await db.query(`select id from customers where shop_id = $1 and phone = $2`, [o.shop_id, phone])).rows[0].id;
    token = (await db.query(`select tracking_token from devices where id = $1`, [first.split('/devices/')[1]])).rows[0].tracking_token;
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: o.id, role: 'authenticated' })]);
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-branch-id': main })]);
    await db.query('set local role authenticated');
    const item = (await db.query(`insert into items(id, shop_id, kind, name) values (gen_random_uuid(), gen_random_uuid(), 'service', 'خدمة') returning id`)).rows[0].id;
    await db.query(`select record_sale(gen_random_uuid(), $1::jsonb, null, $2)`, [JSON.stringify([{ item, qty: 1, price: 75_000 }]), customer]);
    await db.query('commit');
  } finally {
    await db.end();
  }

  // استلام جديد لنفس العميل: التنبيه فوق بالإجمالي ولينك التفاصيل، والحفظ مش ممنوع
  await page.goto('/#/intake');
  await afterSplash(page);
  await page.locator('#intake-phone').fill(phone);
  const banner = page.getByTestId('customer-debt');
  await expect(banner).toBeVisible();
  await expect(banner.getByTestId('customer-debt-amount')).toHaveText('750');
  await expect(banner.getByTestId('customer-debt-link')).toHaveAttribute('href', `#/customers/${customer}`);
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A15');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('مش بيشحن');
  await sign(page);
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-debt-intake.png` });
  await page.keyboard.press('Escape');

  // ملف العميل: نفس التنبيه، وصاحب المحل ليه لينك كشف الحساب
  await page.goto(`/#/customers/${customer}`);
  const pb = page.getByTestId('customer-debt');
  await expect(pb.getByTestId('customer-debt-amount')).toHaveText('750');
  await expect(pb.getByTestId('customer-debt-link')).toHaveAttribute('href', `#/finance/customer/${customer}`);

  // صفحة التتبع العامة: مفيش أي كلام عن الدين
  await page.goto(`/#/t/${token}`);
  await expect(page.locator('body')).not.toContainText('عليه فلوس');
  await expect(page.getByTestId('customer-debt')).toHaveCount(0);

  // موظف الاستقبال بيشوف التنبيه برضه
  await page.goto('/#/users');
  await afterSplash(page);
  const recEmail = uniq('debt-rec');
  await page.getByLabel('الاسم').fill('استقبال');
  await page.getByLabel('الإيميل').fill(recEmail);
  await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(page.getByText('اتعملت الدعوة')).toBeVisible();
  const rec = await activateInvite(browser, info, recEmail);
  await rec.page.goto(`/#/customers/${customer}`);
  await afterSplash(rec.page);
  await expect(rec.page.getByTestId('customer-debt').getByTestId('customer-debt-amount')).toHaveText('750');
  await rec.ctx.close();
});
