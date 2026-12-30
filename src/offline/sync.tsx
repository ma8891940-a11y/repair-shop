import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { uploadDevicePhoto } from '../lib/photos';
import { BRANCH_HEADER, branchOfOp } from '../lib/branchHeader';
import { useAuth } from '../app/auth';
import { PROJECT_REF } from '../lib/project';
import { approveOverpay, enqueue, failedItems, flush, heldWork, isDuplicate, isNetworkError, localDb, pendingCount, retryFailed, type HeldWork, type OpKind, type OutboxItem, type Owner, type Runner, type RunResult } from './outbox';

/**
 * المزامنة: العمليات الأساسية (استلام، تغيير حالة، دفعة، صور) بتتسجل على الجهاز الأول لو النت فاصل،
 * وبتتبعت لوحدها بالترتيب أول ما النت يرجع. كل عملية بتتبعت بحساب اللي عملها بس (الختم في outbox.ts). تغيير الحالة بيتبعت بقاعدة "آخر تعديل بالوقت يكسب" (apply_status_lww).
 */
interface SyncState {
  online: boolean;
  pending: number;
  failed: number;
  /** شغل على الجهاز لحد تاني: بيفضل مكانه لحد ما صاحبه يدخل */
  held: HeldWork;
  syncing: boolean;
  lastSync: number | null;
  /** يسجّل عملية في الطابور ويحاول يبعتها على طول لو فيه نت */
  queue: (kind: OpKind, id: string, payload: Record<string, unknown>) => Promise<void>;
  syncNow: () => Promise<void>;
  retry: () => Promise<void>;
  /** يسجّل زيادة دفعة مرفوضة كرصيد للعميل. true = وصلت للسيرفر */
  approve: (id: string) => Promise<boolean>;
}
const NONE: HeldWork = { staff: [], others: 0 };
const Ctx = createContext<SyncState>({
  online: true,
  pending: 0,
  failed: 0,
  held: NONE,
  syncing: false,
  lastSync: null,
  queue: async () => {},
  syncNow: async () => {},
  retry: async () => {},
  approve: async () => false,
});
export const useSync = () => useContext(Ctx);

type Headed = { setHeader: (name: string, value: string) => unknown };
/** هيدر على طلب واحد بس (مش على كل الطلبات اللي شغالة في نفس الوقت) */
const withHeader = <Q extends Headed>(q: Q, name: string, value?: string | null): Q => (value ? (q.setHeader(name, value) as Q) : q);
type Wrap = <Q extends Headed>(q: Q) => Q;

/** الدخول خلص وقته في نص عملية طويلة: مش رفض من القاعدة، والمحاولة الجاية بتوكن جديد */
const expired = (e: unknown) => /JWT expired|"exp" claim/i.test(String((e as { message?: string } | null)?.message ?? ''));
const res = (error: unknown): RunResult => (isNetworkError(error) || expired(error) ? { ok: false, network: true, error: String((error as Error)?.message ?? error) } : { ok: false, network: false, error: String((error as { message?: string })?.message ?? error) });
/** إضافة صف ممكن تكون وصلت في محاولة قبل كده: التكرار = تمت */
async function insertOnce(table: string, row: Record<string, unknown>, H: Wrap) {
  const { error } = await H(supabase.from(table).insert(row));
  if (error && !isDuplicate(error)) throw error;
}

/** القاعدة أقدم من 0106: ما تعرفش عمود الإثبات. ده السبب الوحيد اللي الإثبات بيتشال عشانه */
const noProofColumn = (e: unknown) => {
  const { code, message } = e as { code?: string; message?: string };
  return code === 'PGRST204' && /'intake_attestation(_name)?'/.test(message ?? '');
};

interface NewCustomer {
  id: string;
  name?: string;
  area?: string | null;
}
/** العميل الجديد اللي الفورم دي سجّلته (بنفس رقمها) في محاولة قبل كده: الاسم والمنطقة بيبقوا اللي على الشاشة */
export async function fixCustomer(c: NewCustomer | null, H: Wrap = (q) => q): Promise<boolean> {
  if (!c) return true;
  const { data, error } = await H(supabase.from('customers').update({ name: c.name, area: c.area })).eq('id', c.id).select('id');
  if (error) throw error;
  return data?.length === 1;
}

