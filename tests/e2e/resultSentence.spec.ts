import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const MAIN = 'جوالك';
const MAADI = 'فرع المعادي';
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, '');

// جملة النتيجة بإشارة المصروفات: قيد عكسي لمصروف من الشهر اللي فات بيخلّي مصروفات الشهر بالسالب
test('جملة النتيجة: المصروفات السالبة بإشارتها، والربح ما بيتغيّرش', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('sentence');
  await registerShop(page, email, 'محل تجريبي', { branches: [{ name: MAIN }, { name: MAADI }] });
  const shot = async (p: Page, name: string, at?: string) => {
    if (at) await p.getByTestId(at).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    // العدّاد يوصل لآخر رقم قبل الصورة
    await p.waitForFunction(() => [...document.querySelectorAll('.glass.lift .num [aria-label]')].every((e) => e.textContent === e.getAttribute('aria-label')));
    await p.waitForTimeout(300);
    await p.screenshot({ path: `test-results/screens/${info.project.name}-sentence-${name}.png`, animations: 'disabled' });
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
  await post(MAIN, 'sale', [['cash', 152225], ['revenue', -152225]]);
  await post(MAIN, 'expense', [['expense', 9000], ['cash', -9000]]);

  const branch = (label: string) => page.getByTestId('branch-switcher').selectOption({ label });
  const sentence = page.getByTestId('result-sentence');
  const open = async (hash: string) => {
    await page.goto(hash);
    await page.reload();
    await afterSplash(page);
  };

  // يوم عادي: المصروفات موجبة
  await open('/#/finance');
  await branch(MAIN);
  await page.getByRole('radio', { name: 'النهارده' }).click();
  await expect(sentence).toContainText('1,432.25');
  await shot(page, 'positive');
  expect.soft(plain(await sentence.innerText())).toContain('صافي ربح قدره 1,432.25 ج.م، من إيرادات قدرها 1,522.25 ج.م ومصروفات قدرها 90 ج.م');

  // قيد عكسي لمصروف من الشهر اللي فات: مصروفات الفترة بقت بالسالب
  await post(MAIN, 'reversal', [['cash', 54651], ['expense', -54651]]);
  const totals = async () => (await db.query('select sum(debit)::text d, sum(credit)::text c, count(*)::int n from journal_lines where shop_id = $1', [shop])).rows[0];
  const before = await totals();
  await open('/#/finance');
  await branch(MAIN);
  await page.getByRole('radio', { name: 'الشهر' }).click();
  await expect(sentence).toContainText('1,978.76');
  await shot(page, 'negative');
  expect.soft(plain(await sentence.innerText())).toContain('صافي ربح قدره 1,978.76 ج.م، من إيرادات قدرها 1,522.25 ج.م ومصروفات قدرها -456.51 ج.م');

  await branch('كل الفروع');
  await open('/#/finance/trial');
  await expect(page.getByTestId('tb-balanced')).toBeVisible();
  console.log('TRIAL', await page.getByTestId('tb-dr').innerText(), await page.getByTestId('tb-cr').innerText());
  await shot(page, 'trial', 'tb-dr');
  expect(await totals()).toEqual(before);
  await db.end();
});
