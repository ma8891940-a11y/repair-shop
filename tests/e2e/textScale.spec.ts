import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** الكلام اللي خارج عن صندوقه أو اتلف على أكتر من سطر (لازم يفضل سطر واحد كامل) */
const broken = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const all = [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.getClientRects().length);
    if (!all.length) return [`مفيش ${s}`];
    return all.flatMap((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      const rects = [...r.getClientRects()].filter((x) => x.width > 1);
      const box = e.getBoundingClientRect();
      const lines = new Set(rects.map((x) => Math.round(x.top / 6))).size;
      const out = rects.some((x) => x.left < box.left - 0.5 || x.right > box.right + 0.5) || e.scrollWidth > e.clientWidth + 1;
      return out || lines > 1 ? [`${e.textContent!.trim().slice(0, 30)} (${lines} سطر${out ? '، مقصوص' : ''})`] : [];
    });
  }, sel);

// 2.3: الكلام كبر، فالمبالغ والحالات لازم تفضل كاملة على أصغر موبايل، والورق المطبوع بنفس مقاسه
test('المقاسات: المبلغ والحالة كاملين على 360، والورق المطبوع ما طولش', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('scale'));
  const dev = await quickIntake(page, '01012345678', 'عميل المقاسات');
  const id = dev.split('/').pop()!.split('?')[0];
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query('set session_replication_role = replica');
  const { rows } = await db.query('select tracking_token from devices where id = $1', [id]);
  for (const [minor, text] of [[125050, '1,250.50'], [1250050, '12,500.50'], [1234567850, '12,345,678.50']] as const) {
    await db.query('delete from device_costs where device_id = $1', [id]);
    await db.query('insert into device_costs (id, shop_id, device_id, estimated_cost) select gen_random_uuid(), shop_id, id, $2 from devices where id = $1', [id, minor]);
    for (const width of [360, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(dev);
      await page.reload();
      await expect(page.getByTestId('device-due')).toHaveText(text);
      expect.soft(await broken(page, '[data-testid=device-estimate], [data-testid=device-due]'), `${text} على ${width}`).toEqual([]);
      expect.soft(await broken(page, '[role=radiogroup] > [role=radio].text-2xs'), `الفحص السريع على ${width}`).toEqual([]);
    }
  }
  // الورق: ارتفاع السطر ثابت (22.4) ومش مربوط بمقاس كلام الشاشات
  await page.goto(`/#/print/receipt/${id}`);
  await expect(page.locator('article').first()).toHaveCSS('line-height', '22.4px');
  expect(await page.locator('article').first().evaluate((e) => {
    const x = document.createElement('p');
    x.className = 'text-xs';
    e.append(x);
    const c = getComputedStyle(x);
    const v = [c.fontSize, c.lineHeight];
    x.remove();
    return v;
  })).toEqual(['12px', '17.6px']);
  // فلتر الفترة في الوضع المالي: كل اسم سطر واحد جوه زراره
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('/#/finance');
  await expect(page.getByRole('radiogroup').first()).toBeVisible();
  expect.soft(await broken(page, '[role=radiogroup] > [role=radio]'), 'فلتر الفترة على 360').toEqual([]);
  // وخانتين التاريخ جوه الشاشة. المقارنة بالرقم نفسه: innerWidth على الموبايل بيكبر مع الصفحة فبيخبّي العيب
  await page.getByRole('radio', { name: 'من تاريخ لتاريخ' }).click();
  await expect(page.locator('input[type=date]')).toHaveCount(2);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), 'الصفحة بخانتين التاريخ على 360').toBeLessThanOrEqual(360);
  // لوحة التحكم: اسم الحالة كامل في توزيع الأجهزة (كان مقصوص على الكمبيوتر)
  for (const width of [360, 1280, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#/');
    const names = page.locator('li > a[href*="/devices?status="] > span:nth-child(2)');
    await expect(names.first()).toBeVisible();
    expect.soft(await names.evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), `أسماء الحالات على ${width}`).toEqual([]);
  }
  // صفحة العميل: أطول حالة جنب رقم الطلب
  // ومعاها أطول بادئة فرع مسموحة (4 حروف): الرقم لازم يفضل سطر واحد كامل
  await db.query(`update devices set status = 'awaiting_approval', order_no = 'MAAD-2026-0001' where id = $1`, [id]);
  // والمبلغ اللي العميل بيشوفه كامل، مهما كبر
  for (const minor of [1250050, 1234567850]) {
    await db.query('update device_costs set estimated_cost = $2 where device_id = $1', [id, minor]);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/#/t/${rows[0].tracking_token}`);
      await page.reload();
      await expect(page.getByTestId('track-estimated')).toContainText((minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }));
      expect.soft(await broken(page, '[data-testid^=track-] dd'), `مبلغ التتبع ${minor} على ${width}`).toEqual([]);
    }
  }
  await db.end();
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/#/t/${rows[0].tracking_token}`);
    await page.reload();
    await expect(page.locator('[data-status=awaiting_approval]')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('MAAD-2026-0001');
    expect.soft(await broken(page, 'h1'), `رقم الطلب على ${width}`).toEqual([]);
    const over = await page.locator('[data-status=awaiting_approval]').evaluate((e) => {
      const c = e.closest('.glass')!.getBoundingClientRect();
      const b = e.getBoundingClientRect();
      return Math.max(c.left - b.left, b.right - c.right);
    });
    expect.soft(over, `الحالة جوه الكارت على ${width}`).toBeLessThan(-8);
    const num = await page.locator('h1').evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      const c = e.closest('.glass')!.getBoundingClientRect();
      const b = r.getBoundingClientRect();
      return Math.max(c.left - b.left, b.right - c.right);
    });
    expect.soft(num, `رقم الطلب جوه الكارت على ${width}`).toBeLessThan(-8);
  }
});

// شبكة من غير أعمدة كانت بتكبر على قد أطول كلمة، فالصفحة تبقى أعرض من الموبايل والزراير تهرب
test('اسم عميل طويل ما يوسّعش الصفحة: الاستلام والوضع المالي على 360 و412', async ({ page }, info) => {
  const LONG = 'عبدالرحمن محمد عبدالعزيز السيد أبوالمعاطي الشرقاوي الكبير';
  await prefs(page, info);
  await registerShop(page, uniq('long'));
  await page.route('**/rest/v1/rpc/financial_position*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), top_customers: [{ id: '00000000-0000-4000-8000-000000000001', name: LONG, balance: 1234567850 }] } });
  });
  for (const width of [360, 412]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/intake');
    await page.reload();
    await page.locator('#intake-phone').fill('01012345679');
    await page.getByLabel('اسم العميل').fill(LONG);
    await expect(page.locator('aside dd', { hasText: LONG })).toBeVisible();
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `الاستلام على ${width}`).toBeLessThanOrEqual(width);
    await page.goto('/#/finance');
    await expect(page.getByText(LONG)).toBeVisible();
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `الوضع المالي على ${width}`).toBeLessThanOrEqual(width);
  }
});
