import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// 50.7د: محل جديد فاضي (من غير أجهزة ولا بيع ولا سندات ولا أصناف): المعاينة في المصمم شغالة بالبيانات التجريبية، ومن غير أي كتابة في القاعدة
test('المعاينة من غير بيانات: الإيصال والفاتورة والستيكر والبيع والسند والكشف والباركود بالبيانات التجريبية', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const mobile = info.project.name.startsWith('mobile');
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });
  const email = uniq('sample');
  await registerShop(page, email, 'محل جديد');
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');
  const frame = page.frameLocator('[data-testid=tpl-preview]');
  await expect(d).not.toContainText('المعاينة بتظهر بعد أول جهاز');

  const cases: [string, string, string][] = [
    ['receipt', 'print-receipt', 'أحمد محمود'],
    ['invoice', 'print-invoice', 'أحمد محمود'],
    ['sale', 'print-sale', 'شاحن 20 وات'],
    ['voucher', 'print-voucher', 'أحمد محمود'],
    // الكشف على أول خزنة حقيقية (موجودة من أول يوم)، فاضي برصيد صفر
    ['statement', 'print-statement', 'الرصيد الافتتاحي'],
  ];
  for (const [doc, testid, text] of cases) {
    await d.getByTestId('tpl-doc').selectOption(doc);
    await expect(frame.getByTestId(testid)).toContainText(text);
    // الشريط الغامق فوق معاينة الإيصال: الصفحة البيضا بتبدأ من أول الإطار
    if (doc === 'receipt') expect(await frame.locator('div.min-h-dvh').first().evaluate((e) => getComputedStyle(e).display)).toBe('flow-root');
  }
  await d.getByTestId('tpl-doc').selectOption('barcode');
  await expect(frame.getByTestId('barcode-name').first()).toHaveText('شاحن 20 وات');
  await d.getByTestId('tpl-doc').selectOption('sticker');
  // معاينة الستيكر = مسودة المصمم (القالب الحر من الإعدادات) بالجهاز التجريبي
  await expect(d.getByTestId('tpl-preview').getByTestId('sticker-preview').locator('[data-field=customer]')).toHaveText('أحمد محمود');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-sample-designer.png`, fullPage: true });

  // ولا وثيقة اتجمّدت ولا حاجة اتكتبت
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const r = await db.query(
      `select (select count(*) from print_documents x where x.shop_id = p.shop_id)::int as docs, (select count(*) from devices x where x.shop_id = p.shop_id)::int as devices
       from profiles p where p.email = $1`,
      [email],
    );
    expect(r.rows[0]).toEqual({ docs: 0, devices: 0 });
  } finally {
    await db.end();
  }
});