/**
 * الجهاز اتسجل في محاولة قبل كده من نفس الفورم (والرد كان خطأ)، والموظف ممكن يكون صلّح حاجة بعدها: المتسجل بيبقى اللي على الشاشة.
 * الجهاز ما بيتنقلش لعميل تاني أبدًا، والجهاز اللي حد بدأ شغل عليه ما بيتلمسش. false = فضل بالبيانات الأولى
 */
export async function fixIntake(p: Record<string, unknown>, H: Wrap = (q) => q): Promise<boolean> {
  const d = p.device as Record<string, unknown>;
  const edits = Object.fromEntries(['brand', 'model', 'imei', 'color', 'device_type', 'accessories', 'issue', 'cosmetic_condition', 'priority', 'est_minutes', 'pickup_on'].filter((k) => k in d).map((k) => [k, d[k]]));
  // صفر صفوف = الصلاحية أو الحالة ما تسمحش
  const one = (r: { data: unknown[] | null; error: unknown }) => {
    if (r.error) throw r.error;
    return r.data?.length === 1;
  };
  if (!one(await H(supabase.from('devices').update(edits)).eq('id', d.id as string).eq('status', 'received').select('id'))) return false;
  const cost = one(await H(supabase.from('device_costs').update({ estimated_cost: (p.cost as { estimated_cost?: unknown }).estimated_cost ?? null })).eq('device_id', d.id as string).is('final_cost', null).select('id'));
  return (await fixCustomer(p.customer as NewCustomer | null, H)) && cost;
}

