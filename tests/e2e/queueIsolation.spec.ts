import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterSplash, DEVICE_DB, fillAmount, PASS, prefs, quickIntake, registerShop, sign, uniq } from './helpers';

// البند 1.6: شغل الأوفلاين بيتبعت بحساب صاحبه بس. ولا محل تاني على نفس الجهاز، ولا قاعدة جديدة بعد النشر، بياخدوه
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
async function query<T extends pg.QueryResultRow>(sql: string, args: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    return (await db.query<T>(sql, args)).rows;
  } finally {
    await db.end();
  }
}
const models = async (email: string) => (await query<{ model: string }>(`select d.model from devices d join profiles p on p.shop_id = d.shop_id where p.email = $1 order by d.created_at`, [email])).map((x) => x.model);
const badge = (page: Page) => page.getByTestId('connection');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/${project}-${name}.png`, animations: 'disabled' });

async function signOut(page: Page) {
  const direct = page.getByRole('button', { name: 'خروج' }).filter({ visible: true });
  if (await direct.count()) await direct.first().click();
  else {
    await page.getByRole('button', { name: 'المزيد' }).filter({ visible: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'خروج' }).click();
  }
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
}
async function signIn(page: Page, email: string) {
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(PASS);
  await page.locator('form button[type=submit]').click();
  await expect(badge(page)).toBeVisible();
}
/** كل العمليات اللي في الطابور (المفتاح والحالة) */
const queued = (page: Page, name: string) =>
  page.evaluate(
    (n) =>
      new Promise<string[]>((ok, no) => {
        const o = indexedDB.open(n);
        o.onerror = () => no(o.error);
        o.onsuccess = () => {
          const all = o.result.transaction('outbox').objectStore('outbox').getAll();
          all.onsuccess = () => {
            o.result.close();
            ok(all.result.map((x: { id: string; status: string }) => `${x.id}:${x.status}`).sort());
          };
        };
      }),
    name,
  );

test('محلين على نفس الجهاز: شغل الأول الأوفلاين ما بيدخلش محل التاني، وبيتبعت مرة واحدة لما صاحبه يدخل', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const [a, b] = [uniq('iso-a'), uniq('iso-b')];
  await registerShop(page, a, 'محل أول');
  await quickIntake(page, '01055550001', 'عميل المحل الأول');
  await page.getByLabel('التكلفة النهائية').fill('500');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('500');

  await context.setOffline(true);
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  const dlg = page.getByRole('dialog');
  await fillAmount(dlg, '100');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(dlg).toHaveCount(0);
  await page.getByRole('link', { name: 'استلام جهاز' }).filter({ visible: true }).first().click();
  await page.locator('#intake-phone').fill('01055550002');
  await page.getByLabel('اسم العميل').fill('عميل أوفلاين');
  await page.getByRole('button', { name: 'Xiaomi', exact: true }).click();
  await page.getByLabel('الموديل').fill('OFFLINE-A');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file][accept^="image/"]').first().setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: png });
  await sign(page);
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('رقم مؤقت')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/#/settings');
  await expect(badge(page)).toContainText('3');
  const work = await queued(page, DEVICE_DB);
  expect(work).toHaveLength(3);
  await signOut(page);
  await context.setOffline(false);

  // المحل التاني على نفس الجهاز
  await registerShop(page, b, 'محل تاني');
  await badge(page).click();
  await expect(page.getByTestId('sync-others')).toContainText('3');
  await expect(page.getByRole('dialog')).not.toContainText('عميل');
  await shot(page, 'queue-others', info.project.name);
  const now = page.getByRole('button', { name: 'زامن دلوقتي' });
  await now.click();
  await expect(now).toBeEnabled();
  await expect(page.getByRole('button', { name: 'ابعت اللي اترفض تاني' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await models(b)).toEqual([]);
  expect(await queued(page, DEVICE_DB)).toEqual(work);

  // صاحبه رجع: كله وصل مرة واحدة
  await signOut(page);
  await signIn(page, a);
  await expect(badge(page)).toHaveAttribute('data-state', 'online', { timeout: 30_000 });
  await expect.poll(() => queued(page, DEVICE_DB)).toEqual([]);
  expect(await models(a)).toEqual(['A35', 'OFFLINE-A']);
  expect(await query(`select p.amount::int a from payments p join profiles u on u.shop_id = p.shop_id where u.email = $1`, [a])).toEqual([{ a: 10_000 }]);
  expect(await query(`select count(*)::int n from device_photos x join profiles u on u.shop_id = x.shop_id and x.uploaded_by = u.id where u.email = $1`, [a])).toEqual([{ n: 1 }]);
  expect(await models(b)).toEqual([]);
});

test('جهاز عليه النسخة القديمة: كل أنواع الشغل بتفضل على الجهاز وفي الملف، ولا واحدة بتوصل للقاعدة الجديدة', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await page.goto('/#/');
  await afterSplash(page);
  const KINDS = ['intake', 'status', 'payment', 'photo', 'cost', 'note', 'check', 'sale', 'list'];
  // زي ما النسخة القديمة كانت سايبة الجهاز: طابور ونسخ محفوظة من غير ختم، وجلسة المشروع القديم
  const seed = (kinds: string[], tag: string) =>
    page.evaluate(
      ([ks, tg]) =>
        new Promise<void>((ok, no) => {
          localStorage.setItem('sb-oldproject-auth-token', JSON.stringify({ access_token: 'old', refresh_token: 'old', expires_at: 9_999_999_999, user: { id: 'old-user' } }));
          localStorage.setItem('me', JSON.stringify({ uid: 'old-user', profile: { full_name: 'موظف قديم' }, shop: { name: 'محل قديم' } }));
          localStorage.removeItem('project-ref');
          const o = indexedDB.open('warsha', 10); // Dexie بيضرب رقم النسخة في 10
          o.onupgradeneeded = () => {
            const box = o.result.createObjectStore('outbox', { keyPath: 'id' });
            box.createIndex('seq', 'seq');
            box.createIndex('status', 'status');
            o.result.createObjectStore('cache', { keyPath: 'key' });
            o.result.createObjectStore('blobs', { keyPath: 'id' }).createIndex('deviceId', 'deviceId');
          };
          o.onerror = () => no(o.error);
          o.onsuccess = () => {
            const tx = o.result.transaction(['outbox', 'cache', 'blobs'], 'readwrite');
            const dev = '00000000-0000-4000-8000-00000000000d';
            const payload: Record<string, unknown> = {
              intake: { customer: { id: crypto.randomUUID(), name: 'عميل النسخة القديمة', phone: '01066660001' }, device: { id: dev, customer_id: dev, brand: 'Oppo', model: 'OLD-DEVICE', issue: 'شاشة' }, cost: { id: crypto.randomUUID(), device_id: dev, estimated_cost: 12345 }, check: null, route: null, lock: null },
              status: { device: dev, status: 'inspecting' },
              payment: { p_id: crypto.randomUUID(), p_amount: 7700, p_customer: dev, p_cashbox: dev, p_device: dev, p_note: null },
              photo: { device: dev },
              cost: { id: crypto.randomUUID(), device_id: dev, estimated_cost: null, final_cost: 9900 },
              note: { id: crypto.randomUUID(), device_id: dev, body: 'ملاحظة قديمة' },
              check: { id: crypto.randomUUID(), device_id: dev, stage: 'quick', items: {} },
              sale: { p_id: crypto.randomUUID(), p_lines: [], p_cashbox: dev },
              list: { op: 'add', row: { id: crypto.randomUUID(), list: 'brands', value: 'OLD-BRAND', parent: null, sort: 1 }, seed: [] },
            };
            ks.forEach((k, i) => {
              for (const status of ['pending', 'failed']) tx.objectStore('outbox').put({ id: `${tg}-${k}-${status}`, seq: i, kind: k, payload: payload[k], createdAt: Date.now() - 86_400_000, tries: 1, status });
              if (k === 'photo') tx.objectStore('blobs').put({ id: `${tg}-photo-pending`, deviceId: dev, shopId: 'old-shop', blob: new Blob(['OLD-PHOTO'], { type: 'image/jpeg' }), createdAt: 0 });
            });
            tx.objectStore('cache').put({ key: 'devices', value: ['قديم'], updatedAt: 0 });
            tx.oncomplete = () => (o.result.close(), ok());
            tx.onerror = () => no(tx.error);
          };
        }),
      [kinds, tag] as const,
    );
  await seed(KINDS, 'old');
  const all = KINDS.flatMap((k) => [`old-${k}-failed:failed`, `old-${k}-pending:pending`]).sort();

  // أي حاجة من الشغل القديم في أي طلب للسيرفر
  const leaked: string[] = [];
  page.on('request', (r) => {
    const body = r.postData() ?? '';
    if (/OLD-|00000000-0000-4000-8000-00000000000d|old-user/.test(body + r.url()) || /Bearer old$/.test(r.headers().authorization ?? '')) leaked.push(`${r.method()} ${r.url()}`);
  });

  // أول فتح والسيرفر مش متاح: شاشة الدخول، ومفيش جلسة ولا بيانات قديمة
  await page.route('**/{rest,auth}/v1/**', (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('قديم');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-|^me$/.test(k)))).toEqual([]);
  const cached = () => page.evaluate(() => new Promise<number>((ok) => { const o = indexedDB.open('warsha'); o.onsuccess = () => { const c = o.result.transaction('cache').objectStore('cache').count(); c.onsuccess = () => { o.result.close(); ok(c.result); }; }; }));
  await expect.poll(cached).toBe(0);
  expect(await queued(page, 'warsha')).toEqual(all);
  await page.unroute('**/{rest,auth}/v1/**');

  // محل جديد على القاعدة الجديدة
  const email = uniq('iso-new');
  await registerShop(page, email, 'محل جديد');
  await expect(badge(page)).toHaveAttribute('data-state', 'held');
  await badge(page).click();
  const box = page.getByTestId('sync-legacy');
  await expect(box).toContainText('18');
  await expect(page.getByRole('button', { name: 'ابعت اللي اترفض تاني' })).toHaveCount(0);
  await shot(page, 'queue-legacy', info.project.name);
  const [dl] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'نزّل الشغل ملف' }).click()]);
  const file = readFileSync(await dl.path()).toString('utf8');
  for (const id of all) expect(file).toContain(`"${id.split(':')[0]}"`);
  for (const s of ['عميل النسخة القديمة', '01066660001', '123.45', 'OLD-PHOTO', 'photos/']) expect(file, s).toContain(s);
  await expect(badge(page)).toHaveAttribute('data-state', 'online');
  await page.getByRole('button', { name: 'زامن دلوقتي' }).click();
  await page.keyboard.press('Escape');

  // تاب قديم كان لسه مفتوح وسجّل شغل بعد ما النسخة الجديدة اشتغلت
  await seed(['payment'], 'late');
  await page.reload();
  await expect(badge(page)).toHaveAttribute('data-state', 'held');
  await badge(page).click();
  await expect(box).toContainText('20');
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(badge(page)).toHaveAttribute('data-state', 'held');

  expect(leaked).toEqual([]);
  expect(await models(email)).toEqual([]);
  expect(await query(`select (select count(*)::int from customers c where c.shop_id = p.shop_id) c, (select count(*)::int from payments x where x.shop_id = p.shop_id) pay, (select count(*)::int from shop_lists l where l.shop_id = p.shop_id) l from profiles p where p.email = $1`, [email])).toEqual([{ c: 0, pay: 0, l: 0 }]);
  expect(await queued(page, 'warsha')).toEqual([...all, 'late-payment-failed:failed', 'late-payment-pending:pending'].sort());
});
