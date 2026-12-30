// منطق دالة push من غير أي اعتماد على Deno، عشان يتجرّب في src/lib/pushHandler.test.ts. الدالة نفسها: ../push/index.ts
import { sendPush, vapidPairOk, type VapidKeys } from './webpush.ts';
import { planMessages, testMessage, type DueRow, type Texts } from './pushText.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export interface PushEnv {
  get: (name: string) => string;
  texts: Texts;
  fetcher?: typeof fetch;
  sendTimeoutMs?: number;
}

/** مفاتيح Supabase الجديدة: كل متغير JSON فيه المفاتيح بأسمائها، والأساسي اسمه default */
function apiKey(env: PushEnv, name: 'SUPABASE_PUBLISHABLE_KEYS' | 'SUPABASE_SECRET_KEYS'): string {
  try {
    const k = (JSON.parse(env.get(name)) as Record<string, unknown>).default;
    return typeof k === 'string' ? k : '';
  } catch {
    return '';
  }
}

// مقارنة من غير تسريب بالتوقيت
function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/** نتيجة جهاز واحد: وصل لخدمة الإشعارات، أو الاشتراك اتلغى، أو اتعمل بمفتاح قديم، أو الخدمة نفسها رفضت */
export type Outcome = 'sent' | 'gone' | 'key' | 'error';
interface Sent {
  sub_id: string;
  status: number;
  gone: boolean;
}
export const outcome = (r: Pick<Sent, 'status' | 'gone'>): Outcome => (r.status >= 200 && r.status < 300 ? 'sent' : r.gone ? 'gone' : r.status === 401 || r.status === 403 ? 'key' : 'error');

/** القاعدة ما ردّتش خالص: نفس شكل باقي الأخطاء، عشان الواجهة تقول السبب */
export const handlePush = (req: Request, env: PushEnv): Promise<Response> => handle(req, env).catch(() => json({ error: 'E_PUSH_DB' }, 502));

async function handle(req: Request, env: PushEnv): Promise<Response> {
  const fetcher = env.fetcher ?? fetch;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'E_BAD_INPUT' }, 405);

  const keys: VapidKeys = { publicKey: env.get('VAPID_PUBLIC_KEY'), privateKey: env.get('VAPID_PRIVATE_KEY'), subject: env.get('VAPID_SUBJECT') };
  const publishable = apiKey(env, 'SUPABASE_PUBLISHABLE_KEYS');
  const secret = apiKey(env, 'SUPABASE_SECRET_KEYS');
  if (!keys.publicKey || !keys.privateKey || !/^(mailto:|https:\/\/)/.test(keys.subject) || !publishable || !secret) return json({ error: 'E_PUSH_DISABLED' }, 503);
  // المفتاحين من توليدتين مختلفتين: كل إشعار هيترفض، فمحدش يشترك بيهم أصلًا
  if (!(await vapidPairOk(keys))) return json({ error: 'E_PUSH_KEY_PAIR' }, 503);
  if (req.method === 'GET') return json({ publicKey: keys.publicKey });

  const base = env.get('SUPABASE_URL');
  // المفتاح السري في apikey بس: في Authorization بيترفض (مش JWT)
  const asServer = (fn: string, body: unknown) => fetcher(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // بيبعت بالتوازي (10 في نفس الوقت بالكتير)
  async function sendAll(items: { sub: { id: string; endpoint: string; p256dh: string; auth: string }; message: unknown }[]): Promise<Sent[]> {
    const results: Sent[] = [];
    let i = 0;
    async function worker() {
      while (i < items.length) {
        const it = items[i++];
        try {
          results.push({ sub_id: it.sub.id, ...(await sendPush(it.sub, it.message, keys, { fetcher, timeoutMs: env.sendTimeoutMs })) });
        } catch {
          results.push({ sub_id: it.sub.id, status: 0, gone: false });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(10, items.length) }, worker));
    // تسجيل النتيجة في القاعدة (الأجهزة اللي لغت بتتشال). لو وقع، الإشعار نفسه اتبعت خلاص
    if (results.length) await asServer('push_result', { p_rows: results }).catch(() => undefined);
    return results;
  }

  let body: { test?: boolean; endpoint?: unknown } = {};
  try {
    body = ((await req.json()) ?? {}) as typeof body;
  } catch {
    body = {};
  }

  // إشعار تجربة: لأجهزة المستخدم نفسه بس (RLS: كل واحد يشوف اشتراكاته بس)
  if (body.test === true) {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'E_AUTH_REQUIRED' }, 401);
    const r = await fetcher(`${base}/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth,locale&deleted_at=is.null`, { headers: { apikey: publishable, Authorization: auth } });
    if (!r.ok) return r.status >= 500 ? json({ error: 'E_PUSH_DB' }, 502) : json({ error: 'E_AUTH_REQUIRED' }, 401);
    const subs = (await r.json()) as { id: string; endpoint: string; p256dh: string; auth: string; locale: string }[];
    const results = await sendAll(subs.map((s) => ({ sub: s, message: testMessage(env.texts, s.locale) })));
    // here: الجهاز اللي المستخدم واقف عليه بالذات (missing = مش مسجّل على السيرفر)
    const mine = subs.find((s) => s.endpoint === body.endpoint);
    const here = results.find((x) => x.sub_id === mine?.id);
    return json({ sent: results.filter((x) => outcome(x) === 'sent').length, devices: subs.length, here: here ? outcome(here) : 'missing' });
  }

  // الإرسال الدوري: بسر الجدولة بس
  if (!same(req.headers.get('x-cron-secret') ?? '', env.get('PUSH_CRON_SECRET'))) return json({ error: 'E_FORBIDDEN' }, 403);
  const r = await asServer('push_due', {});
  if (!r.ok) return json({ error: 'E_PUSH_DB' }, 502);
  const rows = (await r.json()) as DueRow[];
  // زرار "اتقرا" في الإشعار: بيكلّم push_ack بالمفتاح العام والـ token بتاع الإشعار ده بس
  const results = await sendAll(planMessages(env.texts, rows, { url: `${base}/rest/v1/rpc/push_ack`, key: publishable }));
  return json({ sent: results.filter((x) => outcome(x) === 'sent').length, gone: results.filter((x) => x.gone).length });
}
