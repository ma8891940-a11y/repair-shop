import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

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
  await page.getByRole('button', { name: 'تأكيد' }).click();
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
