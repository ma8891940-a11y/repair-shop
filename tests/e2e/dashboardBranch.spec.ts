import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { activateInvite, afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const ALL = 'كل الفروع';

// جوالك: جهاز متأخر (تحت الصيانة من 10 أيام). المعادي: جهاز جاهز. وجهاز اتحوّل من جوالك للمعادي بيتحسب على المعادي من أول ما يتبعت
// منقول: جاهز من 11 يوم واتبعت من جوالك للمعادي، فمكانه في متابعة المعادي بس. قديم: جاهز في جوالك من 16 يوم، فأرقام كل فرع غير أرقام "كل الفروع". follow = لوحة "جاهزة من 10 أيام أو أكتر"
const WANT = {
  [MAIN]: { cards: [1, 1, 1, 1], late: ['متأخر'], ready: ['قديم'], follow: ['قديم'] },
  [MAADI]: { cards: [3, 1, 2, 0], late: [], ready: ['جاهز', 'منقول'], follow: ['منقول'] },
  [ALL]: { cards: [4, 2, 3, 1], late: ['متأخر'], ready: ['جاهز', 'منقول', 'قديم'], follow: ['قديم', 'منقول'] },
};

const label = (x: string) => ['منقول', 'قديم', 'متأخر', 'جاهز', 'متحوّل'].find((m) => x.includes(m)) ?? x;

/** [أجهزة اليوم، تحت الصيانة، جاهزة، متأخرة] والقايمتين ولوحة المتابعة */
async function read(p: Page) {
  const cards = await Promise.all(['أجهزة اليوم', 'تحت الصيانة', 'جاهزة للاستلام', 'متأخرة'].map((x) => p.locator(`a[aria-label^="${x}: "]`).getAttribute('aria-label', { timeout: 3000 }).catch(() => null).then((v) => Number(v?.split(': ')[1] || NaN))));
  const list = async (title: string) => (await p.getByRole('heading', { name: title }).locator('xpath=../../..').locator('ul a').allInnerTexts()).map(label);
  // فاضية فعلًا، مش لسه بتحمّل
  const empty = await p.getByText('مفيش أجهزة جاهزة من أكتر من 10 أيام.').isVisible();
  const follow = empty ? [] : (await p.getByTestId('follow-list').locator('li').allInnerTexts()).map(label);
  return { cards, late: await list('متأخرة — الأقدم الأول'), ready: await list('جاهزة ومستنية العميل'), follow: empty || follow.length ? follow : null };
}

/** [أجهزة دخلت، جاهزة] من رسالة ملخص اليوم اللي بتتبعت على واتساب */
async function summary(p: Page) {
  await p.evaluate(() => {
    const w = window as unknown as { __wa: string | null };
    w.__wa = null;
    window.open = ((u: string) => ((w.__wa = u), null)) as typeof window.open;
  });
  await p.getByRole('button', { name: 'ملخص اليوم' }).click();
  const url = await p.waitForFunction(() => (window as unknown as { __wa: string | null }).__wa, null, { timeout: 15_000 }).then((h) => h.jsonValue());
  const text = decodeURIComponent(url!.split('text=')[1]);
  return ['أجهزة دخلت', 'جاهزة ومستنية'].map((x) => Number(text.match(new RegExp(`${x}: (\\d+)`))?.[1] ?? NaN));
}

test('لوحة التحكم: كروت الأجهزة والقايمتين ولوحة المتابعة وملخص واتساب للفرع المختار، والجهاز المتحوّل على الفرع المستلم، من غير تحميل الصفحة', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const mobile = info.project.name.startsWith('mobile');
  await prefs(page, info);
  const email = uniq('dashbr');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const one = async (sql: string, params: unknown[] = []) => Object.values((await db.query(sql, params)).rows[0])[0] as string;
  const shop = await one('select shop_id from profiles where email = $1', [email]);
  const b: Record<string, string> = {};
  for (const n of [MAIN, MAADI]) b[n] = await one('select id from branches where shop_id = $1 and name = $2', [shop, n]);
  const act = async (branch: string) => {
    await db.query(`select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) from profiles where email = $1`, [email]);
    await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-branch-id': branch })]);
  };
  const cust = randomUUID();
  // تجهيز مباشر: الإثبات (0107) مش موضوع الاختبار ده
  await db.query(`set app.no_proof = 'on'`);
  await act(b[MAIN]);
  await db.query(`insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل تجريبي', '01055556677')`, [cust, shop]);
  const dev: Record<string, string> = {};
  for (const [model, branch] of [['متأخر', MAIN], ['جاهز', MAADI], ['متحوّل', MAIN], ['منقول', MAIN], ['قديم', MAIN]] as const) {
    dev[model] = randomUUID();
    await act(b[branch]);
    await db.query(`insert into devices(id, shop_id, customer_id, brand, model, issue, branch_id) values ($1, $2, $3, 'Samsung', $4, 'شاشة', $5)`, [dev[model], shop, cust, model, b[branch]]);
  }
  for (const m of ['جاهز', 'منقول', 'قديم']) for (const s of ['inspecting', 'in_repair', 'repaired', 'ready']) await db.query(`update devices set status = $2 where id = $1`, [dev[m], s]);
  // تاريخ الاستلام مقفول في القاعدة، فالجهاز المتأخر بيتظبط والقواعد واقفة
  await db.query('begin');
  await db.query('alter table devices disable trigger user');
  await db.query(`update devices set received_at = now() - interval '10 days' where id = $1`, [dev['متأخر']]);
  await db.query('alter table devices enable trigger user');
  // وسجل الحالات كمان ما بيتعدلش: "منقول" بقى جاهز من 11 يوم، و"قديم" من 16
  await db.query('alter table status_log disable trigger user');
  for (const [m, days] of [['منقول', 11], ['قديم', 16]] as const) await db.query(`update status_log set created_at = now() - make_interval(days => $2) where device_id = $1`, [dev[m], days]);
  await db.query('alter table status_log enable trigger user');
  await db.query('commit');
  await act(b[MAIN]);
  for (const m of ['متحوّل', 'منقول']) await db.query('select send_device($1, $2)', [dev[m], b[MAADI]]);

  // موظف بفرع واحد (من غير مبدّل فروع): الجهاز اللي اتبعت بيختفي من عنده هو كمان
  const staff = uniq('dashbr-s');
  await db.query(
    `insert into staff_invites(shop_id, email, full_name, role, role_ids, branch_ids) values ($1, $2, 'موظف جوالك', 'reception', array(select id from roles where shop_id = $1 and preset = 'branch_manager'), $3)`,
    [shop, staff, [b[MAIN]]],
  );
  const S = await activateInvite(browser, info, staff);
  await expect(S.page.getByTestId('branch-switcher')).toHaveCount(0);
  await expect.soft.poll(() => read(S.page), { message: 'موظف جوالك', timeout: 10_000 }).toEqual(WANT[MAIN]);
  await S.ctx.close();

  // محاكاة الموبايل بتصغّر الصورة، فالقراءة والتصوير في صفحة عادية بنفس العرض
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: false, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await prefs(p, info);
  await p.goto('/#/');
  await afterSplash(p);
  // علامة على الصفحة: لو اتحمّلت من جديد بتضيع
  await p.evaluate(() => ((window as unknown as { __same: boolean }).__same = true));
  // من غير نت: فرع ما اتفتحش على الجهاز ده بيقول مفيش نسخة (قرار صاحب المشروع 2026-12-27)، مش أرقام فرع تاني ولا رسالة خطأ
  await expect.poll(async () => (await read(p)).cards.some(Number.isNaN), { timeout: 15_000 }).toBe(false);
  await p.waitForTimeout(1000);
  await ctx.setOffline(true);
  await p.getByTestId('branch-switcher').selectOption({ label: MAADI });
  // مكتبة Supabase بتعيد الطلب 3 مرات (7 ثواني) قبل ما تقول فشل
  await expect(p.getByTestId('no-saved')).toContainText(MAADI, { timeout: 20_000 });
  await ctx.setOffline(false);
  await p.goto('/#/devices');
  await p.goto('/#/');
  const check = async (when: string) => {
    for (const [branch, key] of [[MAIN, 'main'], [MAADI, 'maadi'], [ALL, 'all']] as const) {
      await p.getByTestId('branch-switcher').selectOption({ label: branch });
      await expect.soft.poll(() => read(p), { message: `${when}: ${branch}`, timeout: 10_000 }).toEqual(WANT[branch]);
      // الرقم اللي بيخرج على واتساب = الرقم اللي على الكارت
      expect.soft(await summary(p), `${when}: ملخص ${branch}`).toEqual([WANT[branch].cards[0], WANT[branch].cards[2]]);
      // خط "جاهزة" لآخر 14 يوم: جوالك مفيهوش جهاز بقى جاهز فيهم، فالخط مستوي
      const ys = await p.locator('a[aria-label^="جاهزة للاستلام: "] svg path[stroke]').getAttribute('d').then((d) => new Set([...d!.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => m[1])).size);
      expect.soft(ys > 1, `${when}: خط ${branch}`).toBe(branch !== MAIN);
      if (when === 'في الطريق')
        for (const width of mobile ? [360, 390] : [1280]) {
          await p.setViewportSize({ width, height: 900 });
          await p.waitForTimeout(700);
          await p.screenshot({ path: `test-results/screens/${info.project.name}-dashbr-${key}-${width}.png`, animations: 'disabled', fullPage: true });
        }
    }
  };
  await check('في الطريق');
  // بعد ما المعادي يستلمه: نفس الأرقام
  await act(b[MAADI]);
  for (const m of ['متحوّل', 'منقول']) await db.query('select receive_device($1)', [dev[m]]);
  await db.end();
  await check('بعد الاستلام');
  // كل الفروع اتفتحت والنت شغال: من غير نت كل فرع بنسخته هو
  await ctx.setOffline(true);
  for (const branch of [MAADI, MAIN, ALL] as const) {
    await p.getByTestId('branch-switcher').selectOption({ label: branch });
    // لوحة المتابعة لسه مالهاش نسخة محفوظة، فمش جزء من المقارنة هنا
    const { cards, late, ready } = WANT[branch];
    await expect.soft.poll(() => read(p), { message: `من غير نت: ${branch}`, timeout: 20_000 }).toMatchObject({ cards, late, ready });
  }
  expect(await p.evaluate(() => (window as unknown as { __same?: boolean }).__same)).toBe(true);
  await ctx.close();
});
