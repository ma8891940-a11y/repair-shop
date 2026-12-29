import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, uniq, confirmDelivery } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

// الخطوة 2: دفعة أكبر من الباقي متتسجلش غير بتأكيد، والزيادة بتبان رصيد للعميل مرة واحدة (مش دين بالسالب)
test('الدفع الزيادة: ممنوع من غير تأكيد، والزيادة رصيد للعميل مرة واحدة', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('overpay');
  await registerShop(page, email, 'محل الزيادة');
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الزيادة');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await expect(page.getByTestId('device-due')).toHaveText('500');

  // 700 على باقي 500: الرسالة بتظهر، والتسجيل مقفول لحد التأكيد
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  const dlg = page.getByRole('dialog');
  await fillAmount(dlg, '700');
  const over = dlg.getByTestId('pay-over');
  await expect(over).toContainText('المبلغ أكبر من الباقي');
  await expect(over).toContainText('200');
  const save = dlg.getByRole('button', { name: 'سجّل' });
  await expect(save).toBeDisabled();
  // Enter كمان ما بيسجلش
  await dlg.getByLabel('المبلغ').press('Enter');
  await expect(dlg).toBeVisible();

  // الرجوع لمبلغ أقل بيشيل الرسالة، والزيادة تاني محتاجة تأكيد من الأول
  await fillAmount(dlg, '500');
  await expect(over).toHaveCount(0);
  await fillAmount(dlg, '700');
  await expect(save).toBeDisabled();
  await dlg.getByText('تسجيل الزيادة كرصيد للعميل').click();
  await expect(save).toBeEnabled();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-overpay-dialog.png` });
  // دوسة مرتين: دفعة واحدة بس
  await save.dblclick();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  await expect(page.getByTestId('device-due')).toHaveText('0');

  // التسليم: الجهاز متدفع بالكامل فبيتسلّم عادي (قاعدة التسليم زي ما هي)
  for (const st of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: st, exact: true }).click();
    await expect(page.getByRole('button', { name: st, exact: true })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await confirmDelivery(page);
  await expect(page.getByRole('button', { name: 'تم التسليم', exact: true })).toHaveCount(0);

  // في القيود: قيد دفعة واحد بـ700، ورصيد الذمم للعميل بعد التسليم -200 بالظبط (الزيادة مرة واحدة، من غير التزام تاني)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const q = () =>
    db.query(
      `select c.id as cust,
         (select count(*) from journal_entries e where e.shop_id = c.shop_id and e.source_type = 'payment')::int as entries,
         (select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join accounts a on a.id = l.account_id where l.party_id = c.id and a.kind = 'receivable')::bigint as ar,
         (select count(*) from journal_lines l join accounts a on a.id = l.account_id where l.party_id = c.id and a.type = 'liability')::int as liab
       from customers c join profiles p on p.shop_id = c.shop_id where p.email = $1 limit 1`,
      [email],
    );
  let row = (await q()).rows[0];
  for (let i = 0; i < 20 && Number(row.ar) !== -20_000; i++) {
    await page.waitForTimeout(500);
    row = (await q()).rows[0];
  }
  await db.end();
  expect(row.entries).toBe(1);
  expect(Number(row.ar)).toBe(-20_000);
  expect(row.liab).toBe(0);

  // كشف حساب العميل: الرصيد 200 مرة واحدة
  await page.goto(`/#/finance/customer/${row.cust}`);
  await afterSplash(page);
  await expect(page.getByTestId('statement-balance')).toContainText('200');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-overpay-statement.png` });
  await noHorizontalScroll(page);
});

// 0109: دفعة على الحساب (من غير جهاز) لعميل ما عليهوش حاجة: نفس التأكيد. وعربون على جهاز لسه من غير سعر: من غير تأكيد
test('الدفع على الحساب: زيادة من غير دين محتاجة تأكيد وبتبان رصيد، والعربون من غير سعر عادي', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('overacc');
  await registerShop(page, email, 'محل الحساب');
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الحساب');

  // عربون 50 على جهاز من غير سعر: مفيش رسالة زيادة، وبيتسجل
  await page.getByRole('button', { name: 'عربون', exact: true }).click();
  let dlg = page.getByRole('dialog');
  await fillAmount(dlg, '50');
  await expect(dlg.getByRole('button', { name: 'سجّل' })).toBeEnabled();
  await expect(dlg.getByTestId('pay-over')).toHaveCount(0);
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { id: cust, uid, shop } = (await db.query(`select c.id, p.id uid, p.shop_id shop from customers c join profiles p on p.shop_id = c.shop_id where p.email = $1`, [email])).rows[0];
    const cash = (await db.query(`select id from accounts where shop_id = $1 and code = 'cash_cash'`, [shop])).rows[0].id;
    const asOwner = async (sql: string, params: unknown[]) => {
      await db.query('begin');
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      await db.query('set local role authenticated');
      const r = await db.query(sql, params);
      await db.query('commit');
      return r;
    };
    const item = (await asOwner(`insert into items(id, shop_id, kind, name) values (gen_random_uuid(), gen_random_uuid(), 'service', 'خدمة') returning id`, [])).rows[0].id;
    await asOwner(`select record_sale(gen_random_uuid(), $1::jsonb, null, $2)`, [JSON.stringify([{ item, qty: 1, price: 30_000 }]), cust]);
    await page.goto(`/#/finance/customer/${cust}`);
    await afterSplash(page);
    await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
    dlg = page.getByRole('dialog');
    const save = dlg.getByRole('button', { name: 'سجّل' });
    // عليه 300: 301 زيادة، و300 لأ. وبعدين حد تاني حصّلهم والنافذة مفتوحة: القاعدة بترفض، والتأكيد بيظهر بالسقف الجديد
    await fillAmount(dlg, '301');
    await expect(dlg.getByTestId('pay-over')).toBeVisible();
    await fillAmount(dlg, '300');
    await expect(dlg.getByTestId('pay-over')).toHaveCount(0);
    await asOwner(`select record_payment(gen_random_uuid(), $1, $2, 30000)`, [cust, cash]);
    await save.click();
    await expect(dlg.getByTestId('pay-over')).toContainText('300');
    await expect(save).toBeDisabled();
    await dlg.getByTestId('pay-over').getByText('تسجيل الزيادة كرصيد للعميل').click();
    await expect(save).toBeEnabled();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-overpay-account.png` });
    // دوسة مرتين: دفعة واحدة
    await save.dblclick();
    await expect(dlg).toHaveCount(0);
    const bal = page.getByTestId('statement-balance');
    await expect(bal).toHaveAttribute('data-credit', 'true');
    await expect(bal).toContainText('300');
    const r = await db.query(`select amount::int a from payments where customer_id = $1 order by amount`, [cust]);
    expect(r.rows).toEqual([{ a: 5_000 }, { a: 30_000 }, { a: 30_000 }]);
  } finally {
    await db.end();
  }
  await noHorizontalScroll(page);
});
