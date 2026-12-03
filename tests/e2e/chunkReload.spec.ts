import { expect, test, type Page } from '@playwright/test';
import { prefs } from './helpers';

// WORKBOARD R4: بعد ديبلوي جديد ملف الشاشة القديم بيبقى مش موجود (404). الصفحة عمرها ما تفضى:
// مرة واحدة = إعادة تحميل وبعدها الشاشة بتفتح، ودايمًا = إعادة تحميل واحدة بس (من غير لفّة) وبعدها رسالة واضحة
test.use({ serviceWorkers: 'block' });
const FILE = /RegisterWizard[^/]*\.(?:js|tsx)(?:\?|$)/;

async function open(page: Page, failTimes: number) {
  let failed = 0;
  // عدد مرات تحميل الصفحة نفسها (بيتسجل أول ما المستند يبدأ، من غير ما يعتمد على توقيت حدث load)
  await page.addInitScript(() => sessionStorage.setItem('__docs', String(Number(sessionStorage.getItem('__docs') ?? 0) + 1)));
  await page.route(FILE, (r) => (failed < failTimes ? (failed++, r.fulfill({ status: 404, body: 'gone' })) : r.continue()));
  await page.goto('/#/register');
  return { loads: () => page.evaluate(() => Number(sessionStorage.getItem('__docs'))), failed: () => failed };
}

test('ملف شاشة اتشال بعد ديبلوي: إعادة تحميل مرة واحدة والشاشة بتفتح', async ({ page }, info) => {
  await prefs(page, info);
  const r = await open(page, 1);
  await expect(page.getByText('بيانات المحل').first()).toBeVisible({ timeout: 20_000 });
  expect(r.failed()).toBe(1);
  expect(await r.loads()).toBe(2);
  await expect(page.getByTestId('app-error')).toHaveCount(0);
});

test('ملف شاشة مش موجود خالص: إعادة تحميل واحدة بس، وبعدها رسالة "فيه نسخة جديدة" مش صفحة فاضية', async ({ page }, info) => {
  await prefs(page, info);
  const r = await open(page, 99);
  const msg = page.getByTestId('app-error');
  await expect(msg).toBeVisible({ timeout: 20_000 });
  await expect(msg).toHaveAttribute('data-kind', 'chunk');
  await expect(msg).toContainText('فيه نسخة جديدة من البرنامج');
  await expect(msg.getByTestId('app-error-reload')).toBeVisible();
  // من غير لفّة: بعد الرسالة ما فيش تحميل تاني لوحده
  await page.waitForTimeout(3000);
  expect(await r.loads()).toBe(2);
  expect(r.failed()).toBe(2);
});
