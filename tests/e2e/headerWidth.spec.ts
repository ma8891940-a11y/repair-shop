import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const LONG = 'الفرع الرئيسي بوسط البلد';
const SCREENS = [['home', '/#/'], ['finance', '/#/finance'], ['reports', '/#/reports']] as const;

// صاحب محل بفرعين: مبدّل الفروع كان بيزق الشريط اللي فوق بره الشاشة (407 على شاشة 390)
for (const branches of [2, 1]) {
  test(`الشريط اللي فوق (عدد الفروع ${branches}): مفيش سحب أفقي، وكل الأزرار ظاهرة وبتتداس`, async ({ page, browser }, info) => {
    test.setTimeout(240_000);
    await prefs(page, info);
    const phone = info.project.name.startsWith('mobile');
    await registerShop(page, uniq('hdr'), 'محل تجريبي', branches === 2 ? { branches: [{ name: LONG }, { name: 'فرع المعادي' }] } : {});
    const sw = page.getByTestId('branch-switcher');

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
        // أيقونة اتعصرت لحد ما اختفت (العدسة في البحث)
        bad.push(...items.filter((el) => [...el.querySelectorAll('svg')].some((i) => i.getBoundingClientRect().width < 12)));
        return { client: w, scroll: document.documentElement.scrollWidth, bad: bad.map(box), all: items.map(box) };
      });
      console.log('HEADER', what, JSON.stringify(m));
      expect.soft(m.scroll, `${what}: عرض الصفحة`).toBe(m.client);
      expect.soft(m.client, `${what}: عرض الشاشة`).toBe(page.viewportSize()!.width);
      expect.soft(m.bad, `${what}: أزرار بره الشاشة أو متغطية`).toEqual([]);
    };

    for (const lang of ['ar', 'en']) {
      await page.evaluate((l) => localStorage.setItem('lang', l), lang);
      for (const w of phone ? [360, 390, 414] : [1280]) {
        await page.setViewportSize({ width: w, height: phone ? 844 : 800 });
        for (const [name, hash] of SCREENS) {
          await page.goto(hash);
          await page.reload();
          await afterSplash(page);
          await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
          await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'online');
          if (branches === 1) {
            await expect(sw).toHaveCount(0);
            await check(`${lang} ${w} ${name} فرع واحد`);
            continue;
          }
          for (const o of ['all', { label: LONG }]) {
            await sw.selectOption(o);
            await page.waitForTimeout(400);
            await check(`${lang} ${w} ${name} ${o === 'all' ? 'كل الفروع' : 'فرع باسم طويل'}`);
          }
        }
      }
    }
    // مؤشر الاتصال بيعرض أكتر وهو مش "متصل": عملية مرفوضة، وبعدها النت فاصل
    if (phone) {
      await page.evaluate(
        () =>
          new Promise<void>((ok, no) => {
            const r = indexedDB.open('warsha');
            r.onerror = () => no(r.error);
            r.onsuccess = () => {
              const tx = r.result.transaction('outbox', 'readwrite');
              tx.objectStore('outbox').add({ id: 'hdr-test', seq: 1, kind: 'note', payload: {}, createdAt: Date.now(), tries: 1, status: 'failed', lastError: 'test' });
              tx.oncomplete = () => (r.result.close(), ok());
              tx.onerror = () => no(tx.error);
            };
          }),
      );
      for (const lang of ['en', 'ar']) {
        await page.evaluate((l) => localStorage.setItem('lang', l), lang);
        await page.reload();
        await afterSplash(page);
        for (const state of ['failed', 'offline']) {
          await page.context().setOffline(state === 'offline');
          await expect(page.getByTestId('connection')).toHaveAttribute('data-state', state);
          for (const w of [360, 390]) {
            await page.setViewportSize({ width: w, height: 844 });
            await page.waitForTimeout(400);
            await check(`${lang} ${w} ${state} (فروع ${branches})`);
            if (w === 390 && lang === 'ar' && branches === 2) await page.locator('header').screenshot({ path: `test-results/screens/${info.project.name}-header-bar-${state}-390.png`, animations: 'disabled' });
          }
        }
        await page.context().setOffline(false);
      }
    }
    if (branches === 1) return;

    // صور للمراجعة: من غير محاكاة الموبايل، لأنها بتصغّر الصفحة لو أعرض من الشاشة
    const width = phone ? 390 : 1280;
    const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, isMobile: false, deviceScaleFactor: 1, viewport: { width, height: 800 } });
    const p2 = await ctx.newPage();
    await prefs(p2, info);
    for (const [name, hash] of SCREENS) {
      await p2.goto(hash);
      await p2.reload();
      await afterSplash(p2);
      await expect(p2.getByTestId('connection')).toHaveAttribute('data-state', 'online');
      await p2.waitForTimeout(1000);
      await p2.screenshot({ path: `test-results/screens/${info.project.name}-header-${name}-${width}.png`, animations: 'disabled' });
      await p2.locator('header').screenshot({ path: `test-results/screens/${info.project.name}-header-bar-${name}-${width}.png`, animations: 'disabled' });
    }
    await ctx.close();
  });
}
