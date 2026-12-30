import Dexie, { type Table } from 'dexie';
import { overpayCap } from '../lib/errors';
import { PROJECT_REF } from '../lib/project';

/**
 * التخزين على الجهاز (IndexedDB عن طريق Dexie):
 * - outbox: طابور العمليات اللي اتعملت بدون نت، بالترتيب. كل عملية ليها id من التطبيق، فلو اتبعتت مرتين ما بتتكررش.
 * - cache: آخر نسخة من البيانات اللي اتشافت (للفتح بدون نت).
 * - blobs: صور الاستلام اللي لسه ما اترفعتش.
 */
// البند 14: الشغل اليومي كله من غير نت: + التكلفة، والملاحظة الداخلية، والفحص السريع، والبيع
export type OpKind = 'intake' | 'status' | 'payment' | 'photo' | 'cost' | 'note' | 'check' | 'sale' | 'list';
/** ختم العملية: مشروع Supabase والمحل والمستخدم اللي عملوها. القاعدة بتحط محل اللي داخل، فمن غير الختم شغل محل كان بيدخل محل تاني */
export interface Owner {
  ref: string;
  shopId: string;
  userId: string;
  /** اسم الموظف، للعرض لزمايله في نفس المحل بس */
  name?: string;
}
export interface OutboxItem {
  id: string; // نفس id العملية (للمنع من التكرار)
  seq: number; // ترتيب الإرسال
  kind: OpKind;
  payload: Record<string, unknown>;
  createdAt: number;
  tries: number;
  status: 'pending' | 'failed';
  lastError?: string;
  /** B: الفرع اللي العملية اتعملت فيه */
  branch?: string | null;
  /** من غير ختم = ما بتتبعتش */
  owner?: Owner;
}
export interface CacheItem {
  key: string;
  value: unknown;
  updatedAt: number;
}
export interface BlobItem {
  id: string;
  deviceId: string;
  shopId: string;
  blob: Blob;
  createdAt: number;
}

export class LocalDB extends Dexie {
  outbox!: Table<OutboxItem, string>;
  cache!: Table<CacheItem, string>;
  blobs!: Table<BlobItem, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ outbox: 'id, seq, status', cache: 'key', blobs: 'id, deviceId' });
  }
}

let shared: LocalDB | null = null;
/** قاعدة لكل مشروع Supabase: شغل مشروع قديم ما بيتفتحش للإرسال خالص (القديم اسمه 'warsha' بس، وبيتقري من legacy.ts) */
export const localDb = () => (shared ??= new LocalDB(`warsha-${PROJECT_REF}`));

/** العملية تبع اللي داخل دلوقتي: نفس المشروع ونفس المحل ونفس المستخدم */
export const isMine = (x: Pick<OutboxItem, 'owner'>, me: Owner) => x.owner?.ref === me.ref && x.owner.shopId === me.shopId && x.owner.userId === me.userId;

let counter = 0;
/** يضيف عملية للطابور. لو نفس الـ id موجود، ما بيتضافش تاني */
export async function enqueue(db: LocalDB, owner: Owner, kind: OpKind, id: string, payload: Record<string, unknown>, now = Date.now(), branch: string | null = null): Promise<boolean> {
  return db.transaction('rw', db.outbox, async () => {
    if (await db.outbox.get(id)) return false;
    counter = (counter + 1) % 1000;
    await db.outbox.add({ id, seq: now * 1000 + counter, kind, payload, createdAt: now, tries: 0, status: 'pending', owner, ...(branch ? { branch } : {}) });
    return true;
  });
}

const mineBy = (db: LocalDB, me: Owner, status: OutboxItem['status']) =>
  db.outbox
    .where('status')
    .equals(status)
    .and((x) => isMine(x, me))
    .sortBy('seq');
export const pendingCount = async (db: LocalDB, me: Owner) => (await mineBy(db, me, 'pending')).length;
export const failedItems = (db: LocalDB, me: Owner) => mineBy(db, me, 'failed');

/** شغل على الجهاز مش تبع اللي داخل: زمايله في نفس المحل (بالاسم)، ومحلات تانية (العدد بس) */
export interface HeldWork {
  /** failed من n: السيرفر رفضها، وصاحبها لازم يبعتها تاني بنفسه */
  staff: { userId: string; name: string; n: number; failed: number }[];
  others: number;
}
export async function heldWork(db: LocalDB, me: Owner): Promise<HeldWork> {
  const out: HeldWork = { staff: [], others: 0 };
  await db.outbox.each((x) => {
    if (isMine(x, me)) return;
    const o = x.owner;
    if (!o || o.ref !== me.ref || o.shopId !== me.shopId) return void out.others++;
    let s = out.staff.find((y) => y.userId === o.userId);
    if (!s) out.staff.push((s = { userId: o.userId, name: o.name ?? '', n: 0, failed: 0 }));
    s.n++;
    if (x.status === 'failed') s.failed++;
  });
  return out;
}

