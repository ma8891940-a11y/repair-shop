import { expect, test } from '@playwright/test';
import { DEVICE_DB, afterSplash, noHorizontalScroll, prefs, registerShop, saveWaitsForBoxes, uniq } from './helpers';

// البند 4: جرد المحل أول مرة: جدول زي Excel (ولصق منه)، وخزن، وديون عملاء وموردين، وملخص متوازن، ومؤشر تقدم في لوحة التحكم
test('جرد المحل أول مرة: لصق من Excel ← خزن ← ديون ← ملخص ← رأس المال = الأصول − الالتزامات', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('open'), 'محل الجرد');

  // مؤشر التقدم في لوحة التحكم: 0 من 5
  await expect(page.getByTestId('opening-card-count')).toContainText('0');
  await page.getByTestId('opening-card').click();
  await expect(page.getByRole('heading', { name: 'جرد المحل أول مرة' })).toBeVisible();

  // السطور: سطر واحد في الأول، و"عدد السطور" بيزوّد العدد المكتوب بالظبط
  const rowsOf = page.getByTestId('opening-grid').getByTestId('opening-row');
  await expect(rowsOf).toHaveCount(1);
  await page.getByTestId('opening-rows-add').click();
  await expect(rowsOf).toHaveCount(2);
  await page.getByTestId('opening-rows-count').fill('3');
  await page.getByTestId('opening-rows-add').click();
  await expect(rowsOf).toHaveCount(5);
  // حذف سطر، وتحديد سطرين وحذفهم مرة واحدة
  await rowsOf.nth(4).getByTestId('opening-row-delete').click();
  await expect(rowsOf).toHaveCount(4);
  await rowsOf.nth(2).getByTestId('opening-row-select').check();
  await rowsOf.nth(3).getByTestId('opening-row-select').check();
  await page.getByTestId('opening-rows-delete-selected').click();
  await expect(rowsOf).toHaveCount(2);
  // "حذف السطور الفاضية" ← بيفضل سطر واحد
  await page.getByTestId('opening-rows-delete-blank').click();
  await expect(rowsOf).toHaveCount(1);
  // سطر فاضي ما بيتحسبش ولا بيطلع خطأ أحمر لو حفظت
  await page.getByTestId('opening-rows-count').fill('2');
  await page.getByTestId('opening-rows-add').click();
  await expect(rowsOf).toHaveCount(3);

  // لصق صنفين من Excel مرة واحدة (أعمدة بـ Tab، وExcel بيزوّد سطر فاضي في الآخر)
  const first = page.getByLabel('الصنف 1', { exact: true });
  await first.focus();
  await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const dt = new DataTransfer();
    dt.setData('text/plain', 'شاشة A05\tقطعة غيار\t٥\t100\t250\nشاحن سريع\tإكسسوار\t3\t25.50\t60\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel('الصنف 2', { exact: true })).toHaveValue('شاحن سريع');
  await expect(page.getByLabel('النوع 2', { exact: true })).toHaveValue('accessory');
  // 5 × 100 + 3 × 25.50 = 576.50
  await expect(page.getByTestId('opening-stock-total')).toContainText('576.50');
  // اللصق ملى السطرين الأولين من غير ما يزوّد سطور (الجدول فيه 3)
  await expect(rowsOf).toHaveCount(3);
  // Enter بينزل للسطر اللي تحته، وفي آخر سطر بيزوّد سطر واحد بس
  await page.getByLabel('الكمية 2', { exact: true }).press('Enter');
  await expect(page.getByLabel('الكمية 3', { exact: true })).toBeFocused();
  await page.getByLabel('الكمية 3', { exact: true }).press('Enter');
  await expect(rowsOf).toHaveCount(4);
  await expect(page.getByLabel('الكمية 4', { exact: true })).toBeFocused();
  // السهم لتحت في آخر سطر ما بيزوّدش
  await page.getByLabel('الكمية 4', { exact: true }).press('ArrowDown');
  await expect(rowsOf).toHaveCount(4);
  // السطرين الفاضيين ما بيتحسبوش، ومفيش خطأ أحمر
  await expect(page.getByTestId('opening-stock-total')).toContainText('576.50');
  await expect(page.getByTestId('opening-grid').locator('.bg-danger-soft')).toHaveCount(0);
  await noHorizontalScroll(page);
  await saveWaitsForBoxes(
    page,
    async () => {
      await page.getByTestId('opening-save').click();
      await expect(page.getByText('اتسجل المخزون الافتتاحي (2 صنف)')).toBeVisible();
      await expect(page.getByTestId('opening-step-cash')).toHaveAttribute('aria-current', 'step');
    },
    page.getByTestId('opening-save'),
  );

  // قايمة الخزن ما وصلتش: الحفظ بيقول الخطأ وما بيعدّيش الخطوة
  const cash = (u: URL) => u.pathname.endsWith('/rest/v1/accounts') && u.searchParams.get('kind') === 'eq.cash';
  await page.evaluate((name) => new Promise<void>((ok) => { const o = indexedDB.open(name); o.onsuccess = () => { const tx = o.result.transaction('cache', 'readwrite'); tx.objectStore('cache').delete('cashboxes'); tx.oncomplete = () => { o.result.close(); ok(); }; }; }), DEVICE_DB);
  await page.route(cash, (r) => r.fulfill({ status: 500, json: { message: 'x' } }));
  await page.reload();
  await afterSplash(page);
  await expect(page.getByTestId('opening-step-cash')).toHaveAttribute('aria-current', 'step');
  await expect(page.getByText('ما قدرناش نجيب قايمة الخزن')).toBeVisible({ timeout: 30_000 });
  // رسالة الخطأ القديمة لسه ظاهرة، فلازم نستنى رد المحاولة دي نفسها قبل ما نرجّع الشبكة (LESSONS 20)
  const again = page.waitForResponse((r) => { const u = new URL(r.url()); return cash(u) && !u.searchParams.has('cash_limit'); }); // مش طلب حد الدرج
  await page.getByTestId('opening-save').click();
  expect((await again).status()).toBe(500);
  await expect(page.getByText('ما قدرناش نجيب قايمة الخزن')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('opening-step-cash')).toHaveAttribute('aria-current', 'step');
  await page.unroute(cash);
  await page.getByTestId('opening-save').click();
  // الخزن: كاش الدرج 2000
  await page.getByLabel('كاش الدرج').fill('2000');
  await page.getByTestId('opening-save').click();
  await expect(page.getByText('اتسجلت أرصدة الخزن')).toBeVisible();

  // عميل عليه 300، وعميل دافع عربون 50 (المحل عليه ليه)
  await expect(page.getByTestId('opening-customers')).toBeVisible();
  await page.getByLabel('الاسم 1', { exact: true }).fill('عميل مديون');
  await page.getByLabel('التليفون 1', { exact: true }).fill(`010${String(Date.now()).slice(-8)}`);
  await page.getByLabel('المبلغ 1', { exact: true }).fill('300');
  // Enter في آخر خانة في آخر سطر ← سطر واحد جديد
  await page.getByLabel('الاتجاه 1', { exact: true }).press('Enter');
  await expect(page.getByTestId('opening-customer-row')).toHaveCount(2);
  await page.getByLabel('الاسم 2', { exact: true }).fill('عميل عربون');
  await page.getByLabel('التليفون 2', { exact: true }).fill(`012${String(Date.now()).slice(-8)}`);
  await page.getByLabel('المبلغ 2', { exact: true }).fill('50');
  await page.getByLabel('الاتجاه 2', { exact: true }).selectOption('we_owe');
  await page.getByTestId('opening-save').click();
  await expect(page.getByText('اتسجل 2 رصيد')).toBeVisible();

  // مورد ليه 400 (نستنى خطوة الموردين تظهر: خانات العملاء ليها نفس الأسماء)
  await expect(page.getByTestId('opening-suppliers')).toBeVisible();
  await expect(page.getByTestId('opening-step-suppliers')).toHaveAttribute('aria-current', 'step');
  await page.getByLabel('الاسم 1', { exact: true }).fill('مورد الشاشات');
  await page.getByLabel('المبلغ 1', { exact: true }).fill('400');
  await page.getByTestId('opening-save').click();
  await expect(page.getByText('اتسجل 1 رصيد')).toBeVisible();

  // الشركاء: المحل ده ملوش شركاء ← رسالة بتوديك لصفحة الشركاء، ونتخطّى
  await expect(page.getByTestId('opening-partners')).toContainText('مفيش شركاء متسجلين');
  await page.getByTestId('opening-skip').click();

  // الملخص: 576.50 + 2000 + 250 − 400 = 2426.50
  await expect(page.getByTestId('opening-sum-stock')).toContainText('576.50');
  await expect(page.getByTestId('opening-sum-cash')).toContainText('2,000');
  await expect(page.getByTestId('opening-sum-receivables')).toContainText('250');
  await expect(page.getByTestId('opening-sum-payables')).toHaveText('400');
  await expect(page.getByTestId('opening-sum-capital')).toContainText('2,426.50');
  await expect(page.getByTestId('opening-balanced')).toContainText('متوازن');
  await page.getByTestId('opening-finish').click();
  await expect(page.getByText('خلص جرد المحل')).toBeVisible();
  // المؤشر اختفى، والوضع المالي بيقول نفس الأرقام
  await expect(page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
  await expect(page.getByTestId('opening-card')).toHaveCount(0);
  await page.goto('/#/finance');
  await afterSplash(page);
  await expect(page.getByTestId('kpi-net_worth')).toContainText('2,426.50');
  await expect(page.getByTestId('kpi-inventory')).toContainText('576.50');
  await expect(page.getByTestId('ledger-balanced')).toBeVisible();
});
