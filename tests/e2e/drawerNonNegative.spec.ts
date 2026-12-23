import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, fillField, noHorizontalScroll, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

async function op(page: Page, name: string, amount: string, selects: Record<string, string>, reason?: string) {
  await page.getByRole('button', { name, exact: true }).click();
  const dlg = page.getByRole('dialog');
  for (const [label, value] of Object.entries(selects)) await dlg.getByLabel(label).selectOption({ label: value });
  await fillAmount(dlg, amount);
  if (reason) await fillField(dlg.getByLabel('السبب'), reason);
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  return dlg;
}

// الخطوة 4، القاعدة 1: صرف أكبر من اللي في الخزنة مرفوض برسالة فيها اسم الخزنة والمتاح، والصرف بالظبط بيعدّي
test('الخزنة: مصروف أكبر من الرصيد مرفوض برسالة واضحة، وبالظبط بيعدّي لحد صفر', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('drawer1'));
  await page.goto('/#/finance');
  await afterSplash(page);
  const cap = await op(page, 'إضافة رأس مال', '1000', { الخزنة: 'كاش الدرج' }, 'رصيد الافتتاح');
  await expect(cap).toHaveCount(0);

  const dlg = await op(page, 'مصروف', '1500', { 'بند المصروف': 'إيجار', الخزنة: 'كاش الدرج' });
  const alert = dlg.getByRole('alert');
  await expect(alert).toContainText('كاش الدرج');
  await expect(alert).toContainText('1,000');
  await expect(alert).toContainText('بالسالب');
  await expect(dlg).toBeVisible();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-drawer-over.png` });
  // بالظبط: بيعدّي، والخزنة صفر
  await fillAmount(dlg, '1000');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  await expect(dlg).toHaveCount(0);
});

// القاعدة 2: خزنة رصيدها المحسوب بالسالب (بيانات قديمة) ما تتقفلش لحد ما القيود تتصلح
test('الخزنة: رصيد محسوب بالسالب = تقفيل ممنوع ورسالة تصليح، وبعد التصليح بيتقفل', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const email = uniq('drawer2');
  await registerShop(page, email);
  // بيانات قديمة من قبل القاعدة: مصروف 300 من خزنة فاضية (زي الاسترجاع اللي بيدخّل القيود زي ما هي)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const shop = (await db.query(`select shop_id from profiles where email = $1`, [email])).rows[0].shop_id;
    const cash = (await db.query(`select id from accounts where shop_id = $1 and code = 'cash_cash'`, [shop])).rows[0].id;
    const exp = (await db.query(`select id from accounts where shop_id = $1 and code = 'exp_rent'`, [shop])).rows[0].id;
    await db.query('begin');
    await db.query(`select set_config('warsha.restore', 'on', true)`);
    const e = (await db.query(`insert into journal_entries(shop_id, occurred_at, source_type, memo) values ($1, now(), 'expense', 'قديم') returning id`, [shop])).rows[0].id;
    await db.query(`insert into journal_lines(shop_id, entry_id, account_id, debit, credit) values ($1, $2, $3, 30000, 0), ($1, $2, $4, 0, 30000)`, [shop, e, exp, cash]);
    await db.query('commit');
  } finally {
    await db.end();
  }
  await page.goto('/#/drawer');
  await afterSplash(page);
  const card = page.getByTestId('drawer-card').filter({ hasText: 'كاش الدرج' });
  await expect(card.getByTestId('drawer-negative')).toBeVisible();
  await expect(card.getByRole('button', { name: 'تقفيل الدرج' })).toBeDisabled();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-drawer-negative.png`, fullPage: true });

  // التصليح: الفلوس اللي دخلت ومتسجلتش (رأس مال 500) ← الرصيد 200 والتقفيل عادي
  await page.goto('/#/finance');
  await afterSplash(page);
  await expect(await op(page, 'إضافة رأس مال', '500', { الخزنة: 'كاش الدرج' }, 'فلوس دخلت ومتسجلتش')).toHaveCount(0);
  await page.goto('/#/drawer');
  await expect(card.getByTestId('drawer-negative')).toHaveCount(0);
  await card.getByRole('button', { name: 'تقفيل الدرج' }).click();
  const dlg = page.getByRole('dialog');
  await fillField(dlg.getByLabel('المعدود فعلًا'), '200');
  await dlg.getByRole('button', { name: 'قفّل الدرج' }).click();
  await expect(page.getByTestId('drawer-result')).toContainText('200');
});

// القاعدة 3: شاشة الدرج للقراية بس: مفيش أي خانة تعدّل رصيد الخزنة بإيدك (الرصيد دايمًا من القيود)
test('الخزنة: شاشة الدرج مفيهاش تعديل رصيد يدوي', async ({ page }, info) => {
  await prefs(page, info);
  await registerShop(page, uniq('drawer3'));
  await page.goto('/#/drawer');
  await afterSplash(page);
  await expect(page.getByTestId('drawer-card').first()).toBeVisible();
  await expect(page.locator('main').locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /تعديل الرصيد|عدّل الرصيد/ })).toHaveCount(0);
});

// 0097: «تسمح بالسالب» من الإعدادات ← الخزن والمصروفات: بتتحفظ وتفضل بعد إعادة التحميل، وبتغيّر القاعدة فعلًا
test('الخزنة: علامة «تسمح بالسالب» من الإعدادات بتتحفظ، وبتسمح بالسالب، وشيلها بيرجّع الرفض', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('drawer-neg'));
  const row = () => page.getByRole('listitem').filter({ hasText: 'كاش الدرج' });
  const box = () => row().getByRole('checkbox', { name: 'تسمح بالسالب (بنك)' });
  await page.goto('/#/settings?tab=ledger');
  await afterSplash(page);
  await expect(box()).toHaveAttribute('aria-checked', 'false');
  // البنك متعلّم من الأول
  await expect(page.getByRole('listitem').filter({ hasText: 'تحويل بنكي' }).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');

  await box().click();
  await expect(page.getByText('اتحفظ').first()).toBeVisible();
  await expect(box()).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await afterSplash(page);
  await expect(box()).toHaveAttribute('aria-checked', 'true');
  // اسم الخزنة باين جنب العلامة (على الموبايل كان بيتقص لحرف)
  await expect(row().getByText('كاش الدرج')).toBeVisible();
  await noHorizontalScroll(page);
  await row().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-allow-negative.png` });

  // الدرج فاضي وبيقبل مصروف 1500 (بالسالب)
  await page.goto('/#/finance');
  await afterSplash(page);
  await expect(await op(page, 'مصروف', '1500', { 'بند المصروف': 'إيجار', الخزنة: 'كاش الدرج' })).toHaveCount(0);

  // شيل العلامة: أي مصروف تاني مرفوض، والرسالة بتقول فين تسمح بالسالب
  await page.goto('/#/settings?tab=ledger');
  await afterSplash(page);
  await box().click();
  await expect(box()).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await afterSplash(page);
  await expect(box()).toHaveAttribute('aria-checked', 'false');
  await page.goto('/#/finance');
  await afterSplash(page);
  const dlg = await op(page, 'مصروف', '1', { 'بند المصروف': 'إيجار', الخزنة: 'كاش الدرج' });
  await expect(dlg.getByRole('alert')).toContainText('بالسالب');
  await expect(dlg.getByRole('alert')).toContainText('تسمح بالسالب');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-allow-negative-off.png` });
});
