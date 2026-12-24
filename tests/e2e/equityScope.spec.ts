import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, '');

// 0099: حقوق الملكية للمحل كله زي المعادلة، في أي فرع وأي فترة. نفس أرقام المحل التجريبي: المعادي باع 300 بتكلفة 400
test('الوضع المالي: حقوق الملكية للمحل كله في أي فرع وأي فترة', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('equity');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });
  const shot = async (p: Page, name: string, at?: string) => {
    if (at) await p.getByTestId(at).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    // العدّاد يوصل لآخر رقم قبل الصورة
    await p.waitForFunction(() => [...document.querySelectorAll('.glass.lift .num [aria-label]')].every((e) => e.textContent === e.getAttribute('aria-label')));
    await p.waitForTimeout(300);
    await p.screenshot({ path: `test-results/screens/${info.project.name}-equity-${name}.png`, animations: 'disabled' });
  };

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
  await post(MAIN, 'expense', [['expense', 54651], ['cash', -54651]], 40);
  await post(MAIN, 'purchase', [['inventory', 40000], ['cash', -40000]]);
  await post(MAIN, 'sale', [['cash', 152225], ['revenue', -152225]]);
  await post(MAIN, 'expense', [['expense', 9000], ['cash', -9000]]);
  for (let i = 0; i < 2; i++) await post(MAADI, 'sale', [['cash', 15000], ['revenue', -15000], ['cogs', 20000], ['inventory', -20000]]);

  const branch = (label: string) => page.getByTestId('branch-switcher').selectOption({ label });
  const open = async (hash: string) => {
    await page.goto(hash);
    await page.reload();
    await afterSplash(page);
  };

  // قيد عكسي لمصروف من الشهر اللي فات: مصروفات الفترة بقت بالسالب
  await post(MAIN, 'reversal', [['cash', 54651], ['expense', -54651]], 2); // من يومين: ربح «النهارده» غير ربح «الشهر»
  const totals = async () => (await db.query('select sum(debit)::text d, sum(credit)::text c, count(*)::int n from journal_lines where shop_id = $1', [shop])).rows[0];
  const before = await totals();
  // نفس الإجمالي والمعادلة خضرا في كل فرع، والفترة ما بتغيّرش القسم
  await open('/#/finance');
  const panel = page.getByTestId('equity-panel');
  const cairo = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  /** رد الفترة المطلوبة نفسها، مش رد الفرع ولا الفترة السابقة */
  const answer = (from: string) =>
    page.waitForResponse((r) => {
      if (!r.url().includes('/rpc/financial_position')) return false;
      const q = r.request().postDataJSON() as { p_from: string; p_to: string };
      return cairo(new Date(q.p_from)) === from && new Date(q.p_to) > new Date();
    });
  const today = cairo(new Date());
  for (const [label, key] of [['كل الفروع', 'all'], [MAIN, 'main'], [MAADI, 'maadi']]) {
    await branch(label);
    const seen: string[] = [];
    for (const [period, k, from] of [['النهارده', 'today', today], ['الشهر', 'month', `${today.slice(0, 8)}01`]]) {
      const loaded = answer(from);
      await page.getByRole('radio', { name: period }).click();
      await loaded;
      await expect(page.getByRole('radio', { name: period })).toHaveAttribute('aria-checked', 'true');
      await shot(page, `${key}-${k}`, 'equity-panel');
      seen.push(plain(await panel.innerText()));
      console.log('EQUITY', key, k, 'profit', plain(await page.getByTestId('kpi-profit').innerText()), plain(await page.getByTestId('equity-equation').innerText()));
      expect.soft(await page.getByTestId('equity-equation').getAttribute('class'), `${label} ${period}`).toContain('text-ok');
      expect.soft(plain(await page.getByTestId('equity-total').innerText()), `${label} ${period}`).toContain('11,332.25');
    }
    expect.soft(seen[0], label).toBe(seen[1]);
  }

  await branch('كل الفروع');
  await open('/#/finance/trial');
  await expect(page.getByTestId('tb-balanced')).toBeVisible();
  console.log('TRIAL', await page.getByTestId('tb-dr').innerText(), await page.getByTestId('tb-cr').innerText());
  await shot(page, 'trial', 'tb-dr');
  expect(await totals()).toEqual(before);
  await db.end();
});
