import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// 50.8: ستيكر الجهاز في المصمم: أول نوع، وبيبدأ بشكل الاستيكر الحالي ← حقل بره الستيكر مرفوض ← تحريك حقل والحفظ (بضغطتين) ← الطباعة بمكانه ← رجّع الافتراضي = الشكل القديم
test('ستيكر الجهاز في المصمم: 8 حقول ← بره الستيكر مرفوض ← تحريك العميل والحفظ مرة واحدة ← الطباعة ← رجّع الافتراضي', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const mobile = info.project.name.startsWith('mobile');
  // تعريف الانتهاء: الشكل على 390px للموبايل
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });
  const shot = (name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png`, fullPage: true });
  const email = uniq('sticker');
  await registerShop(page, email, 'محل الستيكر');
  const devUrl = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل الستيكر');
  await page.getByLabel('التكلفة النهائية').fill('700');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '200');
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل', exact: true }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  const sticker = devUrl.replace('/devices/', '/print/sticker/');

  // من غير قالب: الاستيكر القديم
  await page.goto(sticker);
  await expect(page.getByTestId('sticker-order')).toBeVisible();

  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await page.getByRole('tab', { name: 'الطابعات ومصمم الطباعة' }).click();
  const d = page.getByTestId('print-designer');
  await expect(d.getByTestId('tpl-doc').locator('option').first()).toHaveText('ستيكر الجهاز');
  await d.getByTestId('tpl-doc').selectOption('sticker');
  // 50.10أ: رقم الطلب والعميل والتليفون والجهاز والعطل، والفلوس التلاتة
  await expect(d.getByTestId('tpl-field')).toHaveCount(8);
  // المعاينة فيها الستيكر فعلًا (بمسودة المصمم)
  // 50.10ب: المعاينة جوه المصمم نفسه بالجهاز التجريبي، وبالمقاس الحقيقي (40 مم)
  const pv = d.getByTestId('tpl-preview').getByTestId('sticker-preview');
  await expect(pv.locator('[data-field=customer]')).toHaveText('أحمد محمود');
  // ×1 = المقاس الحقيقي (الافتراضي ×2 عشان اللمس)
  await d.getByTestId('tpl-zoom-1').click();
  expect(Math.round((await pv.boundingBox())!.width)).toBe(Math.round((40 * 96) / 25.4));
  // الافتتاحية جوه الإطار خلصت قبل الصورة
  await shot('designer');

  // حقل بره الستيكر: رسالة ومن غير حفظ
  // الأرقام في "متقدم"
  await expect(d.getByLabel('من الشمال (مم) اسم العميل')).toHaveCount(0);
  await d.getByTestId('tpl-advanced').click();
  await d.getByLabel('من الشمال (مم) اسم العميل').fill('39');
  await d.getByTestId('tpl-save').click();
  await expect(d.getByTestId('tpl-error')).toContainText('بره الستيكر');
  await expect(page.getByText('اتحفظ القالب')).toHaveCount(0);

  // تحريك العميل والحفظ بضغطتين: قالب واحد بس
  await d.getByLabel('من الشمال (مم) اسم العميل').fill('5');
  await d.getByLabel('العرض اسم العميل').fill('30');
  await d.getByTestId('tpl-save').dblclick();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await expect(d.getByTestId('tpl-error')).toHaveCount(0);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const n = await db.query(`select count(*)::int as n from print_templates t join profiles p on p.shop_id = t.shop_id where p.email = $1 and t.doc = 'sticker' and t.deleted_at is null`, [email]);
    expect(n.rows[0].n).toBe(1);
  } finally {
    await db.end();
  }

  // الطباعة: الحقل في مكانه، والفلوس باسمها
  await page.goto(sticker);
  const s = page.getByTestId('sticker');
  await expect(s.locator('[data-field=customer]')).toHaveText('عميل الستيكر');
  expect(await s.locator('[data-field=customer]').evaluate((e) => [(e as HTMLElement).style.left, (e as HTMLElement).style.width])).toEqual(['5mm', '30mm']);
  // اسم المبلغ فوقه في سطر لوحده
  await expect(s.locator('[data-field=price] > span').first()).toHaveText('التكلفة');
  await expect(s.locator('[data-field=price]')).toContainText('700');
  await expect(s.locator('[data-field=remaining]')).toContainText('500');
  await expect(page.getByTestId('sticker-order')).toHaveCount(0);
  const dev = s.locator('[data-field=device]');
  await expect(dev).toHaveText('Samsung A35');
  // الجهاز والعطل كل واحد في سطر بعرض الستيكر
  expect(await dev.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await expect(s.locator('[data-field=issue]')).toHaveText('شاشة مكسورة');
  expect(await dev.evaluate((e) => [getComputedStyle(e).direction, getComputedStyle(e).textAlign])).toEqual(['ltr', 'right']);
  // الفلوس باسمها داخلة في مكانها (مش نازلة سطر ومستخبية)
  for (const k of ['price', 'paid', 'remaining'])
    expect(await s.locator(`[data-field=${k}]`).evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), k).toBe(true);
  // من غير رسايل "اتحفظ" فوق الستيكر في الصورة
  await page.reload();
  await afterSplash(page);
  await expect(s.locator('[data-field=customer]')).toHaveText('عميل الستيكر');
  await shot('sticker');

  await page.goto('/#/settings?tab=print');
  await afterSplash(page);
  await expect(page.getByTestId('sticker-from-template')).toBeVisible();
  await page.getByTestId('sticker-from-template').getByRole('link').click();
  await expect(page.getByTestId('print-designer').getByTestId('tpl-doc')).toHaveValue('sticker');
  await expect(page.getByTestId('tpl-field')).toHaveCount(8);

  // رجّع الافتراضي: الاستيكر القديم بالظبط
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await page.getByRole('tab', { name: 'الطابعات ومصمم الطباعة' }).click();
  await page.getByTestId('print-designer').getByTestId('tpl-doc').selectOption('sticker');
  await page.getByTestId('print-designer').getByTestId('tpl-reset').click();
  await expect(page.getByText('رجع القالب الافتراضي')).toBeVisible();
  await page.goto(sticker);
  await expect(page.getByTestId('sticker-order')).toBeVisible();
  await page.goto('/#/settings?tab=print');
  await afterSplash(page);
  await expect(page.getByTestId('sticker-preview')).toBeVisible();
  await expect(page.getByTestId('sticker-from-template')).toHaveCount(0);
});
