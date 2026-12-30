import { expect, test } from '@playwright/test';
import { DEVICE_DB, afterSplash, prefs, registerShop, uniq } from './helpers';

const LONG = 'الفرع الرئيسي بوسط البلد';
const MAADI = 'فرع المعادي';
// أسماء عادية بتتقاس: الأول لازم يكفي في كل الحالات، والباقي عشان يبان الحد
const SAMPLES = ['فرع مصر الجديدة', 'فرع مدينة نصر', 'فرع الشيخ زايد 2', 'فرع المهندسين الجديد', LONG];
const SCREENS = [['home', '/#/'], ['finance', '/#/finance'], ['reports', '/#/reports']] as const;

// صاحب محل بفرعين: مبدّل الفروع كان بيزق الشريط اللي فوق بره الشاشة (407 على شاشة 390)
for (const branches of [2, 1]) {
  test(`الشريط اللي فوق (عدد الفروع ${branches}): مفيش سحب أفقي، وكل الأزرار ظاهرة وبتتداس`, async ({ page, browser }, info) => {
    test.setTimeout(400_000);
    await prefs(page, info);
    const phone = info.project.name.startsWith('mobile');
    await registerShop(page, uniq('hdr'), 'محل تجريبي', branches === 2 ? { branches: [{ name: LONG }, { name: MAADI }] } : {});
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

    /** اسم الفرع المختار ظاهر كله: العرض اللي الاسم محتاجه (نسخة من نفس الخانة من غير أي حد أقصى) قصاد العرض الحقيقي */
    const nameShown = async (what: string, want: string) => {
      const m = await sw.evaluate((el, samples) => {
        const sel = el as HTMLSelectElement;
        const natural = (text: string) => {
          const c = sel.cloneNode(false) as HTMLSelectElement;
          c.append(new Option(text));
          c.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none;min-width:0';
          sel.after(c);
          const w = c.getBoundingClientRect().width;
          c.remove();
          return w;
        };
        const r = sel.getBoundingClientRect();
        const cs = getComputedStyle(sel);
        const l = r.left + parseFloat(cs.paddingLeft) + 1;
        const e = r.right - parseFloat(cs.paddingRight) - 1;
        const open = (x: number) => {
          const hit = document.elementFromPoint(x, r.y + r.height / 2);
          return !!hit && (hit === sel || hit.contains(sel));
        };
        const text = sel.selectedOptions[0].text;
        return { text, need: natural(text), empty: natural(''), have: r.width, inside: r.left >= 0 && r.right <= document.documentElement.clientWidth, clear: l < e && [l, (l + e) / 2, e].every(open), fits: natural(samples[0]), samples: samples.map((x) => `${x}: ${Math.ceil(natural(x))}`) };
      }, SAMPLES);
      console.log('NAME', what, JSON.stringify(m));
      expect(m.text).toBe(want);
      // القياس نفسه شغال: الاسم بياخد مكان فعلًا
      expect(m.need - m.empty).toBeGreaterThan(20);
      expect.soft(m.inside && m.clear, `${what}: اسم الفرع جوه الشاشة ومش متغطي`).toBe(true);
      // LONG أطول من المكان على 360، وعلى 390 وفيه عمليات مستنية: بيتقص بنقط، والاسم كله في القايمة
      const online = (await page.getByTestId('connection').getAttribute('data-state')) === 'online';
      if (want !== LONG || (online && page.viewportSize()!.width >= 390)) expect.soft(m.have, `${what}: اسم الفرع مقصوص`).toBeGreaterThanOrEqual(m.need - 0.5);
      expect.soft(m.have, `${what}: مفيش مكان لاسم بطول ${SAMPLES[0]}`).toBeGreaterThanOrEqual(m.fits - 0.5);
    };
    const all = { ar: 'كل الفروع', en: 'All branches' };

    for (const lang of ['ar', 'en'] as const) {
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
          for (const label of [all[lang], LONG, MAADI]) {
            await sw.selectOption({ label });
            await page.waitForTimeout(300);
            await check(`${lang} ${w} ${name} ${label}`);
            await nameShown(`${lang} ${w} ${name} ${label}`, label);
          }
        }
      }
    }
    // مؤشر الاتصال بيعرض أكتر وهو مش "متصل". 12 عملية: عدد من رقمين
    if (phone) {
      // الإرسال بيفضل معلّق، عشان حالة "بانتظار المزامنة" تثبت
      await page.route('**/rpc/apply_status_lww*', () => undefined);
      const seed = (status: 'failed' | 'pending') =>
        page.evaluate(
          ([st, name]) =>
            new Promise<void>((ok, no) => {
              const r = indexedDB.open(name);
              r.onerror = () => no(r.error);
              r.onsuccess = () => {
                const tx = r.result.transaction('outbox', 'readwrite');
                const box = tx.objectStore('outbox');
                box.clear();
                const { uid, shop } = JSON.parse(localStorage.getItem('me')!) as { uid: string; shop: { id: string } };
                const owner = { ref: name.replace('warsha-', ''), shopId: shop.id, userId: uid };
                for (let i = 0; i < 12; i++) box.add({ id: `hdr-${i}`, seq: i, kind: 'status', payload: {}, createdAt: Date.now(), tries: 0, status: st, owner });
                tx.oncomplete = () => (r.result.close(), ok());
                tx.onerror = () => no(tx.error);
              };
            }),
          [status, DEVICE_DB] as const,
        );
      for (const lang of ['en', 'ar'] as const) {
        await page.evaluate((l) => localStorage.setItem('lang', l), lang);
        for (const state of ['failed', 'pending', 'offline'] as const) {
          if (state === 'offline') await page.context().setOffline(true);
          else {
            await seed(state);
            await page.reload();
            await afterSplash(page);
          }
          await expect(page.getByTestId('connection')).toHaveAttribute('data-state', state);
          await expect(page.getByTestId('connection')).toContainText('12');
          for (const w of [360, 390]) {
            await page.setViewportSize({ width: w, height: 844 });
            for (const label of branches === 2 ? [all[lang], LONG, MAADI] : ['']) {
              if (label) await sw.selectOption({ label });
              await page.waitForTimeout(300);
              await check(`${lang} ${w} ${state} ${label} (فروع ${branches})`);
              if (label) await nameShown(`${lang} ${w} ${state} ${label}`, label);
            }
            if (branches === 2) await page.locator('header').screenshot({ path: `test-results/screens/${info.project.name}-bar-${lang}-${state}-${w}.png`, animations: 'disabled' });
          }
        }
        await page.context().setOffline(false);
      }
    }
    if (branches === 1) return;

    // صور للمراجعة: من غير محاكاة الموبايل، لأنها بتصغّر الصفحة لو أعرض من الشاشة
    const ctx = await browser.newContext({ storageState: await page.context().storageState(), baseURL: info.project.use.baseURL, isMobile: false, deviceScaleFactor: 1 });
    const p2 = await ctx.newPage();
    await prefs(p2, info);
    for (const width of phone ? [360, 390] : [1280]) {
      await p2.setViewportSize({ width, height: 800 });
      for (const [name, hash] of SCREENS) {
        await p2.goto(hash);
        await p2.reload();
        await afterSplash(p2);
        await expect(p2.getByTestId('connection')).toHaveAttribute('data-state', 'online');
        for (const [key, label] of [['all', all.ar], ['long', LONG], ['maadi', MAADI]]) {
          await p2.getByTestId('branch-switcher').selectOption({ label });
          await p2.waitForTimeout(600);
          await p2.locator('header').screenshot({ path: `test-results/screens/${info.project.name}-bar-${name}-${key}-${width}.png`, animations: 'disabled' });
        }
        await p2.screenshot({ path: `test-results/screens/${info.project.name}-page-${name}-${width}.png`, animations: 'disabled' });
      }
    }
    await ctx.close();
  });
}

