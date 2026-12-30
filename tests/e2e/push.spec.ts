import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
// مفتاح عام شكله سليم (65 بايت) — الإرسال الحقيقي محتاج خدمة إشعارات المتصفح، فالمتصفح هنا بديل وهمي
const KEY = 'B' + 'A'.repeat(86);

/** بديل لخدمة الإشعارات في المتصفح (الاختبار ما يقدرش يوصل لخدمة Google)، والباقي كله حقيقي: الواجهة وقاعدة البيانات */
async function fakePush(page: Page, opts: { configured: boolean; key?: string; test?: unknown; error?: string }) {
  // المتصفح من غير شاشة بيقفل الإشعارات افتراضيًا (وده اللي بيظهر "مقفولة من إعدادات المتصفح")
  await page.context().grantPermissions(['notifications']);
  await page.addInitScript(() => {
    const bytes = (n: number) => {
      const b = new Uint8Array(n);
      crypto.getRandomValues(b);
      return b.buffer;
    };
    const w = window as unknown as { __sub: unknown };
    w.__sub = null;
    const make = (key: ArrayBuffer | null) => ({
      endpoint: `https://push.example.com/e2e/${Math.random().toString(36).slice(2)}`,
      options: { applicationServerKey: key },
      getKey: (n: string) => (n === 'p256dh' ? bytes(65) : bytes(16)),
      unsubscribe: async () => {
        w.__sub = null;
        return true;
      },
    });
    const reg = {
      active: {},
      pushManager: {
        getSubscription: async () => w.__sub,
        subscribe: async (o: { applicationServerKey: Uint8Array }) => (w.__sub = make(o.applicationServerKey.slice().buffer)),
      },
    };
    Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => reg, configurable: true });
    // المتصفح من غير شاشة بيرجّع "مقفولة" دايمًا، فبنمثّل إن المستخدم لسه ما اختارش، وبعدين وافق
    let perm: NotificationPermission = 'default';
    Object.defineProperty(Notification, 'permission', { get: () => perm, configurable: true });
    Notification.requestPermission = async () => (perm = 'granted');
  });
  await page.route('**/functions/v1/push', (route) => {
    if (!opts.configured) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: opts.error ?? 'E_PUSH_DISABLED' }) });
    if (route.request().method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicKey: opts.key ?? KEY }) });
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, body: 'ok' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.test ?? { sent: 1, devices: 1, here: 'sent' }) });
  });
}

// N المرحلة التانية: الإعدادات ← التنبيهات ← فعّل على الجهاز ← اتحفظ في قاعدة البيانات ← تجربة ← الوقت ← اقفل
test('إشعارات الجهاز: تفعيل ← تجربة ← وقت الإشعارات ← قفل، والاشتراك في قاعدة البيانات لصاحبه', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await fakePush(page, { configured: true });
  const email = uniq('push');
  await registerShop(page, email, 'محل الإشعارات');
  await page.goto('/#/settings?tab=alerts');
  await afterSplash(page);
  const panel = page.getByTestId('push-settings');
  await expect(panel.getByTestId('push-state')).toHaveAttribute('data-state', 'off');
  await panel.getByTestId('push-enable').click();
  await expect(page.getByText('الإشعارات اتفعّلت على الجهاز ده')).toBeVisible();
  await expect(panel.getByTestId('push-state')).toHaveAttribute('data-state', 'on');

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const rows = async () =>
      (await db.query(`select s.endpoint, s.locale, s.deleted_at is null alive from push_subscriptions s join profiles p on p.id = s.profile_id where p.email = $1`, [email])).rows;
    await expect.poll(async () => (await rows()).filter((r) => r.alive).length).toBe(1);
    expect((await rows())[0]).toMatchObject({ locale: 'ar', alive: true });
    expect((await rows())[0].endpoint).toMatch(/^https:\/\/push\.example\.com\/e2e\//);

    // إشعار تجربة
    await panel.getByTestId('push-test').click();
    await expect(panel).toContainText('الإشعار اتبعت للجهاز ده');

    // وقت الإشعارات (لصاحب المحل): من 8 الصبح لـ 10 بالليل
    await panel.getByTestId('push-from').selectOption('8');
    await panel.getByTestId('push-to').selectOption('22');
    await panel.getByTestId('push-window-save').click();
    await expect(page.getByText('اتحفظ').first()).toBeVisible();
    await expect
      .poll(async () => (await db.query(`select s.extras -> 'reminders' r from shops s join profiles p on p.shop_id = s.id where p.email = $1`, [email])).rows[0].r)
      .toMatchObject({ push_from: 8, push_to: 22 });

    // اقفل على الجهاز ده: الاشتراك بيتشال من قاعدة البيانات
    await panel.getByTestId('push-disable').click();
    await expect(page.getByText('الإشعارات اتقفلت على الجهاز ده')).toBeVisible();
    await expect(panel.getByTestId('push-state')).toHaveAttribute('data-state', 'off');
    await expect.poll(async () => (await rows()).filter((r) => r.alive).length).toBe(0);

    // بعد إعادة التحميل: الوقت المحفوظ ظاهر
    await page.reload();
    await afterSplash(page);
    await expect(page.getByTestId('push-from')).toHaveValue('8');
    await expect(page.getByTestId('push-to')).toHaveValue('22');
  } finally {
    await db.end();
  }
});

