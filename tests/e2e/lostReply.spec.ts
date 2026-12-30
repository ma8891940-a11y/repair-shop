import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { addCapital, afterSplash, fillAmount, pickItem, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** السيرفر بيسجّل، والرد بيضيع قبل ما يوصل (أول مرة بس) */
async function loseReply(page: Page, fn: string) {
  let lost = 0;
  await page.route(`**/rest/v1/rpc/${fn}`, async (r) => {
    if (r.request().method() !== 'POST' || lost++) return r.continue();
    await r.fetch();
    await r.abort('connectionreset');
  });
  return () => lost;
}

// الجرد K3 وK4 (2026-12-30): الشاشة قالت «مفيش اتصال» والعملية اتسجلت، فالضغطة التانية خصمت القطعة مرتين، أو قالت مبلغ والدفتر فيه غيره
test('رد السيرفر ضاع: القطعة بتتخصم مرة واحدة، والمبلغ المعروض هو المتسجل، والمستخدم بيعرف اللي حصل', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const email = uniq('lost');
  await registerShop(page, email);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const rows = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
  try {
    const [{ id: user, shop_id: shop }] = await rows('select id, shop_id from profiles where email = $1', [email]);
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, role: 'authenticated' })]);
    await db.query(`select create_item(p_id => gen_random_uuid(), p_kind => 'part', p_name => 'شاشة A54', p_sale_price => 50000, p_qty => 5, p_unit_cost => 20000, p_stock_id => gen_random_uuid())`);
    await db.query('commit');
    const stock = async () => Number((await rows('select sum(qty) v from stock_moves where shop_id = $1', [shop]))[0].v);
    const expenses = async () => (await rows(`select l.debit::int d from journal_entries e join journal_lines l on l.entry_id = e.id and l.debit > 0 where e.shop_id = $1 and e.source_type = 'expense' order by e.created_at`, [shop])).map((r) => r.d);

    await addCapital(page, '1000');

    // 1) القطعة على الجهاز
    await quickIntake(page, '01155557777');
    const used = await loseReply(page, 'use_part');
    await pickItem(page, null, { label: 'القطعة' });
    const fit = page.getByRole('button', { name: 'ركّبت' });
    await fit.click();
    await expect(page.getByText('النت قطع قبل ما نتأكد')).toBeVisible();
    await expect.poll(stock).toBe(4);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-lost-part.png`, animations: 'disabled' });
    await fit.click();
    await expect(page.getByText('اتسجلت القطعة')).toBeVisible();
    expect(used()).toBeGreaterThan(1);
    expect(await stock()).toBe(4);
    // قطعة تانية بعد التأكيد عملية جديدة عادي
    await pickItem(page, null, { label: 'القطعة' });
    await fit.click();
    await expect.poll(stock).toBe(3);

    // 2) المصروف: اتغيّر المبلغ بعد ما الرد ضاع
    await page.goto('/#/finance');
    await afterSplash(page);
    const sent = await loseReply(page, 'record_expense');
    await page.getByRole('button', { name: 'مصروف', exact: true }).click();
    const dlg = page.getByRole('dialog');
    const save = dlg.getByRole('button', { name: 'سجّل' });
    await fillAmount(dlg, '10');
    await save.click();
    await expect(dlg.getByText('النت قطع قبل ما نتأكد')).toBeVisible();
    await fillAmount(dlg, '20');
    await save.click();
    await expect(dlg.getByText('العملية دي اتسجلت فعلًا')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-lost-expense.png`, animations: 'disabled' });
    expect(await expenses()).toEqual([1000]);
    // رجّع نفس المبلغ: نفس العملية، بتتأكد وما بتتكررش
    await fillAmount(dlg, '10');
    await save.click();
    await expect(dlg).toHaveCount(0);
    expect(sent()).toBe(3);
    expect(await expenses()).toEqual([1000]);
    // بند مصروف جديد من نفس النافذة
    await page.getByRole('button', { name: 'مصروف', exact: true }).click();
    await loseReply(page, 'add_expense_type');
    const types = dlg.getByTestId('expense-types-edit');
    await types.getByRole('button', { name: 'ضيف' }).click();
    await types.getByRole('textbox').fill('نضافة المحل');
    await types.getByRole('textbox').press('Enter');
    await expect(page.getByText('النت قطع قبل ما نتأكد').last()).toBeVisible();
    await types.getByRole('textbox').press('Enter');
    await expect(dlg.getByLabel('بند المصروف').locator('option:checked')).toHaveText('نضافة المحل');
    expect(await rows(`select count(*)::int n from accounts where shop_id = $1 and name = 'نضافة المحل'`, [shop])).toEqual([{ n: 1 }]);

    // 3) خزنة جديدة من الإعدادات (كانت برقم جديد كل ضغطة)
    await page.goto('/#/settings');
    await page.getByRole('tab', { name: 'الخزن والمصروفات' }).click();
    await loseReply(page, 'add_account');
    const add = page.getByRole('button', { name: 'إضافة', exact: true }).last();
    await page.getByLabel('الصنف', { exact: true }).fill('درج تاني');
    await add.click();
    await expect(page.getByText('النت قطع قبل ما نتأكد').last()).toBeVisible();
    await add.click();
    await expect(page.getByText('اتحفظ').first()).toBeVisible();
    expect(await rows(`select count(*)::int n from accounts where shop_id = $1 and name = 'درج تاني'`, [shop])).toEqual([{ n: 1 }]);
    const bad = await rows('select entry_id from journal_lines where shop_id = $1 group by 1 having sum(debit) <> sum(credit)', [shop]);
    expect(bad).toEqual([]);
  } finally {
    await db.end();
  }
});