test('موبايل بفرعين: اللغة والوضع في "المزيد"، وبيشتغلوا بالكيبورد وباللمس', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'الموبايل بس');
  await prefs(page, info);
  await registerShop(page, uniq('hdr-more'), 'محل تجريبي', { branches: [{ name: LONG }, { name: MAADI }] });
  await page.setViewportSize({ width: 360, height: 740 });
  const html = page.locator('html');
  const dlg = page.getByRole('dialog');
  const before = await html.getAttribute('data-theme');

  await page.getByRole('button', { name: 'المزيد' }).click();
  const theme = dlg.getByRole('button', { name: /^الوضع (الفاتح|الداكن)$/ });
  await theme.focus();
  await page.keyboard.press('Enter');
  await expect(html).not.toHaveAttribute('data-theme', before!);
  // أيقونة الوضع بتتبدّل بحركة قصيرة
  await page.waitForTimeout(600);
  await expect(theme.locator('svg')).toBeVisible();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-more-360.png`, animations: 'disabled' });
  await theme.click();
  await expect(html).toHaveAttribute('data-theme', before!);
  await dlg.getByRole('button', { name: 'Switch to English' }).click();
  await expect(html).toHaveAttribute('dir', 'ltr');
  if (!(await dlg.isVisible())) await page.getByRole('button', { name: 'More' }).click();
  await dlg.getByRole('button', { name: 'التبديل إلى العربية' }).click();
  await expect(html).toHaveAttribute('dir', 'rtl');
});