test('إشعارات الجهاز: لو السيرفر لسه مش متجهّز، رسالة واضحة ومفيش اشتراك', async ({ page }, info) => {
  test.setTimeout(120_000);
  await prefs(page, info);
  await fakePush(page, { configured: false });
  await registerShop(page, uniq('push-off'), 'محل من غير مفاتيح');
  await page.goto('/#/settings?tab=alerts');
  await afterSplash(page);
  const panel = page.getByTestId('push-settings');
  await panel.getByTestId('push-enable').click();
  await expect(panel).toContainText('لسه مش متجهّزة على السيرفر');
  await expect(panel.getByTestId('push-state')).toHaveAttribute('data-state', 'off');
});

test('إشعار التجربة بيقول الحقيقة: ما وصلش وليه، والجهاز بيطلب التفعيل تاني', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const srv: Parameters<typeof fakePush>[1] = { configured: true };
  await fakePush(page, srv);
  await registerShop(page, uniq('push-truth'), 'محل الحقيقة');
  await page.goto('/#/settings?tab=alerts');
  await afterSplash(page);
  const panel = page.getByTestId('push-settings');
  const state = panel.getByTestId('push-state');
  const shot = (n: string) => panel.screenshot({ path: `test-results/screens/${info.project.name}-push-${n}.png`, animations: 'disabled' });
  const reopen = async () => {
    await page.goto('/#/');
    await expect(page.getByRole('heading', { name: 'لوحة التحكم' })).toBeVisible();
    await page.goto('/#/settings?tab=alerts');
  };
  await panel.getByTestId('push-enable').click();
  await expect(state).toHaveAttribute('data-state', 'on');

  // خدمة الإشعارات رفضت: لا «اتبعت»، ولا طلب تفعيل تاني (مش هيفرق)
  srv.test = { sent: 1, devices: 2, here: 'error' };
  await panel.getByTestId('push-test').click();
  await expect(panel).toContainText('ما وصلش: خدمة الإشعارات بتاعة المتصفح ما قبلتش');
  await expect(panel).toContainText('اتبعت لـ 1 من 1');
  await expect(panel).not.toContainText('الإشعار اتبعت للجهاز ده');
  await expect(state).toHaveAttribute('data-state', 'on');

  // السيرفر واقع أو المفاتيح غلط: السبب نفسه
  srv.configured = false;
  srv.error = 'E_PUSH_KEY_PAIR';
  await panel.getByTestId('push-test').click();
  await expect(panel).toContainText('مش من نفس التوليدة');
  await expect(state).toHaveAttribute('data-state', 'down');
  // ومن غير ما يدوس تجربة: أول ما الشاشة تتفتح، السبب ظاهر ومش مكتوب «متفعّلة»
  await reopen();
  await expect(state).toHaveAttribute('data-state', 'down');
  await expect(panel).toContainText('مش من نفس التوليدة');
  await expect(panel).not.toContainText('متفعّلة على الجهاز ده');
  await shot('down');
  srv.configured = true;

  // خدمة الإشعارات رفضت التوقيع والجهاز بمفتاح السيرفر الحالي: مش مفتاح قديم، والتفعيل تاني مش هيفرق
  srv.test = { sent: 0, devices: 1, here: 'key' };
  await panel.getByTestId('push-test').click();
  await expect(panel).toContainText('خدمة الإشعارات بتاعة المتصفح ما قبلتش');
  await expect(state).toHaveAttribute('data-state', 'on');

  // الاشتراك اتلغى أو بمفتاح قديم أو مش متسجل: «فعّلها تاني» باشتراك جديد
  for (const [here, text] of [['gone', 'اتلغى'], ['key', 'بمفتاح قديم'], ['missing', 'مش متسجل على السيرفر']] as const) {
    const before = await page.evaluate(() => (window as unknown as { __sub: { endpoint: string } }).__sub.endpoint);
    srv.test = { sent: 0, devices: here === 'missing' ? 0 : 1, here };
    if (here === 'key') srv.key = 'B' + 'C'.repeat(86);
    await panel.getByTestId('push-test').click();
    await expect(panel).toContainText(text);
    await expect(state).toHaveAttribute('data-state', 'stale');
    if (here === 'gone') await shot('gone');
    await panel.getByRole('button', { name: 'فعّلها تاني' }).click();
    await expect(state).toHaveAttribute('data-state', 'on');
    expect(await page.evaluate(() => (window as unknown as { __sub: { endpoint: string } }).__sub.endpoint)).not.toBe(before);
  }

  // القاعدة اتغيّرت ومفتاح السيرفر معاها: المتصفح لسه مشترك، والشاشة ما تقولش «متفعّلة»
  srv.key = 'B' + 'B'.repeat(86);
  await reopen();
  await expect(state).toHaveAttribute('data-state', 'stale');
  await shot('stale');
});
