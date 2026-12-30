import { expect, test, type Route } from '@playwright/test';
import { DEVICE_DB, afterSplash, prefs, registerShop, uniq } from './helpers';

// لوحة التحكم من غير نت: كل فرع بنسخته، وفرع ما اتفتحش على الجهاز بيقول مفيش نسخة، مش أرقام فرع تاني ولا أصفار.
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

  const noCopy = async (branch: string) => {
    await sw.selectOption({ label: branch });
    await expect(page.getByTestId('no-saved')).toContainText(branch, { timeout: 15_000 });
    await expect(revenue).toHaveCount(0);
    await expect(page.locator('a[aria-label^="أجهزة اليوم: "]')).toHaveCount(0);
    await expect(page.getByTestId('stale')).toHaveCount(0);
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

  // فلوس من يوم فات ما تظهرش على إنها إيراد النهارده، ونسخة v2 القديمة (من غير فرع) ما بتتعرضش لأي فرع
  await page.evaluate(
    (name) =>
      new Promise<void>((ok, no) => {
        const open = indexedDB.open(name);
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('cache', 'readwrite');
          const store = tx.objectStore('cache');
          const all = store.getAll();
          all.onsuccess = () => {
            const saved = all.result.filter((x) => String(x.key).startsWith('dash-profit:'));
            for (const x of saved) store.put({ ...x, value: { ...x.value, day: '2000-01-01' } });
            store.put({ key: `dashboard:v2:${String(saved[0].key).split(':')[1]}`, value: { rows: [], events: [] }, updatedAt: Date.now() });
          };
          tx.onerror = () => no(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            ok();
          };
        };
      }),
    DEVICE_DB,
  );
  await shows(MAIN, '—', '—');
  await expect(page.locator('a[aria-label="أجهزة اليوم: 0"]')).toBeVisible({ timeout: 15_000 });

  // النت رجع: الرقم بيتحدّث لوحده، حتى الفرع اللي مالوش نسخة
  await noCopy(NASR);
  dead = false;
  // خطأ حقيقي من السيرفر بعد ما النت يرجع: رسالة خطأ، مش "مفيش بيانات محفوظة"
  const refuse = (r: Route) => r.fulfill({ status: 403, json: { code: '42501', message: 'permission denied' } });
  await page.route('**/rest/v1/devices_list*', refuse);
  await context.setOffline(false);
  await expect(page.getByText('حصلت مشكلة', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('no-saved')).toHaveCount(0);
  await page.unroute('**/rest/v1/devices_list*', refuse);
  await page.getByRole('button', { name: 'حاول تاني' }).first().click();
  await expect(revenue).toContainText('999', { timeout: 15_000 });
});

test('الخروج ورد الفلوس لسه في الطريق: مفيش إيراد ولا ربح بيفضل محفوظ على الجهاز', async ({ page }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  await registerShop(page, uniq('dashout'), 'محل الخروج');
  let slow = false;
  let late = 0;
  // الرد بيفضل واقف لحد ما طلب الخروج يبدأ، فالترتيب مضمون مش بالحظ
  let left!: () => void;
  const leaving = new Promise<void>((ok) => (left = ok));
  await page.route('**/rest/v1/rpc/financial_position', async (r) => {
    if (slow) await leaving;
    await r.fulfill({ json: { revenue: 11_100, profit: 1_110 } }).catch(() => undefined);
    if (slow) late++;
  });
  // الخروج نفسه بياخد وقت، والشاشة مفتوحة: الرد بيوصل وهو لسه شغال
  await page.route('**/rest/v1/rpc/end_my_session', async (r) => {
    left();
    await new Promise((ok) => setTimeout(ok, 2000));
    await r.fulfill({ status: 204 });
  });
  const keys = () =>
    page.evaluate(
      (name) =>
        new Promise<string[]>((ok, no) => {
          const open = indexedDB.open(name);
          open.onerror = () => no(open.error);
          open.onsuccess = () => {
            const all = open.result.transaction('cache').objectStore('cache').getAllKeys();
            all.onsuccess = () => {
              open.result.close();
              ok(all.result.map(String).filter((k) => /^dash/.test(k)));
            };
          };
        }),
      DEVICE_DB,
    );
  await page.reload();
  await afterSplash(page);
  await expect.poll(async () => (await keys()).some((k) => k.startsWith('dash-profit:'))).toBe(true);

  // تبويب تاني مفتوح وليه رد في الطريق: الخروج من الأول بيقفل عليه هو كمان
  const other = await page.context().newPage();
  await prefs(other, info);
  let asked = false;
  await other.route('**/rest/v1/rpc/financial_position', async (r) => {
    asked = true;
    await leaving;
    await new Promise((ok) => setTimeout(ok, 6000));
    await r.fulfill({ json: { revenue: 22_200, profit: 2_220 } }).catch(() => undefined);
    late++;
  });
  await other.goto('/#/');
  await expect.poll(() => asked).toBe(true);

  slow = true;
  await page.reload();
  await afterSplash(page);
  const direct = page.getByRole('button', { name: 'خروج' }).filter({ visible: true });
  if (await direct.count()) await direct.first().click();
  else {
    // الموبايل: الخروج جوه "المزيد"
    await page.getByRole('button', { name: 'المزيد' }).filter({ visible: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'خروج' }).click();
  }
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => late, { timeout: 20_000 }).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  expect(await keys()).toEqual([]);
});
