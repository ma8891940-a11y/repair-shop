import { expect, test } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// اللي فضل بعد شيل المساعد: كله محلي ومن غير أي خدمة بره.
// اقتراحات الاستلام من تاريخ المحل، واقتراحات الشراء، ودليل الأعطال، وزرار "؟"
test('اقتراحات تاريخ المحل والشراء ودليل الأعطال وشرح الشاشة شغالين، ومفيش أي طلب للمساعد', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const calls: string[] = [];
  page.on('request', (r) => r.url().includes('/functions/v1/assistant') && calls.push(r.url()));
  const owner = uniq('hints');
  await registerShop(page, owner, 'محل الاقتراحات');

  // تاريخ المحل: جهاز A35 قبل كده بشاشة مكسورة بـ 1,500
  const dev = await quickIntake(page, `011${String(Date.now()).slice(-8)}`, 'عميل قديم');
  await page.getByLabel('التكلفة النهائية').fill('1,500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();

  // 1) الاستلام: دوسة بتملا العطل والتكلفة
  await page.goto('/#/intake');
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  const hint = page.getByTestId('intake-hint').first();
  await expect(hint).toContainText('شاشة مكسورة');
  await expect(hint).toContainText('1,500');
  await hint.click();
  await expect(page.getByLabel('العطل زي ما العميل وصفه')).toHaveValue('شاشة مكسورة');
  await expect(page.getByLabel('التكلفة التقديرية')).toHaveValue('1,500');

  // 2) زرار "؟": شرح الشاشة بس، من غير خانة سؤال
  await page.getByTestId('screen-help').click();
  await expect(page.getByTestId('screen-help-text')).toHaveAttribute('data-screen', 'intake');
  await expect(page.getByTestId('screen-help-text')).toContainText('رقم الموبايل');
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // 3) الشراء: صنف تحت الحد الأدنى، والزرار بيفتح فاتورة الشراء متملية
  await page.goto('/#/opening');
  await afterSplash(page);
  await page.getByLabel('الصنف 1', { exact: true }).focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'بطارية A35\tقطعة غيار\t1\t20\t50');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.getByTestId('opening-save').click();
  await expect(page.getByText(/اتسجل المخزون الافتتاحي/)).toBeVisible();
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const r = await db.query(`update items set min_qty = 3 where shop_id = (select shop_id from profiles where email = $1)`, [owner]);
    expect(r.rowCount).toBe(1);
  } finally {
    await db.end();
  }
  await page.goto('/#/inventory');
  // عندك 1 والحد الأدنى 3: المقترح 5 (الحد الأدنى مرتين ناقص الموجود)
  await expect(page.getByTestId('purchase-hints')).toContainText('+5');
  await page.getByTestId('purchase-hints-apply').click();
  const buy = page.getByRole('dialog');
  await expect(buy.getByTestId('line-item')).toHaveValue('بطارية A35');
  await expect(buy.getByLabel('الكمية').first()).toHaveValue('5');
  await page.keyboard.press('Escape');

  // 4) الفني: دليل الأعطال في صفحة الجهاز
  await page.goto('/#/users');
  const em = uniq('tech-guide');
  await page.getByLabel('الاسم').fill('فني');
  await page.getByLabel('الإيميل').fill(em);
  await page.getByLabel('الدور').selectOption('technician');
  await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(page.getByText('اتعملت الدعوة')).toBeVisible();
  const T = await activateInvite(browser, info, em);
  T.page.on('request', (r) => r.url().includes('/functions/v1/assistant') && calls.push(r.url()));
  await T.page.goto(dev);
  await afterSplash(T.page);
  await T.page.getByTestId('fault-guide-show').click();
  await expect(T.page.getByTestId('fault-guide')).toContainText('مشكلة في الشاشة');
  await T.ctx.close();
  expect(calls).toEqual([]);
});
