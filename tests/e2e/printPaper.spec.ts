import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const pageRule = (page: Page) => page.evaluate(() => [...document.querySelectorAll('style')].map((x) => x.textContent ?? '').find((x) => x.includes('@page')) ?? '');

// 50.7أ: مقاس الورقة لكل قالب: مخصوص (A5) للفاتورة ← مقاس غلط مرفوض ← رول 58 للإيصال الحراري ← ضغطتين على "احفظ" = قالب واحد
test('مقاس الورقة: فاتورة A5 مخصوص ← مقاس غلط مرفوض ← إيصال رول 58 ← "من الطابعة" بيرجّع المعتاد', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  const email = uniq('paper');
  await registerShop(page, email, 'محل المقاسات');
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');
  const frame = page.frameLocator('[data-testid=tpl-preview]');

  // فاتورة التسليم: من غير اختيار = المعتاد (A4)، ومقاس مخصوص 148×210
  await d.getByTestId('tpl-doc').selectOption('invoice');
  await expect(d.getByTestId('tpl-paper')).toHaveValue('');
  await d.getByTestId('tpl-paper').selectOption('custom');
  // مقاس غلط (عرض 10 مم): رسالة ومن غير حفظ
  await d.getByTestId('tpl-paper-w').fill('10');
  await d.getByTestId('tpl-paper-h').fill('210');
  await d.getByTestId('tpl-save').click();
  await expect(d.getByTestId('tpl-error')).toContainText('مقاس');
  await expect(page.getByText('اتحفظ القالب')).toHaveCount(0);
  await d.getByTestId('tpl-paper-w').fill('148');
  await expect(d.getByTestId('tpl-error')).toHaveCount(0);
  // المعاينة بالمقاس الجديد قبل الحفظ
  await expect.poll(async () => frame.locator('style').evaluateAll((els) => els.map((x) => x.textContent ?? '').join(' '))).toContain('148mm 210mm');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-paper-designer.png`, fullPage: true });
  await d.getByTestId('tpl-save').dblclick();
  await expect(page.getByText('اتحفظ القالب')).toHaveCount(1);
  await expect(d.getByTestId('tpl-error')).toHaveCount(0);

  // الطباعة الحقيقية (بالجهاز التجريبي) بالمقاس المحفوظ
  await page.goto('/#/print/invoice/sample');
  await expect(page.getByTestId('print-invoice')).toBeVisible();
  expect(await pageRule(page)).toContain('size: 148mm 210mm');

  // الإيصال الحراري: رول 58
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await d.getByTestId('tpl-doc').selectOption('receipt');
  await d.getByTestId('tpl-paper').selectOption('58');
  await d.getByTestId('tpl-save').click();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await page.goto('/#/print/receipt/sample?preview=1');
  await expect(page.getByTestId('print-receipt')).toBeVisible();
  expect(await pageRule(page)).toContain('size: 58mm auto');

  // الفاتورة بعد الرجوع: المقاس المحفوظ ظاهر، و"من الطابعة" بيشيله
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await d.getByTestId('tpl-doc').selectOption('invoice');
  await expect(d.getByTestId('tpl-paper')).toHaveValue('custom');
  await expect(d.getByTestId('tpl-paper-w')).toHaveValue('148');
  await d.getByTestId('tpl-paper').selectOption('');
  // استنى الحفظ نفسه: رسالة "اتحفظ القالب" من الحفظ اللي فات ممكن تكون لسه ظاهرة، فالقاعدة كانت بتتقري قبل الحفظ
  const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/print_templates') && r.request().method() !== 'GET');
  await d.getByTestId('tpl-save').click();
  expect((await saved).ok()).toBe(true);

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const r = await db.query(
      `select t.doc, t.layout from print_templates t join profiles p on p.shop_id = t.shop_id where p.email = $1 and t.deleted_at is null and t.is_default order by t.doc`,
      [email],
    );
    // قالب واحد لكل نوع (الضغطتين ما كرروش)، والفاتورة من غير مقاس، والإيصال رول 58
    expect(r.rows.map((x) => [x.doc, x.layout.paper ?? null])).toEqual([
      ['invoice', null],
      ['receipt', { kind: '58' }],
    ]);
  } finally {
    await db.end();
  }
});
