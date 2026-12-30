import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';

// نفس أرقام ديسمبر في المحل التجريبي، متحسبة باليد:
// شغل الشهر: إيراد 8,982.25 + 600 = 9,582.25، وتكلفة 1,892.49 + 400 = 2,292.49، ومصروف 135
// عكس قيد من الشهر اللي فات: إيراد 7,760 وتكلفة 2,684
// الشهر: 9,582.25 − 7,760 = 1,822.25، و2,292.49 − 2,684 = −391.51، والربح 1,822.25 + 391.51 − 135 = 2,078.76 (114%)
test('التحليلات: فترة فيها عكس قيود من قبلها بتتعلّم، وهامشها مش نقطة قوة، والأرقام زي ما هي', async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const size = info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  await prefs(page, info);
  await page.setViewportSize(size);
  const email = uniq('crossperiod');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const { id: uid, shop_id: shop } = (await db.query('select id, shop_id from profiles where email = $1', [email])).rows[0];
  const acc = async (code: string) => (await db.query('select id from accounts where shop_id = $1 and code = $2', [shop, code])).rows[0].id as string;
  const [revenue, cogs, inventory, rent] = [await acc('rev_repair'), await acc('cogs'), await acc('inventory'), await acc('exp_rent')];
  const start = `(date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')`;
  /** قيد بيع (أو عكسه): كاش ← إيراد، وتكلفة ← مخزون، ومصروف ← كاش. بالقروش */
  const post = async (branch: string, at: string, rev: number, cost: number, exp = 0, reverses: string | null = null) => {
    const b = (await db.query('select id from branches where shop_id = $1 and name = $2', [shop, branch])).rows[0].id;
    const cash = (await db.query(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b])).rows[0].id;
    await db.query('begin');
    const e = (await db.query(`insert into journal_entries(shop_id, branch_id, source_type, occurred_at, reverses_id) values ($1, $2, $3, ${at}, $4) returning id`, [shop, b, reverses ? 'reversal' : 'sale', reverses])).rows[0].id as string;
    for (const [dr, cr, amount] of [[cash, revenue, rev], [cogs, inventory, cost], [rent, cash, exp]] as const) {
      if (!amount) continue;
      const [x, y] = reverses ? [cr, dr] : [dr, cr];
      await db.query('insert into journal_lines(shop_id, entry_id, account_id, debit, credit) values ($1, $2, $3, $4, 0), ($1, $2, $5, 0, $4)', [shop, e, x, amount, y]);
    }
    await db.query('commit');
    return e;
  };
  const old = await post(MAIN, `${start} - interval '3 days'`, 776000, 268400);
  await post(MAIN, 'now()', 898225, 189249, 13500);
  await post(MAADI, 'now()', 60000, 40000);

  // محاكاة الموبايل بتصغّر الصورة، فالقراءة والتصوير في صفحة عادية بنفس العرض
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: size, isMobile: false });
  const own = await ctx.newPage();
  await prefs(own, info);
  const open = async () => {
    await own.goto('/#/analytics');
    await own.reload();
    await afterSplash(own);
    await expect(own.getByTestId('an-branch')).toHaveCount(2);
  };
  // قبل العكس: الفترة سليمة ومن غير علامة
  await open();
  await expect(own.getByTestId('an-total-revenue')).toContainText('9,582.25');
  await expect(own.getByTestId('an-cross-period')).toHaveCount(0);

  await post(MAIN, 'now()', 776000, 268400, 0, old);
  await open();
  const label = own.getByTestId('an-cross-period');
  await own.waitForTimeout(400);
  await own.screenshot({ path: `test-results/screens/${info.project.name}-cross-period.png`, animations: 'disabled' });
  await own.getByTestId('an-branch').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await own.screenshot({ path: `test-results/screens/${info.project.name}-cross-period-branch.png`, animations: 'disabled' });
  const said = (await own.getByTestId('an-insights').allInnerTexts()).join('\n');
  console.log('INSIGHTS', JSON.stringify(said));

  // الأرقام نفسها ما اتلمستش
  await expect(own.getByTestId('an-total-revenue')).toContainText('1,822.25');
  await expect(own.getByTestId('an-total-profit')).toContainText('2,078.76');
  await expect(own.getByTestId('an-total-margin')).toContainText('114%');
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  const k = (await db.query(`select sum(revenue)::int r, sum(cogs)::int c, sum(opex)::int o from branch_kpis(${start}, now() + interval '1 minute')`)).rows[0];
  expect(k).toEqual({ r: 182225, c: -39151, o: 13500 });

  await expect.soft(label).toBeVisible();
  await expect.soft(label).toContainText('عكس قيود من فترة قبلها');
  expect.soft(said).not.toContain('هامش');

  // إيراد كبير (فوق حد الـ 5,000 في الفرعين) وفرق كبير في الهامش: العلامة لوحدها هي اللي بتمنع التقييم
  // جوالك: 11,222.25 بهامش 97%، والمعادي: 6,600 بهامش 33%، والمحل: 17,822.25 بهامش 73%
  await post(MAIN, 'now()', 1000000, 100000);
  await post(MAADI, 'now()', 600000, 400000);
  await db.end();
  await open();
  await expect(own.getByTestId('an-total-revenue')).toContainText('17,822.25');
  await expect(own.getByTestId('an-total-margin')).toContainText('73%');
  await expect.soft(label).toBeVisible();
  const big = (await own.getByTestId('an-insights').allInnerTexts()).join('\n');
  expect.soft(big).not.toMatch(/هامش|المصروفات|الإيرادات (زادت|قلّت)|أعلى فرع ربحًا/);
  expect.soft(said).not.toMatch(/المصروفات|الإيرادات (زادت|قلّت)/);
  await ctx.close();
});
