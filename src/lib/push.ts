import { supabase } from './supabase';

/**
 * إشعارات على الجهاز (Web Push) من ناحية الواجهة:
 * - المفتاح العام بييجي من Edge Function اسمها push (مفيش أي مفتاح في الواجهة).
 * - الاشتراك (endpoint + مفاتيح الجهاز العامة) بيتحفظ في قاعدة البيانات لصاحبه بس.
 * - عند الخروج: الاشتراك بيتشال، عشان اللي يدخل بعده على نفس الجهاز ما يوصلوش إشعارات حد تاني.
 */

/**
 * stale: المتصفح لسه مشترك، بس السيرفر ما يعرفش الجهاز ده أو مفتاحه اتغيّر، فمفيش إشعار هيوصل لحد ما يتفعّل تاني.
 * down: الجهاز متفعّل، بس دالة الإشعارات نفسها مش متجهّزة أو مفاتيحها غلط، فالتفعيل تاني مش هيفرق.
 */
export type PushState = 'unsupported' | 'denied' | 'off' | 'on' | 'stale' | 'down';

/** السيرفر نفسه قال إنه مش بيبعت، مش النت اللي وقع */
export const serverDown = (e: unknown) => e instanceof Error && (e.message === 'E_PUSH_DISABLED' || e.message === 'E_PUSH_KEY_PAIR');

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64url(b: ArrayBuffer | null): string {
  if (!b) return '';
  let s = '';
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** الـ service worker لو موجود (في وضع التطوير مش موجود)، من غير ما نستنى للأبد */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  const r = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (!r) return null;
  if (r.active) return r;
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((res) => setTimeout(() => res(null), 4000))]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const r = await registration();
  return r ? r.pushManager.getSubscription().catch(() => null) : null;
}

/** كود الخطأ اللي الدالة ردّت بيه، أو الخطأ نفسه (شبكة مثلًا) */
async function pushError(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown }).context;
  // الدالة مش منشورة على المشروع أصلًا
  if (ctx instanceof Response && ctx.status === 404) return new Error('E_PUSH_DISABLED');
  const body = ctx instanceof Response ? ((await ctx.json().catch(() => null)) as { error?: unknown } | null) : null;
  if (typeof body?.error === 'string') return new Error(body.error);
  // المتصفح ما وصلش للدالة: السبب الحقيقي جوه context
  return ctx instanceof Error ? ctx : error instanceof Error ? error : new Error(String(error));
}

/** المفتاح العام من السيرفر. لو مش متجهّز أو المفاتيح غلط: خطأ بالكود */
export async function serverKey(): Promise<string> {
  const { data, error } = await supabase.functions.invoke('push', { method: 'GET', timeout: 10_000 });
  if (error) throw await pushError(error);
  const k = (data as { publicKey?: unknown } | null)?.publicKey;
  if (typeof k !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(k)) throw new Error('E_PUSH_DISABLED');
  return k;
}

const keyOf = (sub: PushSubscription) => (sub.options.applicationServerKey ? bytesToB64url(sub.options.applicationServerKey) : null);

/** problem: سبب down */
export async function pushState(): Promise<{ state: PushState; problem?: unknown }> {
  if (!pushSupported()) return { state: 'unsupported' };
  if (Notification.permission === 'denied') return { state: 'denied' };
  const sub = await currentSubscription();
  if (!sub) return { state: 'off' };
  const [key, row] = await Promise.all([serverKey().catch((e: unknown) => ({ problem: e })), supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint).maybeSingle()]);
  if (typeof key !== 'string' && serverDown(key.problem)) return { state: 'down', problem: key.problem };
  const mine = keyOf(sub);
  // من غير نت، أو السيرفر ما ردّش، أو المتصفح ما بيقولش مفتاحه: مش معروف، فبنسيب حالة المتصفح
  return { state: (typeof key === 'string' && mine && key !== mine) || (!row.error && !row.data) ? 'stale' : 'on' };
}

/** من السيرفر الأول، عشان الاشتراك الملغي ما يتعدّش جهاز تاني في إشعار التجربة */
async function dropSubscription(sub: PushSubscription): Promise<void> {
  await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint }).then(
    () => undefined,
    () => undefined,
  );
  await sub.unsubscribe().catch(() => undefined);
}

export type EnableResult = 'on' | 'unsupported' | 'denied';

/** fresh: اشتراك جديد حتى لو المتصفح لسه مشترك (القديم خدمة الإشعارات لغته) */
export async function enablePush(locale: string, fresh = false): Promise<EnableResult> {
  if (!pushSupported()) return 'unsupported';
  const reg = await registration();
  if (!reg) return 'unsupported';
  const key = await serverKey();
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  let sub = await reg.pushManager.getSubscription();
  // اتغيّر مفتاح السيرفر: اشتراك جديد
  if (sub && (fresh || keyOf(sub) !== key)) {
    await dropSubscription(sub);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) });
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: bytesToB64url(sub.getKey('p256dh')),
    p_auth: bytesToB64url(sub.getKey('auth')),
    p_locale: locale === 'en' ? 'en' : 'ar',
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw error;
  return 'on';
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) await dropSubscription(sub);
}

/** here: نتيجة الجهاز ده بالذات. sent = وصل لخدمة الإشعارات (مش معناه إنه ظهر على الشاشة) */
export interface TestResult {
  sent: number;
  devices: number;
  here: 'sent' | 'gone' | 'key' | 'error' | 'missing';
}
export async function sendTestPush(): Promise<TestResult> {
  const sub = await currentSubscription();
  const { data, error } = await supabase.functions.invoke('push', { body: { test: true, endpoint: sub?.endpoint ?? null } });
  if (error) throw await pushError(error);
  const d = (data ?? {}) as Partial<TestResult>;
  let here = d.here ?? 'error';
  // الرفض مش بسبب مفتاح قديم لو الجهاز متفعّل بمفتاح السيرفر الحالي (مثلًا إيميل VAPID_SUBJECT مرفوض): التفعيل تاني مش هيفرق
  if (here === 'key' && sub && (await serverKey().catch(() => null)) === keyOf(sub)) here = 'error';
  return { sent: Number(d.sent ?? 0), devices: Number(d.devices ?? 0), here };
}
