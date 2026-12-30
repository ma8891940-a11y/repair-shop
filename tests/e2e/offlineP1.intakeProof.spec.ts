import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { DEVICE_DB, afterSplash, prefs, registerShop, sign, signTyped, uniq } from './helpers';

// استلام من غير نت بإثبات العميل: الإثبات بيتسجل في الطابور كامل، وبيوصل للقاعدة أول ما النت يرجع
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** استلام والنت فاصل. الموديل مختلف في كل مرة عشان نلاقي الجهاز في القاعدة */
async function offlineIntake(page: Page, model: string, prove: () => Promise<void>) {
  await page.locator('#intake-phone').fill(`010${String(Date.now()).slice(-8)}`);
  await page.getByLabel('اسم العميل').fill('عميل من غير نت');
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill(model);
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة مكسورة');
  await prove();
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('connection')).toContainText('بدون نت (1)');
}

test('استلام من غير نت: الاسم المكتوب بيوصل للقاعدة، والتوقيع بيوصل بطريقته حتى لو الجهاز عمره ما عرف proof_caps', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('offproof');
  await registerShop(page, email, 'محل من غير نت');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const synced = async (model: string) => {
    await expect(page.getByTestId('connection')).toHaveAttribute('data-state', 'online', { timeout: 60_000 });
    const r = await db.query(
      `select d.intake_attestation route, d.intake_signature is not null sig, (select n.name from device_proof_names n where n.device_id = d.id and n.kind = 'intake') name
       from devices d join profiles p on p.shop_id = d.shop_id where p.email = $1 and d.model = $2`,
      [email, model],
    );
    return r.rows;
  };

  // 1) الاسم المكتوب، والجهاز عارف رد proof_caps
  await page.goto('/#/intake');
  await expect(page.getByLabel('العميل كتب اسمه')).toBeVisible();
  await context.setOffline(true);
  await offlineIntake(page, 'OFF-1', () => signTyped(page, 'حسن محمود علي'));
  await context.setOffline(false);
  expect(await synced('OFF-1')).toEqual([{ route: 'typed', sig: false, name: 'حسن محمود علي' }]);

  // 2) الجهاز عمره ما عرف الرد: الشاشة بتعرض التوقيع بس، والطابور بيكتب طريقته برضه
  await page.route('**/rest/v1/rpc/proof_caps', (r) => r.abort());
  await page.evaluate(() => localStorage.removeItem('proof-caps'));
  await page.reload();
  await afterSplash(page);
  await expect(page.getByTestId('sign-open')).toBeVisible();
  await expect(page.getByLabel('العميل كتب اسمه')).toHaveCount(0);
  await context.setOffline(true);
  await offlineIntake(page, 'OFF-2', () => sign(page));
  const queued = await page.evaluate(
    (name) =>
      new Promise<unknown>((ok, no) => {
        const open = indexedDB.open(name);
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('outbox').objectStore('outbox').getAll();
          all.onerror = () => no(all.error);
          all.onsuccess = () => {
            open.result.close();
            ok(all.result.map((x: { payload: { device: Record<string, unknown> } }) => x.payload.device.intake_attestation));
          };
        };
      }),
    DEVICE_DB,
  );
  expect(queued).toEqual(['drawn']);
  await context.setOffline(false);
  expect(await synced('OFF-2')).toEqual([{ route: 'drawn', sig: true, name: null }]);
  await db.end();
});