/** تنفيذ عملية من الطابور على السيرفر */
export async function runItem(item: OutboxItem, token?: string): Promise<RunResult> {
  const p = item.payload;
  // الدخول بتاع صاحب العملية على كل خطوة: لو حد تاني دخل في النص (حتى من تبويب تاني)، الباقي ما يروحش لمحله
  const A: Wrap = (q) => withHeader(q, 'Authorization', token && `Bearer ${token}`);
  // B: العملية بتتسجل في الفرع اللي اتعملت فيه (حتى لو المستخدم بدّل الفرع بعدها)
  const H: Wrap = (q) => withHeader(A(q), BRANCH_HEADER, item.branch);
  try {
    if (item.kind === 'status') {
      const { data, error } = await H(supabase.rpc('apply_status_lww', { p_device: p.device, p_status: p.status, p_client_ts: new Date(item.createdAt).toISOString() }));
      if (error) throw error;
      return { ok: true, ...(data as object) } as RunResult;
    }
    if (item.kind === 'payment') {
      // 0110: الدفعة بتتسجل بتاريخ ما الفلوس اتقبضت، مش بتاريخ ما النت رجع
      let { error } = await H(supabase.rpc('record_payment', { p_collected_at: new Date(item.createdAt).toISOString(), ...p }));
      // القاعدة أقدم من 0110 (الموقع بيتنشر قبل ما ملف SQL يتشغّل): زي الأول، بتاريخ المزامنة
      if (error?.code === 'PGRST202') ({ error } = await H(supabase.rpc('record_payment', p)));
      if (error) throw error;
      return { ok: true };
    }
    if (item.kind === 'intake') {
      const device = { ...(p.device as Record<string, unknown>) };
      // الجهاز اتسجل في محاولة قبل كده: الباقي بس. إعادة إضافته ممكن تترفض بحاجة تانية (حد الباقة بيتحسب قبل فحص التكرار)
      const had = await A(supabase.from('devices').select('id')).eq('id', device.id as string).maybeSingle();
      if (had.error) throw had.error;
      if (!had.data) {
        if (p.customer) {
          const c = p.customer as { id: string; phone: string };
          const { error } = await H(supabase.from('customers').insert(c));
          if (error && isDuplicate(error)) {
            // الرقم متسجل قبل كده (اتضاف من جهاز تاني وانت بدون نت): الجهاز بيتربط بالعميل الموجود
            const { data: ex } = await A(supabase.from('customers').select('id')).eq('phone', c.phone).is('deleted_at', null).maybeSingle();
            if (ex && ex.id !== c.id) device.customer_id = ex.id;
          } else if (error) throw error;
        }
        try {
          await insertOnce('devices', device, H);
        } catch (e) {
          if (!noProofColumn(e)) throw e;
          delete device.intake_attestation;
          delete device.intake_attestation_name;
          await insertOnce('devices', device, H);
        }
      }
      await insertOnce('device_costs', p.cost as Record<string, unknown>, H);
      if (p.check) await insertOnce('device_checks', p.check as Record<string, unknown>, H);
      const kept = !!had.data && !!p.edited && !(await fixIntake(p, H));
      const dev = p.device as { id: string };
      // كلمة السر قبل المسار: لو المسار اترفض، ما تفضلش واقفة على الجهاز
      if (p.lock) {
        const { error } = await H(supabase.rpc('set_device_passcode', { p_device_id: dev.id, ...(p.lock as object) }));
        if (error) throw error;
      }
      if (p.route) {
        // المسار مرة واحدة بس (لو الجهاز ملوش خطوات)
        const { count } = await A(supabase.from('repair_steps').select('id', { count: 'exact', head: true })).eq('device_id', dev.id);
        if (!count) {
          const { error } = await H(supabase.rpc('set_route', { p_device: dev.id, p_route: p.route }));
          if (error) throw error;
        }
      }
      // الباقي وصل، بس التعديل اللي الموظف كتبه ما اتسجلش: لازم يعرف
      if (kept) throw new Error('E_INTAKE_KEPT');
      return { ok: true };
    }
    if (item.kind === 'photo') {
      const blob = await localDb().blobs.get(item.id);
      if (!blob) return { ok: true };
      await uploadDevicePhoto(blob.shopId, blob.deviceId, new File([blob.blob], 'photo.jpg', { type: blob.blob.type || 'image/jpeg' }), token);
      await localDb().blobs.delete(item.id);
      return { ok: true };
    }
    if (item.kind === 'cost') {
      // آخر تعديل يكسب: لو فيه صف للجهاز بيتعدّل، وإلا بيتضاف بنفس الـ id
      const { data: row, error: se } = await A(supabase.from('device_costs').select('id')).eq('device_id', p.device_id as string).is('deleted_at', null).maybeSingle();
      if (se) throw se;
      const vals = { estimated_cost: p.estimated_cost ?? null, final_cost: p.final_cost ?? null };
      const { error } = row ? await A(supabase.from('device_costs').update(vals)).eq('id', row.id) : await A(supabase.from('device_costs').insert({ id: p.id, shop_id: p.shop_id, device_id: p.device_id, ...vals }));
      if (error && !isDuplicate(error)) throw error;
      return { ok: true };
    }
    if (item.kind === 'note') {
      await insertOnce('device_notes', p, H);
      return { ok: true };
    }
    if (item.kind === 'check') {
      const { error } = await H(supabase.from('device_checks').upsert(p));
      if (error) throw error;
      return { ok: true };
    }
    if (item.kind === 'sale') {
      // record_sale بـ p_id: لو وصلت قبل كده ما بتتكررش
      const { error } = await H(supabase.rpc('record_sale', p));
      if (error) throw error;
      return { ok: true };
    }
    if (item.kind === 'list') {
      // إضافة أو حذف من قايمة اتعمل من غير نت: لو القايمة لسه على الافتراضي، بتتنسخ للمحل الأول
      const seed = (p.seed as Record<string, unknown>[] | undefined) ?? [];
      const listName = (p.op === 'add' ? (p.row as { list: string }).list : p.list) as string;
      if (seed.length) {
        const { count } = await A(supabase.from('shop_lists').select('id', { count: 'exact', head: true })).eq('list', listName);
        if (!count) {
          const { error } = await A(supabase.from('shop_lists').insert(seed));
          if (error && !isDuplicate(error)) throw error;
        }
      }
      if (p.op === 'add') {
        await insertOnce('shop_lists', p.row as Record<string, unknown>, H);
      } else {
        let q = A(supabase.from('shop_lists').update({ deleted_at: new Date(item.createdAt).toISOString() })).eq('list', listName).eq('value', p.value as string).is('deleted_at', null);
        q = p.parent ? q.eq('parent', p.parent as string) : q.is('parent', null);
        const { error } = await q;
        if (error) throw error;
      }
      return { ok: true };
    }
    return { ok: false, network: false, error: 'E_UNKNOWN_OP' };
  } catch (e) {
    return res(e);
  }
}

/**
 * قبل كل عملية: الجلسة اللي على الجهاز لسه بتاعة صاحبها؟ (الجلسة مشتركة بين التبويبات، فممكن حد تاني يكون دخل من تبويب تاني)
 * لو لأ: الإرسال بيقف والعملية بتفضل مستنية زي ما هي.
 */
