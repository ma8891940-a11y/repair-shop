import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const TITLE = 'تذكيرات التسويق';

// مدير التسويق: قايمة العملاء الموافقين، والإرسال بقالب المحل، والتسجيل، ومفيش طريق لأي شاشة تانية
test('مدير التسويق: القايمة ← واتساب ← العميل بيختفي ← الروابط التانية بترجعه', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await registerShop(page, uniq('mkt-o'), 'محل التذكيرات');
  const devId = (await quickIntake(page, '01055554444', 'عميل التذكير')).split('/').pop()!;
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    await db.query('begin');
    await db.query('set local session_replication_role = replica');
    const row = (await db.query(`update devices set status = 'delivered', delivered_at = now() - interval '200 days' where id = $1 returning shop_id, customer_id`, [devId])).rows[0];
    await db.query(`update customers set marketing_ok = true where id = $1`, [row.customer_id]);
    await db.query(`insert into message_templates(id, shop_id, key, body) values (gen_random_uuid(), $1, 'marketing', E'قالب المحل يا {name}\\nتابع جهازك: {link}')`, [row.shop_id]);
    await db.query('commit');

    // صاحب المحل: نفس اللوحة في لوحة التحكم برابط لملف العميل، وكل القوالب
    await page.goto('/#/');
    const own = page.getByTestId('marketing-due');
    await expect(own.getByRole('link')).toContainText('عميل التذكير');
    await own.getByRole('button', { name: 'ابعت تذكير' }).click();
    await expect(page.getByRole('dialog').locator('select option')).toHaveCount(8);
    await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue(/تابع جهازك:\nhttp.*#\/t\//);
    await page.keyboard.press('Escape');

    await page.goto('/#/users');
    const em = uniq('mkt');
    await page.getByLabel('الاسم').fill('مسوق');
    await page.getByLabel('الإيميل').fill(em);
    await page.getByLabel('الدور').selectOption('marketing');
    await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: em })).toBeVisible();
    const M = await activateInvite(browser, info, em, TITLE);
    const m = M.page;
    const crashes: string[] = [];
    m.on('pageerror', (e) => crashes.push(e.message));
    const panel = m.getByTestId('marketing-due');
    await expect(panel).toContainText('عميل التذكير');
    // من غير رابط لملف العميل
    await expect(panel.getByRole('link')).toHaveCount(0);

    // صور للمراجعة: 360 و390 و1280 (من غير محاكاة الموبايل، عشان الصورة بعرضها الحقيقي)
    const ctx = await browser.newContext({ storageState: await M.ctx.storageState(), baseURL: info.project.use.baseURL, viewport: { width: 1280, height: 900 }, isMobile: false, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await prefs(p, info);
    const shot = (n: string) => p.screenshot({ path: `test-results/screens/${info.project.name}-marketing-${n}.png`, animations: 'disabled' });
    for (const width of [360, 390, 1280]) {
      await p.setViewportSize({ width, height: 900 });
      await p.goto('about:blank');
      await p.goto('/#/marketing');
      await afterSplash(p);
      await expect(p.getByTestId('marketing-due')).toContainText('عميل التذكير');
      await noHorizontalScroll(p);
      await p.waitForTimeout(1000);
      await shot(`list-${width}`);
      const nav = p.getByTestId(width < 768 ? 'more-nav' : 'side-nav');
      if (width < 768) {
        await p.getByRole('button', { name: 'المزيد' }).click();
        await expect(nav).toBeVisible();
      }
      // كل المجموعات مفتوحة، عشان بند مستخبي ما يعديش
      const closed = nav.locator('button[aria-expanded="false"]');
      while (await closed.count()) await closed.first().click();
      await p.waitForTimeout(500);
      await expect(nav.getByRole('link')).toHaveText([TITLE, 'الإعدادات']);
      await shot(`nav-${width}`);
      if (width < 768) await p.keyboard.press('Escape');
      await p.getByRole('button', { name: 'ابعت تذكير' }).click();
      await expect(p.getByRole('dialog')).toContainText('عميل التذكير');
      await p.waitForTimeout(500);
      await shot(`dialog-${width}`);
      await p.keyboard.press('Escape');
    }
    await ctx.close();

    // الإرسال: نص قالب المحل (سطر الرابط الفاضي مش موجود)، وقالب التسويق بس في القايمة، وضغطتين ورا بعض بيتسجلوا مرة واحدة
    await M.ctx.route(/wa\.me|whatsapp/, (r) => r.fulfill({ body: 'ok' }));
    await m.getByRole('button', { name: 'ابعت تذكير' }).click();
    await expect(m.getByRole('dialog').locator('select option')).toHaveText(['تذكير تسويقي']);
    await expect(m.getByRole('dialog').getByRole('textbox')).toHaveValue('قالب المحل يا عميل');
    await m.getByRole('button', { name: 'افتح واتساب' }).dblclick();
    await expect(panel).toContainText('مفيش عملاء عليهم تذكير دلوقتي');
    const logged = (await db.query(`select l.body, l.template_key, p.role::text from message_log l join profiles p on p.id = l.sent_by where l.device_id = $1`, [devId])).rows;
    expect(logged).toEqual([{ body: 'قالب المحل يا عميل', template_key: 'marketing', role: 'marketing' }]);
    await m.reload();
    await afterSplash(m);
    await expect(panel).toContainText('مفيش عملاء عليهم تذكير دلوقتي');

    for (const path of ['', 'devices', 'customers', 'finance', 'inventory', 'users', 'audit']) await landsBack(m, path);
    expect(crashes).toEqual([]);
    await M.ctx.close();
  } finally {
    await db.end();
  }
});

async function landsBack(m: Page, path: string) {
  await m.goto('about:blank');
  await m.goto(`/#/${path}`);
  await afterSplash(m);
  await expect(m, path).toHaveURL(/#\/marketing$/);
  await expect(m.getByRole('heading', { name: TITLE }), path).toBeVisible();
  await expect(m.getByTestId('app-error'), path).toHaveCount(0);
}
