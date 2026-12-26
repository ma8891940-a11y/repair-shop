import { expect, test, type Page } from '@playwright/test';
import { activateInvite, afterSplash, noHorizontalScroll, prefs, registerShop, uniq } from './helpers';

// المساعد والفيديوهات والمجتمع اتشالوا: مفيش بند ليهم في أي قايمة، والرابط القديم المحفوظ بيفتح الرئيسية
// (مدير التسويق ملوش لوحة تحكم أصلًا، فبيروح لتذكيرات التسويق)
const OLD = ['assistant', 'videos', 'community'];
const NAMES = /المساعد|الفيديوهات|المجتمع/;

/** فتح الرابط من الأول (زي رابط محفوظ في المتصفح)، مش تنقل جوه البرنامج */
async function openFresh(page: Page, path: string) {
  await page.goto('about:blank');
  await page.goto(`/#/${path}`);
  await afterSplash(page);
}

async function oldLinksLand(page: Page, heading: string, url: RegExp) {
  for (const p of OLD) {
    await openFresh(page, p);
    await expect(page, p).toHaveURL(url);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first(), p).toBeVisible();
    await expect(page.getByTestId('app-error'), p).toHaveCount(0);
  }
}

async function noEntries(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole('button', { name: 'المزيد' }).click();
  const nav = page.getByTestId(mobile ? 'more-nav' : 'side-nav');
  await expect(nav).toBeVisible();
  // كل المجموعات مفتوحة، عشان بند مستخبي ما يعديش
  const closed = nav.locator('button[aria-expanded="false"]');
  while (await closed.count()) await closed.first().click();
  expect(await nav.getByRole('link').count()).toBeGreaterThan(0);
  await expect(nav.getByRole('link', { name: NAMES })).toHaveCount(0);
  if (mobile) await page.keyboard.press('Escape');
}

test('الروابط القديمة بتفتح الرئيسية لكل الأدوار ومن غير نت، ومفيش بند في القايمة', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  await prefs(page, info);
  const crashes: string[] = [];
  const watch = (p: Page) => p.on('pageerror', (e) => crashes.push(e.message));
  watch(page);
  const mobile = info.project.name.startsWith('mobile');
  await registerShop(page, uniq('removed'), 'محل تجريبي');
  await oldLinksLand(page, 'لوحة التحكم', /#\/$/);
  await noEntries(page, mobile);

  // تبويب المساعد القديم في الإعدادات: التبويب الافتراضي، مش صفحة فاضية
  await openFresh(page, 'settings?tab=assistant');
  await expect(page.getByRole('tab', { name: 'هوية المحل' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toBeVisible();
  await expect(page.getByRole('tab', { name: NAMES })).toHaveCount(0);

  for (const [role, heading, url] of [
    ['reception', 'لوحة التحكم', /#\/$/],
    ['technician', 'لوحة التحكم', /#\/$/],
    ['marketing', 'تذكيرات التسويق', /#\/marketing$/],
  ] as const) {
    await page.goto('/#/users');
    const em = uniq(role);
    await page.getByLabel('الاسم').fill(role);
    await page.getByLabel('الإيميل').fill(em);
    await page.getByLabel('الدور').selectOption(role);
    await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: em })).toBeVisible();
    const S = await activateInvite(browser, info, em, heading);
    watch(S.page);
    await oldLinksLand(S.page, heading, url);
    await noEntries(S.page, mobile);
    // مدير التسويق: المظهر بس (الطابعات والتنبيهات السيرفر بيرفضهم لدوره)
    if (role === 'marketing') {
      await openFresh(S.page, 'settings');
      await expect(S.page.getByRole('tab')).toHaveText(['المظهر']);
    }
    await noHorizontalScroll(S.page);
    await S.ctx.close();
  }

  // البرنامج المتسطّب بيفتح من الكاش من غير نت (الـ service worker في نسخة الإنتاج بس)
  if (process.env.E2E_PROD) {
    await page.goto('/#/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
    await page.context().setOffline(true);
    await oldLinksLand(page, 'لوحة التحكم', /#\/$/);
    await page.context().setOffline(false);
  }
  expect(crashes).toEqual([]);
});

test('صور للمراجعة: القايمة و"المزيد" والرابط القديم', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  await registerShop(page, uniq('rm-shots'), 'محل تجريبي');
  const mobile = info.project.name.startsWith('mobile');
  const width = mobile ? 390 : 1280;
  // من غير محاكاة الموبايل، عشان الصورة بعرضها الحقيقي
  const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, viewport: { width, height: 1000 }, isMobile: false, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await prefs(p, info);
  const shot = (n: string) => p.screenshot({ path: `test-results/screens/${info.project.name}-removed-${n}-${width}.png`, animations: 'disabled' });
  await openFresh(p, 'videos');
  await p.waitForTimeout(1500);
  await shot('old-link');
  if (mobile) await p.getByRole('button', { name: 'المزيد' }).click();
  const repair = p.getByTestId(mobile ? 'more-group-repair' : 'nav-group-repair').locator('button[aria-expanded="false"]');
  if (await repair.count()) await repair.click();
  await p.waitForTimeout(500);
  await shot(mobile ? 'more' : 'sidebar');
  await ctx.close();
});
