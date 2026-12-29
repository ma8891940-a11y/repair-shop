import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { uploadDevicePhoto } from '../lib/photos';
import { BRANCH_HEADER, getBranchHeader } from '../lib/branchHeader';
import { approveOverpay, enqueue, failedItems, flush, isDuplicate, isNetworkError, localDb, pendingCount, retryFailed, type OpKind, type OutboxItem, type RunResult } from './outbox';

/**
 * المزامنة: العمليات الأساسية (استلام، تغيير حالة، دفعة، صور) بتتسجل على الجهاز الأول لو النت فاصل،
 * وبتتبعت لوحدها بالترتيب أول ما النت يرجع. تغيير الحالة بيتبعت بقاعدة "آخر تعديل بالوقت يكسب" (apply_status_lww).
 */
interface SyncState {
  online: boolean;
  pending: number;
  failed: number;
  syncing: boolean;
  lastSync: number | null;
  /** يسجّل عملية في الطابور ويحاول يبعتها على طول لو فيه نت */
  queue: (kind: OpKind, id: string, payload: Record<string, unknown>) => Promise<void>;
  syncNow: () => Promise<void>;
  retry: () => Promise<void>;
  /** يسجّل زيادة دفعة مرفوضة كرصيد للعميل. true = وصلت للسيرفر */
  approve: (id: string) => Promise<boolean>;
}
const Ctx = createContext<SyncState>({
  online: true,
  pending: 0,
  failed: 0,
  syncing: false,
  lastSync: null,
  queue: async () => {},
  syncNow: async () => {},
  retry: async () => {},
  approve: async () => false,
});
export const useSync = () => useContext(Ctx);

type Branchable = { setHeader: (name: string, value: string) => unknown };
/** هيدر الفرع على طلب واحد بس (مش على كل الطلبات اللي شغالة في نفس الوقت) */
function withBranch<Q extends Branchable>(q: Q, branch?: string | null): Q {
  return branch ? (q.setHeader(BRANCH_HEADER, branch) as Q) : q;
}

const res = (error: unknown): RunResult => (isNetworkError(error) ? { ok: false, network: true, error: String((error as Error)?.message ?? error) } : { ok: false, network: false, error: String((error as { message?: string })?.message ?? error) });
/** إضافة صف ممكن تكون وصلت في محاولة قبل كده: التكرار = تمت */
async function insertOnce(table: string, row: Record<string, unknown>, branch?: string | null) {
  const { error } = await withBranch(supabase.from(table).insert(row), branch);
  if (error && !isDuplicate(error)) throw error;
}

/** القاعدة أقدم من 0106: ما تعرفش عمود الإثبات. ده السبب الوحيد اللي الإثبات بيتشال عشانه */
const noProofColumn = (e: unknown) => {
  const { code, message } = e as { code?: string; message?: string };
  return code === 'PGRST204' && /'intake_attestation(_name)?'/.test(message ?? '');
};

