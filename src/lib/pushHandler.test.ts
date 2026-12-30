import { describe, expect, it } from 'vitest';
import { handlePush } from '../../supabase/functions/_shared/pushHandler';
import { vapidPairOk } from '../../supabase/functions/_shared/webpush';
import { openPush } from '../test/openPush';
import { TEXTS } from '../../supabase/functions/push/texts';
// @ts-expect-error سكريبت JS من غير أنواع
import { makePushKeys } from '../../scripts/push-keys.mjs';

const UA = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const keys = (await makePushKeys()) as Record<string, string>;
const other = (await makePushKeys()) as Record<string, string>;
const ENV: Record<string, string> = {
  ...keys,
  VAPID_SUBJECT: 'mailto:a@example.com',
  SUPABASE_URL: 'https://ref.supabase.co',
  SUPABASE_PUBLISHABLE_KEYS: '{"default":"PUB"}',
  SUPABASE_SECRET_KEYS: '{"default":"SEC"}',
  // مفاتيح Legacy موجودة في البيئة، والدالة ما بتلمسهاش
  SUPABASE_ANON_KEY: 'LEGACY',
  SUPABASE_SERVICE_ROLE_KEY: 'LEGACY',
};
/** اسم الجهاز في العنوان = رد خدمة الإشعارات عليه */
const sub = (status: number) => ({ id: `s${status}`, endpoint: `https://push.example.com/${status}`, locale: 'ar', ...UA });

async function call(init: { method?: string; headers?: Record<string, string>; body?: unknown }, o: { env?: Record<string, string>; subs?: ReturnType<typeof sub>[]; due?: unknown[] } = {}) {
  const seen: { url: string; headers: Headers; body: string; raw: unknown }[] = [];
  const env = { ...ENV, ...o.env };
  const fetcher = (async (url: string, i: RequestInit = {}) => {
    seen.push({ url, headers: new Headers(i.headers), body: typeof i.body === 'string' ? i.body : '', raw: i.body });
    if (url.startsWith('https://hang.')) return new Promise((_, no) => i.signal?.addEventListener('abort', () => no(i.signal!.reason)));
    if (url.startsWith('https://push.example.com/')) return new Response(null, { status: Number(url.split('/').pop()) });
    if (url.includes('push_subscriptions')) return Response.json(o.subs ?? []);
    if (url.endsWith('push_due')) return Response.json(o.due ?? []);
    return Response.json(1);
  }) as typeof fetch;
  const req = new Request('https://ref.supabase.co/functions/v1/push', { method: init.method ?? 'POST', headers: init.headers, body: init.method === 'GET' ? undefined : JSON.stringify(init.body ?? {}) });
  const res = await handlePush(req, { get: (k) => env[k] ?? '', texts: TEXTS, fetcher, sendTimeoutMs: 50 });
  return { status: res.status, body: await res.json(), seen, db: seen.filter((x) => x.url.startsWith('https://ref.')) };
}
const USER = { Authorization: 'Bearer USER' };
const CRON = { 'x-cron-secret': keys.PUSH_CRON_SECRET };

describe('دالة push: المفاتيح', () => {
  it('المفتاحين من نفس التوليدة بس', async () => {
    expect(await vapidPairOk({ publicKey: keys.VAPID_PUBLIC_KEY, privateKey: keys.VAPID_PRIVATE_KEY })).toBe(true);
    expect(await vapidPairOk({ publicKey: keys.VAPID_PUBLIC_KEY, privateKey: other.VAPID_PRIVATE_KEY })).toBe(false);
    expect(await vapidPairOk({ publicKey: 'x', privateKey: keys.VAPID_PRIVATE_KEY })).toBe(false);
    const mixed = { env: { VAPID_PRIVATE_KEY: other.VAPID_PRIVATE_KEY } };
    for (const init of [{ method: 'GET' }, { headers: USER, body: { test: true } }, { headers: CRON }]) {
      const r = await call(init, mixed);
      expect([r.status, r.body]).toEqual([503, { error: 'E_PUSH_KEY_PAIR' }]);
      expect(r.seen).toEqual([]);
    }
    expect((await call({ method: 'GET' })).body).toEqual({ publicKey: keys.VAPID_PUBLIC_KEY });
  });

  it.each(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_SECRET_KEYS'])('من غير %s: مش متجهّزة، حتى لو مفاتيح Legacy موجودة', async (k) => {
    const r = await call({ method: 'GET' }, { env: { [k]: '' } });
    expect([r.status, r.body]).toEqual([503, { error: 'E_PUSH_DISABLED' }]);
  });
});