export function sendAs(me: Owner, session: () => Promise<{ userId: string; token: string } | null>, run: (i: OutboxItem, token: string) => Promise<RunResult>): Runner {
  return async (item) => {
    const s = await session();
    return s?.userId === me.userId ? run(item, s.token) : { ok: false, network: true, error: 'E_SESSION_CHANGED' };
  };
}
const liveSession = async () => {
  const { data } = await supabase.auth.getSession();
  return data.session ? { userId: data.session.user.id, token: data.session.access_token } : null;
};

/** ختم اللي داخل دلوقتي. null = مفيش حد داخل، فمفيش إرسال */
export function useOwner(): Owner | null {
  const { profile, session } = useAuth();
  // بيانات الموظف لازم تكون بتاعة الجلسة نفسها (وقت ما حد يخرج وحد يدخل ممكن يختلفوا لحظة)
  const { id, shop_id, full_name, deleted_at } = (profile?.id === session?.user.id ? profile : null) ?? {};
  return useMemo(() => (id && shop_id && !deleted_at ? { ref: PROJECT_REF, shopId: shop_id, userId: id, name: full_name ?? '' } : null), [id, shop_id, full_name, deleted_at]);
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const me = useOwner();
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [held, setHeld] = useState<HeldWork>(NONE);
  const busy = useRef(false);
  // اللي داخل دلوقتي: مزامنة بدأت لمستخدم وخلصت بعد ما خرج ما تعرضش أرقامه للي بعده
  const current = useRef(me);
  current.current = me;

  const refresh = useCallback(async () => {
    const db = localDb();
    const [p, f, h] = me ? await Promise.all([pendingCount(db, me), failedItems(db, me).then((x) => x.length), heldWork(db, me)]) : [0, 0, NONE];
    if (current.current !== me) return;
    setPending(p);
    setFailed(f);
    setHeld(h);
  }, [me]);

  const syncNow = useCallback(async () => {
    if (!me || busy.current || !navigator.onLine) return;
    busy.current = true;
    setSyncing(true);
    try {
      const r = await flush(localDb(), me, sendAs(me, liveSession, runItem));
      if (!r.stopped) setLastSync(Date.now());
      // محاولة وقعت بعد ما المتصفح قال «متصل»: مفيش حدث تاني هييجي، فالمحاولة الناجحة هي اللي بترجّع المؤشر
      setOnline(!r.stopped && navigator.onLine);
    } finally {
      busy.current = false;
      setSyncing(false);
      await refresh();
      // حد تاني دخل والمزامنة شغالة: محاولته اتسابت، فبتتعمل دلوقتي
      if (current.current !== me) void latest.current();
    }
  }, [me, refresh]);
  const latest = useRef(syncNow);
  latest.current = syncNow;

  const queue = useCallback(
    async (kind: OpKind, id: string, payload: Record<string, unknown>) => {
      if (!me) throw new Error('E_AUTH_REQUIRED');
      await enqueue(localDb(), me, kind, id, payload, Date.now(), branchOfOp(payload));
      await refresh();
      void syncNow();
    },
    [me, refresh, syncNow],
  );
  const retry = useCallback(async () => {
    if (!me) return;
    await retryFailed(localDb(), me);
    await refresh();
    await syncNow();
  }, [me, refresh, syncNow]);
  const approve = useCallback(
    async (id: string) => {
      const approved = me ? await approveOverpay(localDb(), me, id) : false;
      await refresh();
      if (!approved) return false;
      await syncNow();
      return !(await localDb().outbox.get(id));
    },
    [me, refresh, syncNow],
  );

  useEffect(() => {
    void refresh().then(() => syncNow());
    const on = () => {
      setOnline(true);
      void syncNow();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // محاولة كل 20 ثانية لو فيه حاجة مستنية (النت ممكن يرجع من غير حدث online)
    const iv = window.setInterval(() => {
      if (navigator.onLine) void syncNow();
    }, 20_000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      clearInterval(iv);
    };
  }, [refresh, syncNow]);

  return <Ctx.Provider value={{ online, pending, failed, held, syncing, lastSync, queue, syncNow, retry, approve }}>{children}</Ctx.Provider>;
}

/** هل الخطأ ده معناه إن العملية لازم تتسجل على الجهاز وتتبعت بعدين؟ */
export const shouldQueue = (e: unknown) => (typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkError(e);
