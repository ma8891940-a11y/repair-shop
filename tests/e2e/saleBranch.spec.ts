import { expect, test } from '@playwright/test';
import pg from 'pg';
import { afterSplash, DEVICE_DB, fillAmount, fillField, pickItem, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
const [MAIN, MAADI] = ['جوالك', 'فرع المعادي'];

// الجرد (2026-12-30): البيع من الفرع التاني كان بيختار خزنة الفرع الرئيسي لوحده، فالفلوس والبضاعة بيتسجلوا على الفرع الغلط،
// ومن غير نت البيعة بتترفض بعد ما النت يرجع
test('البيع من الفرع التاني: الفلوس والبضاعة على نفس الفرع، بالنت ومن غير نت، وكل نوافذ الخزنة بخزن الفرع الشغال', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('salebranch');
  await registerShop(page, email, 'محل بفروع', { branches: [{ name: MAIN }, { name: MAADI }] });
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const rows = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
  try {
    const [{ id: user, shop_id: shop }] = await rows('select id, shop_id from profiles where email = $1', [email]);
    const branch = Object.fromEntries((await rows('select id, name from branches where shop_id = $1', [shop])).map((b) => [b.name, b.id])) as Record<string, string>;
    const branchOf = async (cashbox: string) => (await rows('select b.name from accounts a left join branches b on b.id = a.branch_id where a.id = $1', [cashbox]))[0]?.name ?? null;
    // صنف رصيده 5 في المعادي بس
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)`, [JSON.stringify({ sub: user, role: 'authenticated' }), JSON.stringify({ 'x-branch-id': branch[MAADI] })]);
    await db.query(`select create_item(p_id => gen_random_uuid(), p_kind => 'accessory', p_name => 'جراب المعادي', p_sale_price => 5000, p_qty => 5, p_unit_cost => 2000, p_stock_id => gen_random_uuid())`);
    await db.query(`insert into partners(id, shop_id, name, share_bp, joined_on) values (gen_random_uuid(), $1, 'شريك', 1000, current_date)`, [shop]);
    await db.query('commit');
    /** كل بيعة: فرع القيد، وفرع الخزنة، وفرع حركة المخزون */
    const sales = () =>
      rows(
        `select be.name entry, bc.name box, a.method, bm.name stock, l.debit::int amount from journal_entries e join branches be on be.id = e.branch_id
         join journal_lines l on l.entry_id = e.id join accounts a on a.id = l.account_id and a.kind = 'cash' join branches bc on bc.id = a.branch_id
         join stock_moves m on m.entry_id = e.id join branches bm on bm.id = m.branch_id where e.shop_id = $1 and e.source_type = 'sale' order by e.created_at`,
        [shop],
      );
    const good = { entry: MAADI, box: MAADI, method: 'cash', stock: MAADI, amount: 5000 };

    await page.goto('/#/inventory');
    await afterSplash(page);
    await page.getByTestId('branch-switcher').selectOption({ label: MAADI });
    const dlg = page.getByRole('dialog');
    const boxes = async () => {
      const box = dlg.locator('select').filter({ has: page.locator('option', { hasText: 'كاش' }) }).first();
      await expect(box).toBeVisible();
      const out: (string | null)[] = [];
      for (const v of await box.locator('option').evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value))) if (v) out.push(await branchOf(v));
      // المتختارة نفسها كمان، مش القايمة بس: ممكن تفضل من فتحة فاتت على فرع تاني
      const picked = await box.inputValue();
      if (picked) out.push(await branchOf(picked));
      return out;
    };
    const sell = async (shot = false) => {
      await page.getByRole('button', { name: 'بيع', exact: true }).click();
      await expect(dlg.getByTestId('lines-save')).toBeEnabled();
      expect(new Set(await boxes())).toEqual(new Set([MAADI]));
      await pickItem(dlg, 'جراب المعادي');
      if (shot) await expect(page.getByText('المحل جاهز')).toHaveCount(0, { timeout: 15_000 });
      if (shot) await page.screenshot({ path: `test-results/screens/${info.project.name}-sale-branch.png`, animations: 'disabled' });
      await dlg.getByTestId('lines-save').click();
      await expect(dlg).toHaveCount(0);
    };

    // 1) بالنت
    await sell(true);
    await expect.poll(sales).toEqual([good]);

    // 2) من غير نت: بتستنى على الجهاز، وبتتسجل على نفس الفرع لما النت يرجع حتى لو الفرع المعروض اتغيّر
    await context.setOffline(true);
    await sell();
    await page.getByTestId('branch-switcher').selectOption({ label: MAIN });
    await context.setOffline(false);
    await expect.poll(sales, { timeout: 40_000 }).toEqual([good, good]);
    await expect(page.getByTestId('connection')).not.toHaveAttribute('data-state', 'failed');

    // 3) الشراء ومرتجع المورد: خزن الفرع الشغال بس
    for (const b of [MAIN, MAADI]) {
      await page.goto('/#/inventory');
      await page.getByTestId('branch-switcher').selectOption({ label: b });
      await page.getByRole('button', { name: 'شراء', exact: true }).click();
      // الحفظ مقفول لحد ما خزن الفرع توصل
      await expect(dlg.getByTestId('lines-save')).toBeEnabled();
      expect(new Set(await boxes())).toEqual(new Set([b]));
      await dlg.getByRole('button', { name: 'إلغاء' }).click();
      await page.getByTestId('op-supplier_return').click();
      await dlg.getByRole('radio').filter({ hasText: /كاش|نقدي|فلوس/ }).first().click();
      await expect(dlg.getByTestId('invop-submit')).toBeEnabled();
      expect(new Set(await boxes())).toEqual(new Set([b]));
      await dlg.getByRole('button', { name: 'إلغاء' }).click();
    }

    // 4) إيداع شريك بعد تبديل الفرع والقايمة متأخرة: الحفظ مقفول لحد ما خزن الفرع الجديد توصل، والفلوس عليه
    await page.goto('/#/partners');
    await page.getByTestId('branch-switcher').selectOption({ label: MAIN });
    await page.getByTestId('partner-deposit').first().click();
    await expect(dlg.getByTestId('partner-money-save')).toBeEnabled();
    await dlg.getByRole('button', { name: 'إلغاء' }).click();
    await page.getByTestId('branch-switcher').selectOption({ label: MAADI });
    await page.route('**/rest/v1/accounts*', async (r) => {
      await new Promise((k) => setTimeout(k, 1500));
      await r.continue().catch(() => undefined);
    });
    await page.getByTestId('partner-deposit').first().click();
    await fillField(dlg.getByTestId('cap-amount'), '70');
    await expect(dlg.getByTestId('partner-money-save')).toBeDisabled();
    await dlg.getByTestId('partner-money-save').click();
    await expect(dlg).toHaveCount(0);
    expect(await rows(`select b.name from journal_entries e join branches b on b.id = e.branch_id where e.shop_id = $1 and e.source_type = 'partner_capital'`, [shop])).toEqual([{ name: MAADI }]);
    await page.unroute('**/rest/v1/accounts*');

    // 5) جرد أول مرة: خزن كل الفروع (السيرفر بيسجل كل خزنة على فرعها)
    await page.goto('/#/opening');
    await page.getByTestId('opening-skip').click();
    await expect(page.getByLabel(new RegExp(MAADI)).first()).toBeVisible();
    await expect(page.getByLabel(new RegExp(MAIN)).first()).toBeVisible();
    expect(await rows('select e.id from journal_entries e join journal_lines l on l.entry_id = e.id where e.shop_id = $1 group by e.id having sum(l.debit) <> sum(l.credit)', [shop])).toEqual([]);
  } finally {
    await db.end();
  }
});

test('دفعة من غير نت على جهاز فرع تاني: بتتختم بفرع الخزنة، مش الفرع المعروض', async ({ page, context }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await registerShop(page, uniq('paybranch'), 'محل بفروع', { branches: [{ name: MAIN }, { name: MAADI }] });
  const sw = page.getByTestId('branch-switcher');
  const maadi = await sw.locator('option', { hasText: MAADI }).getAttribute('value');
  await sw.selectOption({ label: MAADI });
  await quickIntake(page, '01055550009', 'عميل المعادي');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('500');
  await sw.selectOption({ label: MAIN });
  await expect(page.getByTestId('device-due')).toHaveText('500');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  const dlg = page.getByRole('dialog');
  await fillAmount(dlg, '100');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);
  const stamped = await page.evaluate(
    (n) =>
      new Promise<unknown[]>((ok, no) => {
        const o = indexedDB.open(n);
        o.onerror = () => no(o.error);
        o.onsuccess = () => {
          const all = o.result.transaction('outbox').objectStore('outbox').getAll();
          all.onsuccess = () => {
            o.result.close();
            ok(all.result.map((x: { kind: string; branch: string | null }) => [x.kind, x.branch]));
          };
        };
      }),
    DEVICE_DB,
  );
  expect(stamped).toEqual([['payment', maadi]]);
});

test('الفروع اتأخرت أو طلبها فشل: شاشات الشغل بتستنى، والخزنة بتاعة الفرع المختار، بالنت ومن غيره', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await registerShop(page, uniq('slowbranch'), 'محل بفروع', { branches: [{ name: MAIN }, { name: MAADI }] });
  await page.getByTestId('branch-switcher').selectOption({ label: MAADI });
  const dlg = page.getByRole('dialog');
  const wait = page.getByTestId('branches-wait');
  const forget = () =>
    page.evaluate(
      (n) =>
        new Promise<void>((ok) => {
          const o = indexedDB.open(n);
          o.onsuccess = () => {
            const tx = o.result.transaction('cache', 'readwrite');
            tx.objectStore('cache').clear();
            tx.oncomplete = () => {
              o.result.close();
              ok();
            };
          };
        }),
      DEVICE_DB,
    );
  const saleOnMaadi = async () => {
    await expect(dlg.getByTestId('lines-save')).toBeEnabled({ timeout: 30_000 });
    await expect(dlg.locator('select').first().locator('option:checked')).toContainText(MAADI);
  };
  const ids = '**/rest/v1/rpc/my_branch_ids';
  await page.goto('/#/inventory?do=sale');
  await saleOnMaadi();

  // 1) الطلب بيفشل ومفيش نسخة محفوظة: رسالة بدل شاشة بيع على الرئيسي، وبيرجع لوحده أول ما السيرفر يرد
  await page.route(ids, (r) => r.fulfill({ status: 500, json: { message: 'x' } }));
  await forget();
  await page.reload();
  await afterSplash(page);
  await expect(wait.getByRole('button').first()).toBeVisible({ timeout: 20_000 });
  await expect(dlg).toHaveCount(0);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-branches-wait.png`, animations: 'disabled' });
  await page.unroute(ids);
  await saleOnMaadi();

  // 2) الرد متأخر ومفيش نسخة
  await page.route(ids, async (r) => {
    await new Promise((k) => setTimeout(k, 4000));
    await r.continue().catch(() => undefined);
  });
  await forget();
  await page.reload();
  await expect(wait).toBeVisible();
  await expect(dlg).toHaveCount(0);
  await saleOnMaadi();
  // «مصروف» كمان
  await page.goto('/#/finance?do=expense');
  await page.reload();
  await expect(dlg.locator('form')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(dlg.getByLabel('الخزنة').locator('option:checked')).toContainText(MAADI);
  await page.unroute(ids);

  // 3) من غير نت: النسخة المحفوظة بتفتح الشاشات على طول
  await page.goto('/#/inventory?do=sale');
  await page.reload();
  await saleOnMaadi();
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await context.route('**/rest/v1/**', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await saleOnMaadi();
});
