import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// إيراد وربح اليوم من غير نت: كل فرع بنسخته، وفرع من غير نسخة بيعرض شرطة، مش فلوس فرع تاني.
// رد financial_position متحدد هنا (111 و222)، لأن الموضوع هو النسخة المحفوظة مش الحساب نفسه.
const [MAIN, MAADI, NASR] = ['جوالك', 'فرع المعادي', 'فرع مدينة نصر'];
const REVENUE = { [MAIN]: 11_100, [MAADI]: 22_200 } as Record<string, number>;

test('لوحة التحكم من غير نت: إيراد وربح الفرع المختار من نسخته هو', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await registerShop(page, uniq('dashmoney'), 'محل بفروع', { branches: [{ name: MAIN }, { name: MAADI }, { name: NASR }] });

  const sw = page.getByTestId('branch-switcher');
  const ids: Record<string, string> = {};
  for (const n of [MAIN, MAADI]) ids[(await sw.locator('option', { hasText: n }).getAttribute('value'))!] = n;
  let dead = false;
  await page.route('**/rest/v1/rpc/financial_position', async (r) => {
    if (dead) return r.abort('internetdisconnected');
    const revenue = REVENUE[ids[(r.request().postDataJSON() as { p_branch: string }).p_branch]] ?? 99_900;
    await r.fulfill({ json: { revenue, profit: revenue / 10 } });
  });
  const revenue = page.locator('.glass', { has: page.getByText('إيراد اليوم', { exact: true }) }).locator('.num').first();
  const profit = page.locator('a[aria-label^="ربح اليوم: "]');
  const shows = async (branch: string, rev: string, prof: string) => {
    await sw.selectOption({ label: branch });
    await expect(revenue, branch).toContainText(rev, { timeout: 15_000 });
    await expect(profit, branch).toHaveAttribute('aria-label', `ربح اليوم: ${prof}`);
  };

  // شرطة بعد ما التحميل يخلص، مش لحظة التبديل بس
  const noCopy = async (branch: string) => {
    await sw.selectOption({ label: branch });
    await page.waitForTimeout(2500);
    await shows(branch, '—', '—');
  };

  await page.reload();
  await afterSplash(page);
  await shows(MAIN, '111', '1110');
  await shows(MAADI, '222', '2220');

  dead = true;
  await context.setOffline(true);
  await shows(MAIN, '111', '1110');
  await expect(page.getByTestId('stale')).toBeVisible();
  // عمره ما اتفتح: مفيش نسخة
  await noCopy(NASR);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-dash-no-copy.png`, fullPage: true, animations: 'disabled' });
  await shows(MAADI, '222', '2220');

  // نسخة من يوم فات ما تظهرش على إنها إيراد النهارده
  await page.evaluate(
    () =>
      new Promise<void>((ok, no) => {
        const open = indexedDB.open('warsha');
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('cache', 'readwrite');
          const store = tx.objectStore('cache');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const x of all.result) if (String(x.key).startsWith('dash-profit:')) store.put({ ...x, value: { ...x.value, day: '2000-01-01' } });
          };
          tx.onerror = () => no(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            ok();
          };
        };
      }),
  );
  await noCopy(MAIN);

  // النت رجع: الرقم بيتحدّث لوحده، حتى الفرع اللي مالوش نسخة
  await noCopy(NASR);
  dead = false;
  await context.setOffline(false);
  await expect(revenue).toContainText('999', { timeout: 15_000 });
});