describe('دالة push: إشعار التجربة', () => {
  it('بيقول وصل لكام جهاز فعلًا، ونتيجة الجهاز ده بالذات', async () => {
    const subs = [sub(201), sub(410), sub(403), sub(500)];
    for (const [status, here] of [[201, 'sent'], [410, 'gone'], [403, 'key'], [500, 'error'], [999, 'missing']] as const) {
      const r = await call({ headers: USER, body: { test: true, endpoint: `https://push.example.com/${status}` } }, { subs });
      expect(r.body).toEqual({ sent: 1, devices: 4, here });
    }
    expect((await call({ headers: USER, body: { test: true } })).body).toEqual({ sent: 0, devices: 0, here: 'missing' });
  });

  it('الأجهزة بتتقري بدخول المستخدم والمفتاح العام، والنتيجة بتتسجل بالسري في apikey بس', async () => {
    const { db } = await call({ headers: USER, body: { test: true } }, { subs: [sub(410)] });
    expect(db.map((x) => [x.url.split('/v1/')[1].split('?')[0], x.headers.get('apikey'), x.headers.get('authorization')])).toEqual([
      ['push_subscriptions', 'PUB', 'Bearer USER'],
      ['rpc/push_result', 'SEC', null],
    ]);
    expect(JSON.parse(db[1].body)).toEqual({ p_rows: [{ sub_id: 's410', status: 410, gone: true }] });
    expect((await call({ body: { test: true } })).status).toBe(401);
  });
});

describe('دالة push: الإرسال الدوري', () => {
  it('من غير سر الجدولة: 403 ومفيش أي طلب', async () => {
    for (const headers of <Record<string, string>[]>[{}, { 'x-cron-secret': 'x' }, USER]) {
      const r = await call({ headers });
      expect(r.status).toBe(403);
      expect(r.seen).toEqual([]);
    }
    expect((await call({ headers: { 'x-cron-secret': '' } }, { env: { PUSH_CRON_SECRET: '' } })).status).toBe(403);
  });

  it('جهاز ما بيردّش ما يوقّفش الباقي، والنتيجة بتتسجل', async () => {
    const hang = Array.from({ length: 10 }, (_, i) => ({ ...sub(201), sub_id: `h${i}`, endpoint: `https://hang.example.com/${i}` }));
    const due = [...hang, { ...sub(201), sub_id: 'ok' }].map((d) => ({ ...d, key: d.sub_id, kind: 'short', args: { name: 'x', qty: 1 }, link: '/', token: 'a'.repeat(32) }));
    const r = await call({ headers: CRON }, { due });
    expect(r.body).toEqual({ sent: 1, gone: 0 });
    expect(r.db.at(-1)!.url).toContain('push_result');
    expect(r.db.at(-1)!.body.match(/sub_id/g)).toHaveLength(11);
  });

  it('القاعدة ما ردّتش خالص: 502 بالكود، مش خطأ من غير شرح', async () => {
    const fetcher = (async () => Promise.reject(new TypeError('no route'))) as unknown as typeof fetch;
    const res = await handlePush(new Request('https://ref.supabase.co/functions/v1/push', { method: 'POST', headers: CRON, body: '{}' }), { get: (k) => ENV[k] ?? '', texts: TEXTS, fetcher });
    expect([res.status, await res.json(), res.headers.get('access-control-allow-origin')]).toEqual([502, { error: 'E_PUSH_DB' }, '*']);
  });

  it('بالسر: القاعدة بالمفتاح السري في apikey بس، ومفيش مفتاح Legacy ولا سري بيطلع لأي جهاز', async () => {
    const due = [{ sub_id: 's201', ...sub(201), key: 'k', kind: 'short', args: { name: 'x', qty: 1 }, link: '/inventory', token: 'a'.repeat(32) }];
    const r = await call({ headers: CRON }, { due });
    expect(r.body).toEqual({ sent: 1, gone: 0 });
    expect(r.db.map((x) => [x.url.split('/rpc/')[1], x.headers.get('apikey'), x.headers.get('authorization')])).toEqual([
      ['push_due', 'SEC', null],
      ['push_result', 'SEC', null],
    ]);
    const all = JSON.stringify(r.seen.map((x) => [...x.headers]));
    expect(all).not.toContain('LEGACY');
    expect(JSON.stringify(r.seen.filter((x) => x.url.includes('push.example')).map((x) => [...x.headers]))).not.toContain('SEC');
    // جوه الرسالة المشفّرة نفسها: المفتاح العام بس
    const msg = await openPush(new Uint8Array(r.seen.find((x) => x.url.includes('push.example'))!.raw as ArrayBuffer));
    expect(JSON.parse(msg).ack.key).toBe('PUB');
    expect(msg).not.toMatch(/SEC|LEGACY/);
  });
});