/** تنفيذ عملية من الطابور على السيرفر */
export async function runItem(item: OutboxItem): Promise<RunResult> {
  const p = item.payload;
  // B: العملية بتتسجل في الفرع اللي اتعملت فيه (حتى لو المستخدم بدّل الفرع بعدها)
  const H = <Q extends Branchable>(q: Q): Q => withBranch(q, item.branch);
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
      if (p.customer) {
        const c = p.customer as { id: string; phone: string };
        const { error } = await H(supabase.from('customers').insert(c));
        if (error && isDuplicate(error)) {
          // الرقم متسجل قبل كده (اتضاف من جهاز تاني وانت بدون نت): الجهاز بيتربط بالعميل الموجود
          const { data: ex } = await supabase.from('customers').select('id').eq('phone', c.phone).is('deleted_at', null).maybeSingle();
          if (ex && ex.id !== c.id) device.customer_id = ex.id;
        } else if (error) throw error;
      }
      try {
        await insertOnce('devices', device, item.branch);
      } catch (e) {
        if (!noProofColumn(e)) throw e;
        delete device.intake_attestation;
        delete device.intake_attestation_name;
        await insertOnce('devices', device, item.branch);
      }
      await insertOnce('device_costs', p.cost as Record<string, unknown>, item.branch);
      if (p.check) await insertOnce('device_checks', p.check as Record<string, unknown>, item.branch);
      const dev = p.device as { id: string };
      if (p.route) {
        // المسار مرة واحدة بس (لو الجهاز ملوش خطوات)
        const { count } = await supabase.from('repair_steps').select('id', { count: 'exact', head: true }).eq('device_id', dev.id);
        if (!count) {
          const { error } = await H(supabase.rpc('set_route', { p_device: dev.id, p_route: p.route }));
          if (error) throw error;
        }
      }
      if (p.lock) {
        const { error } = await H(supabase.rpc('set_device_passcode', { p_device_id: dev.id, ...(p.lock as object) }));
        if (error) throw error;
      }
      return { ok: true };
    }
    if (item.kind === 'photo') {
      const blob = await localDb().blobs.get(item.id);
      if (!blob) return { ok: true };
      await uploadDevicePhoto(blob.shopId, blob.deviceId, new File([blob.blob], 'photo.jpg', { type: blob.blob.type || 'image/jpeg' }));
      await localDb().blobs.delete(item.id);
      return { ok: true };
    }
    if (item.kind === 'cost') {
      // آخر تعديل يكسب: لو فيه صف للجهاز بيتعدّل، وإلا بيتضاف بنفس الـ id
      const { data: row, error: se } = await supabase.from('device_costs').select('id').eq('device_id', p.device_id as string).is('deleted_at', null).maybeSingle();
      if (se) throw se;
      const vals = { estimated_cost: p.estimated_cost ?? null, final_cost: p.final_cost ?? null };
      const { error } = row ? await supabase.from('device_costs').update(vals).eq('id', row.id) : await supabase.from('device_costs').insert({ id: p.id, shop_id: p.shop_id, device_id: p.device_id, ...vals });
      if (error && !isDuplicate(error)) throw error;
      return { ok: true };
    }
    if (item.kind === 'note') {
      await insertOnce('device_notes', p, item.branch);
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
        const { count } = await supabase.from('shop_lists').select('id', { count: 'exact', head: true }).eq('list', listName);
        if (!count) {
          const { error } = await supabase.from('shop_lists').insert(seed);
          if (error && !isDuplicate(error)) throw error;
        }
      }
      if (p.op === 'add') {
        await insertOnce('shop_lists', p.row as Record<string, unknown>, item.branch);
      } else {
        let q = supabase.from('shop_lists').update({ deleted_at: new Date(item.createdAt).toISOString() }).eq('list', listName).eq('value', p.value as string).is('deleted_at', null);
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

export function SyncProvider({ children, run = runItem }: { children: ReactNode; run?: (i: OutboxItem) => Promise<RunResult> }) {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    const db = localDb();
    setPending(await pendingCount(db));
    setFailed((await failedItems(db)).length);
  }, []);

  const syncNow = useCallback(async () => {
    if (busy.current || !navigator.onLine) return;
    busy.current = true;
    setSyncing(true);
    try {
      const r = await flush(localDb(), run);
      if (!r.stopped) setLastSync(Date.now());
      // محاولة وقعت بعد ما المتصفح قال «متصل»: مفيش حدث تاني هييجي، فالمحاولة الناجحة هي اللي بترجّع المؤشر
      setOnline(!r.stopped && navigator.onLine);
    } finally {
      busy.current = false;
      setSyncing(false);
      await refresh();
    }
  }, [run, refresh]);

  const queue = useCallback(
    async (kind: OpKind, id: string, payload: Record<string, unknown>) => {
      await enqueue(localDb(), kind, id, payload, Date.now(), getBranchHeader());
      await refresh();
      void syncNow();
    },
    [refresh, syncNow],
  );
  const retry = useCallback(async () => {
    await retryFailed(localDb());
    await refresh();
    await syncNow();
  }, [refresh, syncNow]);
  const approve = useCallback(
    async (id: string) => {
      const approved = await approveOverpay(localDb(), id);
      await refresh();
      if (!approved) return false;
      await syncNow();
      return !(await localDb().outbox.get(id));
    },
    [refresh, syncNow],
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

  return <Ctx.Provider value={{ online, pending, failed, syncing, lastSync, queue, syncNow, retry, approve }}>{children}</Ctx.Provider>;
}

/** هل الخطأ ده معناه إن العملية لازم تتسجل على الجهاز وتتبعت بعدين؟ */
export const shouldQueue = (e: unknown) => (typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkError(e);
