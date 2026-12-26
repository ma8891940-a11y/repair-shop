// 0104: وردية الخزنة على المتصفح: السلوك الافتراضي الحقيقي (الوردية مطلوبة)، والفتح والقفل بفرق، والملخص، والحد
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { addCapital, fillAmount, noHorizontalScroll, prefs, registerShop, uniq } from './helpers';

const shot = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-shift-${name}.png`, fullPage: true });
const box = (page: Page) => page.getByTestId('drawer-card').filter({ hasText: 'كاش الدرج' });

/** إضافة رأس مال متوقع تترفض: النافذة بتفضل مفتوحة بالرسالة */
async function tryCapital(page: Page, amount: string) {
  await page.goto('/#/finance');
  await page.getByRole('button', { name: 'إضافة رأس مال', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('الخزنة').selectOption({ label: 'كاش الدرج' });
  await fillAmount(dlg, amount);
  await dlg.getByLabel('السبب').fill('اختبار');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  return dlg;
}

test('وردية: كاش من غيرها مرفوض، وبعد الفتح بيتسجل، والقفل بفرق وملخص مطبوع', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('shift'), 'محل الوردية', { shift: true });
  const card = page.getByTestId('shift-cards');
  await expect(card).toContainText('مفيش وردية مفتوحة');
  await shot(page, info, 'dashboard-none');

  // من غير وردية: رسالة بتقول يعمل إيه، ومفيش حاجة اتسجلت
  const op = await tryCapital(page, '1000');
  await expect(op).toContainText('مفيش وردية مفتوحة على «كاش الدرج»');
  await shot(page, info, 'refused');

  await page.goto('/#/drawer');
  await page.reload();
  await expect(box(page).getByTestId('drawer-expected')).toContainText('0');
  await box(page).getByRole('button', { name: 'فتح وردية' }).click();
  const dlg = page.getByRole('dialog');
  // مدخلات غلط: فاضي وسالب وحروف
  for (const bad of ['', '-5', 'abc']) {
    await dlg.getByRole('textbox').first().fill(bad);
    await page.getByTestId('shift-next').click();
    await expect(dlg.getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('shift-review')).toHaveCount(0);
  }
  await dlg.getByRole('textbox').first().fill('0');
  await page.getByTestId('shift-next').click();
  await expect(page.getByTestId('shift-review')).toBeVisible();
  // ضغطتين ورا بعض: وردية واحدة
  await page.getByTestId('shift-confirm').dblclick();
  await expect(dlg).toHaveCount(0);
  const cur = box(page).getByTestId('shift-current');
  await expect(cur).toContainText('محمود حسن');
  await expect(cur.getByTestId('shift-moves')).toHaveText('0');

  await addCapital(page, '1000');
  await page.goto('/#/drawer');
  await expect(cur.getByTestId('shift-in')).toContainText('1,000');
  await expect(cur.getByTestId('shift-moves')).toHaveText('1');
  await noHorizontalScroll(page);
  await shot(page, info, 'open');

  // القفل بعجز 10: المتوقع والفرق قبل التأكيد، والرجوع للعدّ ما بيقفلش
  await box(page).getByRole('button', { name: 'قفل الوردية' }).click();
  await dlg.getByRole('textbox').first().fill('٩٠٠');
  await page.getByTestId('shift-next').click();
  await expect(page.getByTestId('shift-review')).toContainText('-100');
  await dlg.getByRole('button', { name: 'عدّ تاني' }).click();
  await dlg.getByRole('textbox').first().fill('990');
  await dlg.getByLabel('البيان').fill('ناقص عشرة');
  await page.getByTestId('shift-next').click();
  await expect(page.getByTestId('shift-review')).toContainText('1,000');
  await expect(page.getByTestId('shift-review')).toContainText('-10');
  await shot(page, info, 'review');
  await page.getByTestId('shift-confirm').dblclick();
  await expect(page.getByTestId('shift-result')).toContainText('-10');
  await shot(page, info, 'result');

  await page.getByTestId('shift-print').click();
  const paper = page.getByTestId('print-shift');
  await expect(paper).toContainText('ملخص قفل وردية');
  for (const x of ['محمود حسن', 'عجز', '990', '1,000', 'ناقص عشرة']) await expect(paper).toContainText(x);
  await expect(paper).not.toContainText('اختياري');
  await shot(page, info, 'print');

  // تقفيل واحد في السجل، والدرج رجع من غير وردية ورصيده المعدود
  await page.goto('/#/drawer');
  await expect(box(page).getByTestId('drawer-expected')).toContainText('990');
  await expect(box(page).getByTestId('shift-current')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'طباعة الملخص' })).toHaveCount(1);
  await shot(page, info, 'closed');
});

test('الإعدادات: حد الخزنة بينبّه، ولو المحل اختار المنع بيمنع', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('shift-lim'));
  await page.goto('/#/settings?tab=ledger');
  const st = page.getByTestId('shift-settings');
  const limit = st.getByLabel('حد كاش الدرج');
  await limit.fill('-1');
  await page.getByTestId('shift-save').click();
  await expect(st.getByRole('alert')).toBeVisible();
  await limit.fill('500');
  await page.getByTestId('shift-save').click();
  await expect(st.getByRole('alert')).toHaveCount(0);
  await expect(limit).toHaveValue('500');
  await noHorizontalScroll(page);
  await st.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-shift-settings.png` });

  await addCapital(page, '600');
  await page.goto('/#/drawer');
  await expect(box(page).getByTestId('drawer-over')).toContainText('500');
  await shot(page, info, 'over');

  await page.goto('/#/settings?tab=ledger');
  await st.getByRole('checkbox').last().click();
  await page.getByTestId('shift-save').click();
  await expect(page.getByText('اتحفظ').first()).toBeVisible();
  const op = await tryCapital(page, '1');
  await expect(op).toContainText('تعدّي الحد (500)');
});
