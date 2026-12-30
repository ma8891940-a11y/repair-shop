import { expect, test, type Page } from '@playwright/test';
import { prefs, quickIntake, registerShop, uniq } from './helpers';

// نظام «كارت الجهاز» (docs/DESIGN.md): مقاس اللمس، وحدود الخانات، والحواف، وعلامة الحالة، والأوضاع الأربعة.

/** أزرار وخانات src/ui الظاهرة اللي ارتفاعها أقل من min */
const small = (page: Page, min: number) =>
  page.evaluate(
    (m) =>
      [...document.querySelectorAll<HTMLElement>('button[data-variant], .rounded-control:is(input, select, textarea)')]
        .filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < m - 0.5)
        .map((e) => `${e.tagName} "${(e.textContent || e.getAttribute('aria-label') || e.id).trim().slice(0, 30)}" ${e.getBoundingClientRect().height}`),
    min,
  );

test('المكونات: اللمس 44 على الموبايل، وحد الخانة باين، والكارت حوافه 6، وعلامة الحالة بلون مجموعتها في الأوضاع الأربعة', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  await registerShop(page, uniq('ds'));
  const mobile = info.project.name.startsWith('mobile');
  await page.goto('/#/intake');
  const phone = page.locator('#intake-phone');
  await expect(phone).toBeVisible();
  expect(await small(page, mobile ? 44 : 36)).toEqual([]);
  const css = (name: string) => page.evaluate((n) => {
    const x = document.createElement('i');
    x.style.color = `var(${n})`;
    document.body.append(x);
    const c = getComputedStyle(x).color;
    x.remove();
    return c;
  }, name);
  await expect(page.getByLabel('الموديل')).toHaveCSS('border-top-color', await css('--line-strong'));

  const dev = await quickIntake(page, '01012345678', 'عميل النظام');
  expect(await small(page, mobile ? 44 : 36)).toEqual([]);
  // خطوط الخلفية مش جوه شاشات الشغل
  await expect(page.getByTestId('stage-bg')).toHaveCount(0);
  const badge = page.locator('[data-status="received"]').first();
  for (const theme of ['light', 'dark', 'labni', 'ramadi']) {
    await page.evaluate((t) => localStorage.setItem('theme', t), theme);
    await page.goto(dev);
    await page.reload();
    await expect(badge).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(badge).toHaveCSS('color', await css('--tag-work'));
    await expect(badge).toHaveCSS('background-color', await css('--tag-work-bg'));
    await expect(page.locator('.glass.rounded-card').first()).toHaveCSS('border-top-left-radius', '6px');
  }
});
