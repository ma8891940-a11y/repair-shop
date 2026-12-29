import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** جهاز بتكلفة 500، وقوايم الدفع محفوظة على الجهاز، وعمليات بصلاحية صاحب المحل من جهاز تاني */
async function setup(page: Page, db: pg.Client, email: string) {
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الوقت');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('500');
  const dlg = page.getByRole('dialog');
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await expect(dlg.locator('form[data-ready="true"]')).toBeVisible();
  await dlg.getByRole('button', { name: 'إلغاء' }).click();
  const d = (
    await db.query(
      `select d.id, d.customer_id cust, p.id uid, p.shop_id shop, a.id cash from devices d join profiles p on p.shop_id = d.shop_id join accounts a on a.shop_id = d.shop_id and a.code = 'cash_cash' where p.email = $1`,
      [email],
    )
  ).rows[0] as { id: string; cust: string; uid: string; shop: string; cash: string };
  const asOwner = async (sql: string, params: unknown[]) => {
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: d.uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  };
  return { d, asOwner };
}
async function payOffline(page: Page, amount: string) {
  const dlg = page.getByRole('dialog');
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(dlg, amount);
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByTestId('connection')).toContainText('1');
}

test('دفعة اتحصّلت امبارح من غير نت: بتتسجل بتاريخ امبارح، حتى بعد الرفض والموافقة على الزيادة', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  const email = uniq('paytime');
  await registerShop(page, email, 'محل الوقت');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { d, asOwner } = await setup(page, db, email);
    const badge = page.getByTestId('connection');
    const dlg = page.getByRole('dialog');
    await context.setOffline(true);
    await expect(badge).toHaveAttribute('data-state', 'offline');
    const at = Date.now() - 86_400_000;
    await page.clock.install({ time: at });
    await payOffline(page, '500');
    // 300 من نفس الدين اتحصّلت من جهاز تاني
    await asOwner(`select record_payment(gen_random_uuid(), $1, $2, 30000, $3)`, [d.cust, d.cash, d.id]);

    const sent: Record<string, unknown>[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/rpc/record_payment') && r.method() === 'POST') sent.push(r.postDataJSON() as Record<string, unknown>);
    });
    await page.clock.setSystemTime(new Date());
    await context.setOffline(false);
    await expect(badge).toHaveAttribute('data-state', 'failed', { timeout: 30_000 });
    await badge.click();
    await expect(dlg.getByTestId('sync-date')).toContainText('هتتسجل بتاريخ التحصيل');
    await dlg.getByTestId('sync-over').getByText('تسجيل الزيادة كرصيد للعميل').click();
    await noHorizontalScroll(page);
    await expect(dlg.getByRole('button', { name: 'سجّل الدفعة' })).toBeEnabled();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-payment-time-sync.png` });
    await dlg.getByRole('button', { name: 'سجّل الدفعة' }).dblclick();
    await expect(badge).toHaveAttribute('data-state', 'online', { timeout: 30_000 });

    for (const s of sent) expect(Math.abs(Date.parse(s.p_collected_at as string) - at)).toBeLessThan(60_000);
    const rows = (
      await db.query(
        `select abs(extract(epoch from e.occurred_at) * 1000 - $2::float8) < 60000 as on_day, now() - e.created_at < interval '5 minutes' as fresh
         from journal_entries e where e.shop_id = $1 and e.source_type = 'payment' and e.source_id = $3`,
        [d.shop, at, sent[0].p_id],
      )
    ).rows;
    expect(rows).toEqual([{ on_day: true, fresh: true }]);
  } finally {
    await db.end();
  }
});

test('الوردية اتقفلت قبل ما النت يرجع: الدفعة بترجع من زيادة القفلة، وسطر المتأخرات في تقريرها', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  const email = uniq('paylate');
  await registerShop(page, email, 'محل المتأخرات', { shift: true });
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { d, asOwner } = await setup(page, db, email);
    const shift = randomUUID();
    await asOwner(`select open_shift($1, $2, 0)`, [shift, d.cash]);
    await context.setOffline(true);
    await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'offline');
    await payOffline(page, '100');
    // الدرج اتعدّ وفيه الـ100 و50 زيادة تانية
    await asOwner(`select close_shift($1, 15000, null)`, [shift]);
    const stored = async () => (await db.query(`select row_to_json(s)::text j from shifts s where id = $1`, [shift])).rows[0].j as string;
    const before = await stored();
    await context.setOffline(false);
    // مفيش وردية مفتوحة، ومع ذلك بتتسجل: الفلوس متعدّدة في القفلة
    await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'online', { timeout: 30_000 });
    expect(await stored()).toBe(before);
    const bal = async (code: string) =>
      Number((await db.query(`select coalesce(sum(l.debit - l.credit), 0) b from journal_lines l join accounts a on a.id = l.account_id where a.shop_id = $1 and a.code = $2`, [d.shop, code])).rows[0].b);
    expect(await bal('cash_cash')).toBe(15_000);
    expect(await bal('overage')).toBe(-5_000);

    await page.goto(`/#/print/shift/${shift}`);
    const paper = page.getByTestId('print-shift');
    await expect(paper).toContainText('دفعات اتأخرت عن الوردية');
    await expect(paper).toContainText(/1 دفعة · 100 .* · من زيادة القفلة 100 .* · في درج بعدها 0/);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-payment-late-print.png`, fullPage: true });

    // الإيصال: دفعة كلها من الزيادة (مالهاش سطر خزنة)، ودفعة نصها من الزيادة ونصها في الدرج
    const first = (await db.query(`select entry_id from shift_late where shift_id = $1`, [shift])).rows[0].entry_id as string;
    await asOwner(`select open_shift($1, $2, 15000)`, [randomUUID(), d.cash]);
    const part = (
      await asOwner(`select record_payment($1, $2, $3, 10000, $4, p_collected_at => (select opened_at from shifts where id = $5)) e`, [randomUUID(), d.cust, d.cash, d.id, shift])
    ).rows[0].e as string;
    for (const [entry, over] of [
      [first, '100'],
      [part, '50'],
    ]) {
      await page.goto(`/#/print/voucher/${entry}?preview=0`);
      const v = page.getByTestId('print-voucher');
      await expect(v).toHaveAttribute('data-kind', 'receipt');
      await expect(v.getByTestId('voucher-overage')).toHaveText(new RegExp(`^منها ${over} .* من زيادة قفلة الوردية$`));
      await expect(v.getByTestId('voucher-amount')).toContainText(/^100 /);
      await expect(v.getByTestId('voucher-cashbox')).toContainText('كاش الدرج');
      await page.screenshot({ path: `test-results/screens/${info.project.name}-payment-late-voucher-${over}.png`, fullPage: true });
    }
  } finally {
    await db.end();
  }
});
