import { expect, test } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const PAST = 5;
const cairoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const plain = (x: string) => x.replace(/[\u2066-\u2069]/g, '');

// نفس أرقام المحل التجريبي: يوم 13/12 جوالك باع 800 ورجّع 300، والمعادي باع 300، والنهارده كله على جوالك
test('تقرير اليوم: الإيرادات والمصروفات للفرع المختار بس، ومجموع الأيام = الأرباح والخسائر', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  await prefs(page, info);
  await page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  // بنمسك اللي بيتطبع فعلًا، مش اللي على الشاشة بس
  const catchPrint = () => {
    window.print = () => {
      (window as unknown as { printed?: string }).printed = document.querySelector('article')!.innerText;
    };
  };
  await page.addInitScript(catchPrint);
  const email = uniq('daybr');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const shop = (await db.query('select shop_id from profiles where email = $1', [email])).rows[0].shop_id as string;
  /** قيد متوازن: [نوع الحساب، المبلغ بالقروش (موجب = مدين)] */
  const post = async (branch: string, source: string, lines: [string, number][], daysAgo = 0) => {
    await db.query('begin');
    const br = (await db.query('select id from branches where shop_id = $1 and name = $2', [shop, branch])).rows[0].id;
    const e = (
      await db.query(`insert into journal_entries (shop_id, branch_id, source_type, occurred_at) values ($1, $2, $3, now() - make_interval(days => $4)) returning id`, [shop, br, source, daysAgo])
    ).rows[0].id;
    for (const [kind, n] of lines) {
      const r = await db.query(
        `insert into journal_lines (shop_id, entry_id, account_id, debit, credit)
         select $1, $2, a.id, greatest($4::bigint, 0), greatest(-$4::bigint, 0) from accounts a
          where a.shop_id = $1 and a.kind = $3 and (a.kind <> 'cash' or (a.method = 'cash' and a.branch_id = $5)) order by a.code nulls last limit 1`,
        [shop, e, kind, n, br],
      );
      expect(r.rowCount, kind).toBe(1);
    }
    await db.query('commit');
  };
  await post(MAIN, 'capital', [['cash', 1000000], ['capital', -1000000]], 41);
  for (const n of [25000, 10000, 15000, 30000]) await post(MAIN, 'sale', [['cash', n], ['revenue', -n]], PAST);
  for (let i = 0; i < 2; i++) await post(MAIN, 'sale_return', [['revenue', 15000], ['cash', -15000]], PAST);
  for (let i = 0; i < 2; i++) await post(MAADI, 'sale', [['cash', 15000], ['revenue', -15000]], PAST);
  await post(MAIN, 'sale', [['cash', 15000], ['revenue', -15000]], 3);
  await post(MAIN, 'sale', [['cash', 393225], ['revenue', -393225]]);
  await post(MAIN, 'expense', [['expense', 27917], ['cash', -27917]]);

  // موظف فرعه المعادي بس: مفيش مبدّل فروع عنده، والورقة لازم تقول فرعه
  const staff = uniq('daybr-staff');
  // الدعوة والصلاحية باسم صاحب المحل
  await db.query(`select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false) from profiles where email = $1`, [email]);
  await db.query(
    `insert into staff_invites(shop_id, email, full_name, role, branch_ids) select $1, $2, 'موظف المعادي', 'reception', array[id] from branches where shop_id = $1 and name = $3`,
    [shop, staff, MAADI],
  );
  const S = await activateInvite(browser, info, staff);
  await db.query(`insert into staff_overrides(shop_id, profile_id, section, op, allow) select $1, id, 'finance', 'view', true from profiles where email = $2`, [shop, staff]);
  await S.page.addInitScript(catchPrint);
  // التحميل الأول عشان الصلاحية الجديدة توصل (LESSONS 19)
  await S.page.reload();
  await afterSplash(S.page);
  await S.page.goto(`/#/print/day/${cairoDay(PAST)}`);
  await S.page.waitForFunction(() => !!(window as unknown as { printed?: string }).printed);
  const mine = plain(await S.page.evaluate(() => (window as unknown as { printed: string }).printed));
  expect.soft(mine).toContain(`تقرير اليوم · ${MAADI}`);
  expect.soft(/الإجمالي\s+(-?[\d,.]+)/.exec(mine)![1], 'الموظف').toBe('300');
  await S.ctx.close();
  await db.end();

  const open = async (hash: string) => {
    await page.goto(hash);
    await page.reload();
    await afterSplash(page);
  };
  const branch = async (label: string) => {
    await open('/#/finance');
    await page.getByTestId('branch-switcher').selectOption({ label });
  };
  /** أرقام الورقة المطبوعة: إجمالي الإيرادات والمصروفات، والربح */
  let title = '';
  const report = async (daysAgo: number, shot?: string) => {
    await open(`/#/print/day/${cairoDay(daysAgo)}`);
    await page.waitForFunction(() => !!(window as unknown as { printed?: string }).printed);
    const text = plain(await page.evaluate(() => (window as unknown as { printed: string }).printed));
    if (shot) await page.screenshot({ path: `test-results/screens/${info.project.name}-day-${shot}.png`, fullPage: true });
    const [revenue, expenses] = [...text.matchAll(/الإجمالي\s+(-?[\d,.]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
    const profit = Number(/صافي الربح\s+(-?[\d,.]+)/.exec(text)![1].replace(/,/g, ''));
    const got = { revenue, expenses, profit, maadi: text.includes(`كاش · ${MAADI}`) };
    title = text.split('\n').find((l) => /تقرير اليوم|Daily report/.test(l))?.trim() ?? '';
    console.log('DAY', daysAgo, title, JSON.stringify(got));
    return got;
  };
  const range = `p=custom&from=${cairoDay(PAST)}&to=${cairoDay(0)}`;
  /** تفاصيل كارت صافي الربح: لازم تطابق الكارت نفسه */
  const sheet = async (want: string, shot: string) => {
    await open(`/#/finance?${range}`);
    await expect(page.getByTestId('kpi-profit')).toContainText(want);
    await page.getByTestId('kpi-profit').click();
    await expect(page.getByTestId('kpi-rows')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-day-sheet-${shot}.png`, animations: 'disabled' });
    console.log('SHEET', shot, plain(await page.getByTestId('kpi-total').innerText()));
    expect.soft(plain(await page.getByTestId('kpi-total').innerText()), shot).toContain(want);
  };

  await branch(MAADI);
  expect.soft(await report(PAST, 'past-maadi')).toEqual({ revenue: 300, expenses: 0, profit: 300, maadi: true });
  expect.soft(title).toBe(`تقرير اليوم · ${MAADI}`);
  expect.soft((await report(0)).revenue).toBe(0);
  await sheet('300', 'maadi');

  await branch('كل الفروع');
  expect.soft(await report(PAST, 'past-all')).toEqual({ revenue: 800, expenses: 0, profit: 800, maadi: true });
  expect.soft(title).toBe('تقرير اليوم · كل الفروع');

  await branch(MAIN);
  expect.soft(await report(PAST, 'past-main')).toEqual({ revenue: 500, expenses: 0, profit: 500, maadi: false });
  expect.soft(title).toBe(`تقرير اليوم · ${MAIN}`);
  const today = await report(0, 'today-main');
  expect.soft({ ...today, maadi: null }).toEqual({ revenue: 3932.25, expenses: 279.17, profit: 3653.08, maadi: null });
  let sum = 0;
  for (let n = PAST; n >= 0; n--) sum += Math.round((await report(n)).revenue * 100);
  console.log('SUM', sum / 100);
  await open(`/#/finance/pl?${range}`);
  await expect(page.getByTestId('pl-profit')).toContainText('4,303.08');
  await expect(page.getByText('4,582.25').first()).toBeVisible();
  expect.soft(sum).toBe(458225);
  await sheet('4,303.08', 'main');

  // جهاز من غير نسخة محفوظة للفروع: لو تحميلها فشل ما يطبعش، ولو اتأخر يستنى ويطبع أرقام الفرع
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL });
  const p2 = await ctx.newPage();
  await prefs(p2, info);
  await p2.addInitScript(catchPrint);
  await p2.route('**/rest/v1/branches*', (r) => r.abort());
  // قبل 1.8 الأرقام كانت بتتطلب من غير فرع. دلوقتي ولا طلب بيخرج قبل ما الفروع تتعرف
  const early: string[] = [];
  p2.on('request', (r) => r.url().includes('/rpc/day_cash_report') && early.push(r.url()));
  await p2.goto(`/#/print/day/${cairoDay(PAST)}`);
  await expect(p2.getByTestId('branches-wait').getByText('الفروع ما اتحمّلتش')).toBeVisible({ timeout: 20_000 });
  await p2.waitForTimeout(3000);
  expect.soft(await p2.evaluate(() => (window as unknown as { printed?: string }).printed ?? null), 'الفروع فشلت').toBeNull();
  expect(early).toEqual([]);
  await p2.unroute('**/rest/v1/branches*');
  await p2.route('**/rest/v1/branches*', async (r) => {
    await new Promise((ok) => setTimeout(ok, 2500));
    await r.continue();
  });
  await p2.reload();
  await p2.waitForFunction(() => !!(window as unknown as { printed?: string }).printed);
  const late = plain(await p2.evaluate(() => (window as unknown as { printed: string }).printed));
  console.log('LATE', late.includes(MAADI), /الإجمالي\s+(-?[\d,.]+)/.exec(late)![1]);
  expect.soft(/الإجمالي\s+(-?[\d,.]+)/.exec(late)![1], 'الفروع اتأخرت').toBe('500');
  await ctx.close();

  // الإنجليزي: نفس العنوان
  const english = async () => {
    await open(`/#/print/day/${cairoDay(PAST)}`);
    const h = page.getByTestId('shop-header-color');
    await expect(h).toContainText('Daily report');
    return plain(await h.innerText());
  };
  await page.evaluate(() => localStorage.setItem('lang', 'en'));
  expect.soft(await english()).toContain(`Daily report · ${MAIN}`);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-day-en-main.png`, fullPage: true });
  await open('/#/finance');
  await page.getByTestId('branch-switcher').selectOption('all');
  expect.soft(await english()).toContain('Daily report · All branches');
});
