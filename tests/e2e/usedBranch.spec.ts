import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const [MAIN, MAADI] = ['جوالك', 'فرع المعادي'];

// شراء جهاز مستعمل: الخزنة من الفرع الشغال، حتى لو الفرع اتبدّل والشاشة مفتوحة. قبل كده كانت بتفضل خزنة الفرع القديم والفلوس تطلع منها
test('شراء المستعمل بعد تبديل الفرع: الخزنة بتاعة الفرع الجديد', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('usedbranch'), 'محل بفروع', { branches: [{ name: MAIN }, { name: MAADI }] });
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const branchOf = async (cashbox: string) => (await db.query('select b.name from accounts a left join branches b on b.id = a.branch_id where a.id = $1', [cashbox])).rows[0]?.name ?? null;
  try {
    await page.goto('/#/used');
    await afterSplash(page);
    const sw = page.getByTestId('branch-switcher');
    const dlg = page.getByRole('dialog');
    for (const branch of [MAIN, MAADI, MAIN]) {
      await sw.selectOption({ label: branch });
      await page.getByTestId('used-buy').click();
      await expect(dlg.getByTestId('used-buy-save')).toBeEnabled();
      const box = dlg.getByTestId('used-buy-box');
      await expect.poll(async () => branchOf(await box.inputValue())).toBe(branch);
      for (const id of await box.locator('option').evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value))) expect([branch, null]).toContain(await branchOf(id));
      await dlg.getByRole('button', { name: 'إلغاء' }).click();
      await expect(dlg).toHaveCount(0);
    }
  } finally {
    await db.end();
  }
});
