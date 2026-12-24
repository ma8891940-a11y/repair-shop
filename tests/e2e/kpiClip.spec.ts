import { expect, test, type Page } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

/** الكروت اللي نص رقمها أو عملتها خارج عرض الكارت */
const findClipped = () =>
    [...document.querySelectorAll('.glass.lift')].flatMap((c) => {
      const row = c.querySelector('.readout-label') && c.querySelector('.num');
      if (!row) return [];
      const box = row.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(row);
      const out = [...range.getClientRects()].some((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5);
      return out ? [`${c.querySelector('.readout-label')!.textContent}: ${row.textContent}`] : [];
    });
const clipped = (page: Page) => page.evaluate(findClipped);

// أي مبلغ لازم يبان كامل في كل كارت أرقام: لوحة التحكم والمالية. القيم من رد متظبط، من غير ما البيانات تتغير
test('كروت الأرقام: المبلغ الطويل باين كامل على كل العروض', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('kpi'), 'محل تجريبي');
  const theme = (info.project.metadata as { theme?: string }).theme ?? 'dark';

  // كل فريم من أول ما الصفحة تفتح: الرقم ما يتقصش وهو بيعدّ كمان
  await page.addInitScript(`window.__clip = []; (function tick() { window.__clip.push(...(${findClipped.toString()})()); requestAnimationFrame(tick); })()`);

  let amount = 0;
  await page.route('**/rpc/financial_position*', async (route) => {
    const res = await route.fetch();
    const money = Object.fromEntries(['cash', 'receivables', 'payables', 'inventory', 'revenue', 'profit', 'net_worth'].map((k) => [k, amount]));
    await route.fulfill({ response: res, json: { ...(await res.json()), ...money } });
  });
  await page.route('**/rest/v1/devices_list*', (route) => {
    const now = new Date().toISOString();
    return route.fulfill({
      json: [{ id: '00000000-0000-4000-8000-000000000001', order_no: '2026-0001', brand: 'X', model: 'Y', status: 'delivered', received_at: now, delivered_at: now, final_cost: amount, customer_name: 'تجربة' }],
    });
  });

  for (const [minor, text] of [[146075, '1,460.75'], [1200000, '12,000'], [1234567, '12,345.67'], [-123456789, '1,234,567.89']] as const) {
    amount = minor;
    for (const [screen, hash] of [['dashboard', '/#/'], ['finance', '/#/finance']]) {
      await page.goto(hash);
      await page.reload();
      await afterSplash(page);
      const card = page.locator('.glass.lift').filter({ has: page.locator('.readout-label') });
      await expect(card.filter({ hasText: text })).toHaveCount(screen === 'dashboard' ? 2 : 6);
      await page.waitForFunction(() => [...document.querySelectorAll('.glass.lift .num [aria-label]')].every((e) => e.textContent === e.getAttribute('aria-label')));
      const during = await page.evaluate(() => [...new Set((window as unknown as { __clip: string[] }).__clip)]);
      expect.soft(during, `${screen} ${text} وهو بيعدّ`).toEqual([]);
      for (const w of [390, 768, 1024, 1280]) {
        await page.setViewportSize({ width: w, height: 844 });
        await card.last().evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(250);
        await page.screenshot({ path: `test-results/screens/${theme}-kpi-${screen}-${text}-${w}.png`, animations: 'disabled' });
        expect.soft(await clipped(page), `${screen} ${text} على ${w}`).toEqual([]);
      }
    }
  }
});
