import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// صاحب محل بفرعين: مبدّل الفروع كان بيزق الشريط اللي فوق بره الشاشة (407 على شاشة 390)
test('الشريط اللي فوق بمبدّل الفروع: مفيش سحب أفقي، وكل الأزرار ظاهرة وبتتداس', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  const phone = info.project.name.startsWith('mobile');
  await registerShop(page, uniq('hdr'), 'محل تجريبي', { branches: [{ name: 'الفرع الرئيسي بوسط البلد' }, { name: 'فرع المعادي' }] });

  const check = async (what: string) => {
    const m = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const items = [...document.querySelectorAll<HTMLElement>('header button, header select')].filter((el) => el.offsetWidth);
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return `${el.getAttribute('data-testid') ?? el.getAttribute('aria-label')} ${Math.round(r.left)}..${Math.round(r.right)}`;
      };
      const bad = items.filter((el) => {
        const r = el.getBoundingClientRect();
        // مبدّل الفروع على الكمبيوتر: الضغطة للغلاف اللي حواليه
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.left < 0 || r.right > w || r.width < 28 || !hit || !(el.contains(hit) || (el.tagName === 'SELECT' && hit.contains(el)));
      });
      return { client: w, scroll: document.documentElement.scrollWidth, bad: bad.map(box), all: items.map(box) };
    });
    console.log('HEADER', what, JSON.stringify(m));
    expect.soft(m.scroll, `${what}: عرض الصفحة`).toBe(m.client);
    expect.soft(m.bad, `${what}: أزرار بره الشاشة أو متغطية`).toEqual([]);
  };

  for (const w of phone ? [360, 390, 414] : [1280]) {
    await page.setViewportSize({ width: w, height: phone ? 844 : 800 });
    for (const [name, hash] of [['home', '/#/'], ['finance', '/#/finance'], ['reports', '/#/reports']]) {
      await page.goto(hash);
      await page.reload();
      await afterSplash(page);
      const sw = page.getByTestId('branch-switcher');
      await expect(sw).toBeVisible();
      await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'online');
      for (const label of ['كل الفروع', 'الفرع الرئيسي بوسط البلد']) {
        await sw.selectOption({ label });
        await page.waitForTimeout(500);
        await check(`${w} ${name} ${label}`);
      }
      if (w === 390 || w === 1280) {
        await page.screenshot({ path: `test-results/screens/${info.project.name}-header-${name}-${w}.png`, animations: 'disabled' });
        await page.locator('header').screenshot({ path: `test-results/screens/${info.project.name}-header-bar-${name}-${w}.png`, animations: 'disabled' });
      }
    }
  }
});