/** نتيجة تنفيذ عملية: تمت، أو مشكلة شبكة (نوقف ونحاول بعدين بنفس الترتيب)، أو رفض نهائي من السيرفر */
export type RunResult = { ok: true } | { ok: false; network: true; error: string } | { ok: false; network: false; error: string };
export type Runner = (item: OutboxItem) => Promise<RunResult>;

/** بيبعت شغل المستخدم ده بس (الختم)، بالترتيب. مشكلة الشبكة بتوقف الإرسال (عشان الترتيب يفضل صح). الرفض النهائي بيتعلّم "فشل" ويكمّل */
export async function flush(db: LocalDB, me: Owner, run: Runner): Promise<{ sent: number; failed: number; stopped: boolean }> {
  let sent = 0;
  let failed = 0;
  const items = await mineBy(db, me, 'pending');
  for (const item of items) {
    const r = await run(item).catch((e: unknown) => ({ ok: false as const, network: true as const, error: String((e as Error)?.message ?? e) }));
    if (r.ok) {
      await db.outbox.delete(item.id); // اتبعتت للسيرفر: الطابور مكان مؤقت بس
      sent++;
      continue;
    }
    if (r.network) {
      await db.outbox.update(item.id, { tries: item.tries + 1, lastError: r.error });
      return { sent, failed, stopped: true };
    }
    await db.outbox.update(item.id, { tries: item.tries + 1, lastError: r.error, status: 'failed' });
    failed++;
  }
  return { sent, failed, stopped: false };
}

/** رجّع العمليات اللي فشلت للطابور (بعد ما المستخدم يصلّح السبب) */
export async function retryFailed(db: LocalDB, me: Owner): Promise<number> {
  const f = await failedItems(db, me);
  await Promise.all(f.map((x) => db.outbox.update(x.id, { status: 'pending' })));
  return f.length;
}

/** 0109: موافقة المستخدم على تسجيل زيادة دفعة مرفوضة كرصيد: نفس العملية بنفس p_id، فما تتسجلش مرتين. false = مفيش حاجة تتوافق عليها (اتبعتت، أو دوسة تانية) */
export async function approveOverpay(db: LocalDB, me: Owner, id: string): Promise<boolean> {
  return db.transaction('rw', db.outbox, async () => {
    const x = await db.outbox.get(id);
    if (!x || !isMine(x, me) || x.kind !== 'payment' || x.status !== 'failed' || overpayCap(x.lastError) == null) return false;
    await db.outbox.update(id, { status: 'pending', payload: { ...x.payload, p_allow_overpay: true } });
    return true;
  });
}

/** بيزيد مع كل خروج: رد اتطلب قبل الخروج ووصل بعده ما يتكتبش على الجهاز */
let epoch = 0;
export const cacheEpoch = () => epoch;
/** مسح النسخ المحفوظة على الجهاز (الخروج) */
export async function cacheWipe(db: LocalDB) {
  epoch++;
  await db.cache.clear();
}
/** زي cacheSet، بس لو محدش خرج من وقت الطلب (since = cacheEpoch ساعتها) */
export async function cacheSetSince(db: LocalDB, since: number, key: string, value: unknown) {
  await db.transaction('rw', db.cache, async () => {
    if (since === epoch) await cacheSet(db, key, value);
  });
}

export async function cacheSet(db: LocalDB, key: string, value: unknown, now = Date.now()) {
  await db.cache.put({ key, value, updatedAt: now });
}
export async function cacheGet<T>(db: LocalDB, key: string): Promise<{ value: T; updatedAt: number } | null> {
  const r = await db.cache.get(key);
  return r ? { value: r.value as T, updatedAt: r.updatedAt } : null;
}

/** خطأ من الشبكة ولا من السيرفر؟ (أخطاء الشبكة بتتعاد، والسيرفر لأ) */
export function isNetworkError(e: unknown): boolean {
  const m = String((e as { message?: unknown })?.message ?? e ?? '');
  return /Failed to fetch|NetworkError|network|Load failed|fetch failed|ECONNREFUSED|timeout/i.test(m);
}
/** المفتاح اتسجل قبل كده (العملية وصلت فعلًا في محاولة قبل كده): نعتبرها تمت */
export function isDuplicate(e: unknown): boolean {
  const o = e as { code?: string; message?: string } | null;
  return o?.code === '23505' || /duplicate key/i.test(o?.message ?? '');
}
