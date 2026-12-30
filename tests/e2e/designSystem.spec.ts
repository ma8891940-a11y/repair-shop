import { expect, test, type Page } from '@playwright/test';
import { noHorizontalScroll, prefs, quickIntake, registerShop, uniq } from './helpers';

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
  // أصغر كلام 13، وعنوان الشاشة 28 على الكمبيوتر و22 على الموبايل
  const tiny = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((e) => e.getClientRects().length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13)
      .map((e) => `${e.textContent!.trim().slice(0, 30)} ${getComputedStyle(e).fontSize}`),
  );
  expect(tiny).toEqual([]);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-size', mobile ? '22px' : '28px');
  const css = (name: string) => page.evaluate((n) => {
    const x = document.createElement('i');
    x.style.color = `var(${n})`;
    document.body.append(x);
    const c = getComputedStyle(x).color;
    x.remove();
    return c;
  }, name);
  await expect(page.getByLabel('الموديل')).toHaveCSS('border-top-color', await css('--line-strong'));

  // الخانة المركّزة باينة: حلقة بلون التركيز، مش هالة باهتة
  const accent = await css('--accent');
  await page.getByLabel('الموديل').focus();
  await expect.poll(() => page.getByLabel('الموديل').evaluate((e) => getComputedStyle(e).boxShadow)).toContain(`${accent} 0px 0px 0px 2px`);
  // والخانة الغلط لما يقف عليها: الحلقة بتقوى بلون الخطأ (مش نفس شكلها من غير تركيز)
  const danger = await css('--danger');
  await page.getByLabel('الموديل').evaluate((e) => e.setAttribute('aria-invalid', 'true'));
  await expect.poll(() => page.getByLabel('الموديل').evaluate((e) => getComputedStyle(e).boxShadow)).toContain(`${danger} 0px 0px 0px 2px`);
  await page.getByLabel('الموديل').evaluate((e) => e.removeAttribute('aria-invalid'));
  // شرايح الاختيار
  const chip = await page.getByRole('button', { name: 'Samsung', exact: true }).boundingBox();
  expect(chip!.height).toBeGreaterThanOrEqual(mobile ? 44 : 36);

  const dev = await quickIntake(page, '01012345678', 'عميل النظام');
  expect(await small(page, mobile ? 44 : 36)).toEqual([]);
  // نافذة التقويم: كل زرار فيها (الأيام والأسهم والإغلاق) 44، والتركيز بالكيبورد عليه إطار
  await page.getByRole('button', { name: 'اختار من النتيجة' }).first().click();
  const picker = page.getByRole('dialog');
  await expect(page.getByTestId('date-picker')).toBeVisible();
  await expect.poll(() => picker.evaluate((d) => [...d.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetHeight < 44).length)).toBe(0);
  await page.keyboard.press('Tab');
  await expect(picker.locator('button:focus-visible')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Escape');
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

test('الإعدادات ← المظهر: الأربع أشكال بتتختار وبتفضل بعد إعادة الفتح', async ({ page }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  await registerShop(page, uniq('theme'));
  const open = async () => {
    await page.goto('/#/settings');
    await page.getByRole('tab', { name: 'المظهر' }).click();
  };
  await open();
  const pick = page.getByRole('radiogroup', { name: 'الوضع' });
  await expect(pick.getByRole('radio')).toHaveText(['فاتح', 'داكن', 'لبني', 'رمادي']);
  for (const [name, id] of [['لبني', 'labni'], ['رمادي', 'ramadi'], ['داكن', 'dark'], ['فاتح', 'light']]) {
    await pick.getByRole('radio', { name }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', id);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', id);
    await open();
    await expect(pick.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
  }
  // العنوان والاختيارات مش فوق بعض، وكل اسم سطر واحد، على أصغر موبايل بالعربي والإنجليزي
  await page.setViewportSize({ width: 360, height: 800 });
  for (const lang of ['ar', 'en']) {
    await page.evaluate((l) => localStorage.setItem('lang', l), lang);
    await page.reload();
    await page.getByRole('tab', { name: lang === 'ar' ? 'المظهر' : 'Appearance' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const bad = await page.getByRole('radiogroup').first().evaluate((g) => {
      const seg = g.getBoundingClientRect();
      const r = document.createRange();
      r.selectNodeContents(g.previousElementSibling!);
      const hit = [...r.getClientRects()].some((x) => x.left < seg.right && x.right > seg.left && x.top < seg.bottom && x.bottom > seg.top);
      const wrapped = [...g.querySelectorAll('[role=radio]')].filter((b) => b.scrollWidth > b.clientWidth + 1 || (b.lastElementChild as HTMLElement).offsetHeight > 26).map((b) => b.textContent);
      return { hit, wrapped, out: seg.left < 0 || seg.right > 360 };
    });
    expect(bad, lang).toEqual({ hit: false, wrapped: [], out: false });
    await noHorizontalScroll(page);
  }
});
