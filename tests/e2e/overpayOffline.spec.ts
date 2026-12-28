import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const RECORD = '**/rest/v1/rpc/record_payment';

// دفعة اتحصّلت من غير نت، والدين اتدفع جزء منه من مكان تاني: القاعدة بترفضها (E_OVERPAY)، والموافقة من نافذة المزامنة بتسجلها مرة واحدة بس
test('دفعة من غير نت أكبر من المستحق: بتترفض، وبتتسجل بالموافقة مرة واحدة حتى مع دوستين أو رد ضايع', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const mobile = info.project.name.startsWith('mobile');
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  const email = uniq('overoff');
  await registerShop(page, email, 'محل الأوفلاين');
  const hash = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الأوفلاين');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('500');
  const badge = page.getByTestId('connection');
  const dlg = page.getByRole('dialog');
  // قوايم الدفع بتتحفظ على الجهاز أول ما النافذة تتفتح والنت شغال
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await expect(dlg.locator('form[data-ready="true"]')).toBeVisible();
  await dlg.getByRole('button', { name: 'إلغاء' }).click();

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const d = (await db.query(`select d.id, d.customer_id cust, p.id uid, p.shop_id shop from devices d join profiles p on p.shop_id = d.shop_id where p.email = $1`, [email])).rows[0];
    const cash = (await db.query(`select id from accounts where shop_id = $1 and code = 'cash_cash'`, [d.shop])).rows[0].id;
    const payments = async () => (await db.query(`select id, amount::int a from payments where shop_id = $1 order by amount`, [d.shop])).rows;

    // النت فصل: العميل دفع 500، والدفعة استنت على الجهاز
    await context.setOffline(true);
    await expect(badge).toHaveAttribute('data-state', 'offline');
    await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
    await fillAmount(dlg, '500');
    await dlg.getByRole('button', { name: 'سجّل' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(badge).toContainText('1');

    // في نفس الوقت 300 من نفس الدين اتحصّلت من جهاز تاني: الباقي 200
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: d.uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    await db.query(`select record_payment(gen_random_uuid(), $1, $2, 30000, $3)`, [d.cust, cash, d.id]);
    await db.query('commit');

    const sent: Record<string, unknown>[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/rpc/record_payment') && r.method() === 'POST') sent.push(r.postDataJSON() as Record<string, unknown>);
    });
    await context.setOffline(false);
    await expect(badge).toHaveAttribute('data-state', 'failed', { timeout: 30_000 });
    expect((await payments()).map((x) => x.a)).toEqual([30_000]);
    await badge.click();
    await expect(dlg.getByText('دفعة ·')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-overpay-offline.png` });

    // المبلغ والسقف والزيادة والعميل ظاهرين، والتسجيل مقفول لحد الموافقة، ومفيش إلغاء للدفعة
    const over = dlg.getByTestId('sync-over');
    for (const s of ['500', '200', '300', 'عميل الأوفلاين']) await expect(over).toContainText(s);
    const record = over.getByRole('button', { name: 'سجّل الدفعة' });
    await expect(record).toBeDisabled();
    await expect(dlg.getByRole('button', { name: /حذف|امسح|إلغاء|تجاهل/ })).toHaveCount(0);
    await noHorizontalScroll(page);

    // الإعادة العادية من غير موافقة بتترفض تاني
    await dlg.getByRole('button', { name: 'ابعت اللي اترفض تاني' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(badge).toHaveAttribute('data-state', 'failed');
    expect(sent).toHaveLength(2);
    expect((await payments()).map((x) => x.a)).toEqual([30_000]);

    // نفس الجهاز بحساب فني: من غير مبالغ ولا اسم العميل ولا زرار
    const asTech = /\/rest\/v1\/profiles\?select=id(%2C|,)shop_id/;
    await page.route(asTech, async (r) => {
      const res = await r.fetch();
      const body = (await res.json()) as object | object[];
      await r.fulfill({ response: res, json: Array.isArray(body) ? body.map((x) => ({ ...x, role: 'technician' })) : { ...body, role: 'technician' } });
    });
    await page.reload();
    await afterSplash(page);
    await badge.click();
    await expect(dlg.getByText('دفعة محتاجة موافقة صاحب المحل أو الاستقبال')).toBeVisible();
    await expect(dlg.getByTestId('sync-over')).toHaveCount(0);
    await expect(dlg).not.toContainText(/500|200|عميل الأوفلاين/);
    await page.unroute(asTech);
    await page.goto(hash);
    await page.reload();
    await afterSplash(page);

    // الموافقة ودوستين ورا بعض، والرد ضاع بعد ما السيرفر سجّل: الدفعة بتستنى وبتتبعت تاني بنفس الرقم
    await badge.click();
    await over.getByText('تسجيل الزيادة كرصيد للعميل').click();
    await expect(record).toBeEnabled();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-overpay-offline-approve.png` });
    await page.route(RECORD, async (r) => {
      await r.fetch();
      await r.abort();
    });
    sent.length = 0;
    await record.dblclick();
    await expect.poll(async () => (await payments()).map((x) => x.a)).toEqual([30_000, 50_000]);
    await expect(over).toHaveCount(0);
    expect(sent).toHaveLength(1);
    await page.unroute(RECORD);
    await context.setOffline(true);
    await context.setOffline(false);
    await expect(badge).toHaveAttribute('data-state', 'online', { timeout: 30_000 });
    expect(sent.length).toBeGreaterThan(1);
    expect(new Set(sent.map((x) => x.p_id)).size).toBe(1);
    expect(sent.every((x) => x.p_allow_overpay === true)).toBe(true);

    // قيد واحد بس بمبلغ الدفعة كله، والموافقة متسجلة مرة واحدة في سجل النشاط
    const rows = await payments();
    expect(rows.map((x) => x.a)).toEqual([30_000, 50_000]);
    expect(rows[1].id).toBe(sent[0].p_id);
    const n = (
      await db.query(
        `select (select count(*) from journal_entries where shop_id = $1 and source_type = 'payment' and source_id = $2)::int entries,
                (select count(*) from audit_log where shop_id = $1 and action = 'payment_overpay' and entity_id = $2)::int audits,
                (select sum(l.credit - l.debit) from journal_lines l join accounts a on a.id = l.account_id where l.party_id = $3 and a.kind = 'receivable')::int credit`,
        [d.shop, rows[1].id, d.cust],
      )
    ).rows[0];
    expect(n).toEqual({ entries: 1, audits: 1, credit: 80_000 });
  } finally {
    await db.end();
  }
});
