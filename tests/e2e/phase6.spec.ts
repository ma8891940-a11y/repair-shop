import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

async function invite(page: Page, name: string, email: string, role: string) {
  await page.goto('/#/users');
  await page.getByLabel('الاسم').fill(name);
  await page.getByLabel('الإيميل').fill(email);
  await page.getByLabel('الدور').selectOption(role);
  await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(page.getByText('اتعملت الدعوة')).toBeVisible();
}

test('المرحلة 6: دور التسويق ← تقييم العميل ← الخطة ← لوحة المشرف والإيقاف', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const ownerEmail = uniq('owner6');
  const shopName = `محل النمو ${Date.now().toString(36)}`;
  await registerShop(page, ownerEmail, shopName);
  const emT = uniq('tech6');
  const emM = uniq('mkt6');
  await invite(page, 'فني المحل', emT, 'technician');
  await invite(page, 'مسوق المحل', emM, 'marketing');
  const T = await activateInvite(browser, info, emT);
  const M = await activateInvite(browser, info, emM, 'تذكيرات التسويق');

  // 1) مدير التسويق: تذكيرات التسويق بس، ومفيش طريق للأجهزة حتى بالرابط المباشر
  await M.page.reload();
  await afterSplash(M.page);
  await expect(M.page.getByRole('heading', { name: 'تذكيرات التسويق' })).toBeVisible();
  await expect(M.page.getByRole('link', { name: 'الأجهزة' })).toHaveCount(0);
  await expect(M.page.getByRole('link', { name: 'العملاء' })).toHaveCount(0);
  await M.page.goto('/#/devices');
  await expect(M.page).toHaveURL(/#\/marketing$/);
  await expect(M.page.getByRole('heading', { name: 'تذكيرات التسويق' })).toBeVisible();
  await noHorizontalScroll(M.page);

  const devicePath = await quickIntake(page, '01088889999', 'عميل التقييم');

  // 2) تقييم العميل بعد التسليم (التسليم نفسه متجرّب في المراحل اللي فاتت، هنا بنجهّزه مباشرة في قاعدة الاختبار)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const id = devicePath.split('/').pop()!;
    const token = (await db.query('select tracking_token from devices where id = $1', [id])).rows[0].tracking_token as string;
    await db.query('begin');
    await db.query('set local session_replication_role = replica');
    await db.query(`update devices set status = 'delivered', delivered_at = now() where id = $1`, [id]);
    await db.query('commit');
    const cust = await (await browser.newContext(info.project.use)).newPage();
    await prefs(cust, info);
    await cust.goto(`/#/t/${token}`);
    await expect(cust.getByTestId('rating-box')).toBeVisible();
    await cust.getByRole('radio', { name: '5 من 5' }).click();
    await cust.getByRole('button', { name: 'ابعت التقييم' }).click();
    await expect(cust.getByText('قيّمت الخدمة 5 من 5')).toBeVisible();
    await cust.reload();
    await expect(cust.getByText('قيّمت الخدمة 5 من 5')).toBeVisible();
    await expect(cust.getByTestId('rating-box')).toHaveCount(0);
    await noHorizontalScroll(cust);

    // 3) الخطة والاستخدام
    await page.goto('/#/settings');
    await expect(page.getByTestId('plan-usage')).toContainText('المجانية');
    await expect(page.getByTestId('plan-usage')).toContainText('من 300');

    // 4) لوحة المشرف (صاحب المنصة): بنضيف صاحب المحل ده كمشرف في قاعدة الاختبار
    await db.query(`insert into platform_admins(user_id) select id from auth.users where email = $1`, [ownerEmail]);
    await page.reload();
    await afterSplash(page);
    await page.goto('/#/admin');
    // المشرف بيدوّر باسم المحل (المحلات على صفحات، 50 في المرة)
    await page.getByLabel('دوّر باسم المحل').fill(shopName);
    await expect(page.getByTestId('admin-shop')).toHaveCount(1);
    const row = page.getByTestId('admin-shop').filter({ hasText: shopName });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'إيقاف' }).click();
    await expect(row.getByRole('button', { name: 'تشغيل' })).toBeVisible();
    // الفني بيشوف رسالة الإيقاف، والبيانات محفوظة
    await T.page.reload();
    await expect(T.page.getByRole('heading', { name: 'المحل موقوف مؤقتًا' })).toBeVisible();
    await row.getByRole('button', { name: 'تشغيل' }).click();
    await expect(row.getByRole('button', { name: 'إيقاف' })).toBeVisible();
    await T.page.reload();
    await afterSplash(T.page);
    await expect(T.page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
  } finally {
    await db.end();
  }
});
