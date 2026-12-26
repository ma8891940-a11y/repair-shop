import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// 0105: صفحة التتبع بالرمز بس: حالة الجهاز وتواريخها، والإجمالي والمدفوع والمتبقي للجهاز ده، ومن غير أي بيانات للعميل
test('صفحة التتبع: الرمز بيعرض الحالة وتواريخها والفلوس من غير بيانات العميل، ومن غير رمز صح مفيش أي حاجة', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const mobile = (page.viewportSize()?.width ?? 1440) < 700;
  await prefs(page, info);
  const email = uniq('track');
  await registerShop(page, email, 'محل الرمز');
  const phone = `012${String(Date.now()).slice(-8)}`;
  const name = 'هالة عبد السلام';
  const hash = await quickIntake(page, phone, name);
  const device = hash.split('/devices/')[1];

  // تغيير الحالة مرتين من الشاشة
  for (const s of ['جاري الفحص', 'جاري الصيانة']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.getByRole('button', { name: s, exact: true })).toHaveCount(0);
  }

  // تكلفة نهائية 850 ودفعة 300، باسم صاحب المحل وبنفس دالة الدفع (على قاعدة الاختبار المؤقتة)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  let token = '';
  let order = '';
  try {
    const o = (await db.query(`select id, shop_id from profiles where email = $1`, [email])).rows[0];
    const dv = (await db.query(`select tracking_token, order_no, customer_id, branch_id from devices where id = $1`, [device])).rows[0];
    token = dv.tracking_token;
    order = dv.order_no;
    const cash = (await db.query(`select id from accounts where shop_id = $1 and code = 'cash_cash'`, [o.shop_id])).rows[0].id;
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: o.id, role: 'authenticated' })]);
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-branch-id': dv.branch_id })]);
    await db.query('set local role authenticated');
    await db.query(`insert into device_costs(id, shop_id, device_id, final_cost) values (gen_random_uuid(), $1, $2, 85000) on conflict (device_id) do update set final_cost = 85000`, [o.shop_id, device]);
    await db.query(`select record_payment(gen_random_uuid(), $1, $2, 30000, $3)`, [dv.customer_id, cash, device]);
    await db.query('commit');
  } finally {
    await db.end();
  }

  const shot = async (p: Page, what: string) => {
    await p.waitForTimeout(700); // حركة شريط التقدم تخلص
    await p.screenshot({ path: `test-results/screens/${info.project.name}-track-${what}.png`, fullPage: true });
  };
  const visitor = async (lang: 'ar' | 'en') => {
    // زائر من غير دخول: 390 على الموبايل، والمقاس العادي على الكمبيوتر
    const ctx = await browser.newContext({ ...info.project.use, storageState: undefined, ...(mobile ? { viewport: { width: 390, height: 844 } } : {}) });
    const p = await ctx.newPage();
    await prefs(p, info, { lang });
    return { ctx, p };
  };

  for (const lang of ['ar', 'en'] as const) {
    const { ctx, p } = await visitor(lang);
    const res = p.waitForResponse((r) => r.url().includes('/rpc/get_tracking'));
    await p.goto(`/#/t/${token}`);
    const body = await (await res).text();
    await expect(p.getByText('A35')).toBeVisible();
    await expect(p.getByTestId('track-total')).toContainText('850');
    await expect(p.getByTestId('track-paid')).toContainText('300');
    await expect(p.getByTestId('track-due')).toContainText('550');
    await expect(p.getByTestId('track-estimated')).toHaveCount(0);
    const rows = p.getByTestId('track-history').locator('li');
    await expect(rows).toHaveCount(3);
    expect(await rows.evaluateAll((l) => l.map((x) => x.getAttribute('data-status')))).toEqual(['in_repair', 'inspecting', 'received']);
    for (const i of [0, 1, 2]) await expect(rows.nth(i).locator('time')).toContainText(String(new Date().getFullYear()));
    await expect(rows.nth(0)).toContainText(lang === 'ar' ? 'جاري الصيانة' : 'repair', { ignoreCase: true });
    // لا في الصفحة ولا في رد السيرفر نفسه
    const text = await p.locator('body').innerText();
    for (const secret of [name, 'هالة', phone, phone.slice(1), 'شاشة مكسورة']) {
      expect(text).not.toContain(secret);
      expect(body).not.toContain(secret);
    }
    await noHorizontalScroll(p);
    await shot(p, lang);

    // رمز غلط، أو مش شكل رمز، أو فاضي: نفس الكلام بالظبط، ومفيش أي بيانات (وبنفس التبويب بعد جهاز مفتوح)
    const bad: string[] = [];
    for (const t of ['0'.repeat(24), 'abc', '%20']) {
      // رد الرمز ده نفسه الأول، عشان رسالة الرمز اللي قبله ما تتحسبش
      const [r] = await Promise.all([p.waitForResponse((x) => x.url().includes('/rpc/get_tracking')), p.goto(`/#/t/${t}`)]);
      expect(await r.json()).toEqual([]);
      await expect(p.getByTestId('track-not-found')).toBeVisible();
      await expect(p.getByText('A35')).toHaveCount(0);
      await expect(p.getByText(order)).toHaveCount(0);
      bad.push(await p.locator('body').innerText());
    }
    expect(new Set(bad).size).toBe(1);
    expect(bad[0]).toContain(lang === 'ar' ? 'الرابط مش صالح' : "This link isn't valid");
    await noHorizontalScroll(p);
    await shot(p, `${lang}-wrong`);

    // من غير رمز، والرابط القديم برقم الطلب وآخر 4 أرقام: كلام محايد من غير أي خانات
    for (const u of ['/#/t', `/#/t?order=${order}&last4=${phone.slice(-4)}`]) {
      await p.goto(u);
      await expect(p.getByTestId('track-no-token')).toBeVisible();
      await expect(p.locator('input, form')).toHaveCount(0);
      await expect(p.getByText('A35')).toHaveCount(0);
    }
    await noHorizontalScroll(p);
    await shot(p, `${lang}-no-token`);
    await ctx.close();
  }

  // البرنامج نفسه لسه مفتوح لصاحب المحل عادي
  await page.goto(hash);
  await afterSplash(page);
  await expect(page.getByText('A35').first()).toBeVisible();
});
