import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { setBranchHeader } from '../lib/branchHeader';
import { cacheGet, cacheSet, localDb } from '../offline/outbox';
import { useAuth } from './auth';
import { errorMessage } from '../lib/errors';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/Feedback';
import { useTranslation } from 'react-i18next';
import DB_DEFAULTS from '../data/dbDefaults.json';

export interface Branch {
  id: string;
  name: string;
  prefix: string;
  is_main: boolean;
  phone: string | null;
  address: string | null;
  /** P: صيانة بس، أو مبيعات بس، أو الاتنين */
  kind?: 'repair' | 'sales' | 'both';
}

interface BranchState {
  /** كل فروع المحل (المفتوحة) */
  all: Branch[];
  /** الفروع اللي المستخدم يشتغل فيها */
  mine: Branch[];
  /** المحل فيه أكتر من فرع (لو لأ، مفيش أي حاجة عن الفروع بتظهر) */
  multi: boolean;
  /** الفرع اللي العمليات بتتسجل عليه (بيتبعت مع كل طلب) */
  working: Branch | null;
  /** العرض: فرع واحد أو "كل الفروع" (صاحب المحل بس) */
  view: string | 'all';
  setView: (v: string | 'all') => void;
  /** فلتر الفرع للقوايم والتقارير (null = كل الفروع) */
  filter: string | null;
  name: (id: string | null | undefined) => string;
  reload: () => Promise<void>;
  ready: boolean;
}

const Ctx = createContext<BranchState | null>(null);
const viewKey = (uid: string) => `branch-view:${uid}`;
const workKey = (uid: string) => `branch-work:${uid}`;
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* التخزين مقفول */
  }
};

/** نت بطيء: بعد المدة دي النسخة المحفوظة بتظهر، والجديد بيتبدّل مكانها لما يوصل */
const SLOW_MS = 3000;
const CACHE_MS = 2000;
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];

/**
 * الفروع: بتتحمّل مرة بعد الدخول، وبتتحفظ على الجهاز (من غير نت كل فرع بيشتغل لوحده).
 * شاشات الشغل ما بتتفتحش غير لما الفروع تتعرف (من السيرفر أو من النسخة المحفوظة): «مش معروف» كانت بتتفهم «محل بفرع واحد»،
 * فالفلوس بتتسجل على خزنة الفرع الرئيسي. لو التحميل فشل ومفيش نسخة: رسالة وإعادة لوحدها.
 */
export function BranchProvider({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const uid = profile?.id ?? '';
  const owner = profile?.role === 'owner';
  const { t } = useTranslation();
  const [rawAll, setAll] = useState<Branch[]>([]);
  // U6: اسم الفرع الرئيسي الافتراضي (اللي قاعدة البيانات حطته بالعربي) بيتترجم في الإنجليزي، لحد ما صاحب المحل يغيّره
  const all = useMemo(() => rawAll.map((b) => (b.is_main && b.name === DB_DEFAULTS.mainBranch ? { ...b, name: t('branch.mainName') } : b)), [rawAll, t]);
  const [mineIds, setMineIds] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [view, setViewState] = useState<string>(() => (uid ? (read(viewKey(uid)) ?? '') : ''));
  const [workId, setWorkId] = useState<string>(() => (uid ? (read(workKey(uid)) ?? '') : ''));

  const [failed, setFailed] = useState<string | null>(null);
  const known = useRef(false);
  // رقم كل تحميل: رد أقدم ووصل متأخر ما بيتكتبش فوق الأجدد منه
  const seq = useRef(0);
  const applied = useRef(0);
  const fetchNow = useCallback(async (): Promise<boolean> => {
    if (!uid) return false;
    const apply = (list: Branch[], ids: string[]) => {
      known.current = true;
      setAll(list);
      setMineIds(ids);
      setFailed(null);
      setReady(true);
    };
    const n = ++seq.current;
    let done = false;
    const saved = async () => {
      const c = await Promise.race([
        cacheGet<{ list: Branch[]; ids: string[] }>(localDb(), `branches:${uid}`).catch(() => null),
        // تخزين الجهاز معلّق: ما يوقفش التحميل من السيرفر ولا رسالة الخطأ
        new Promise<null>((r) => setTimeout(() => r(null), CACHE_MS)),
      ]);
      if (c && !done && !known.current) apply(c.value.list, c.value.ids);
    };
    // من غير نت: النسخة المحفوظة على طول. والنت البطيء ما بيقفلش البرنامج
    if (!navigator.onLine) await saved();
    const slow = setTimeout(() => void saved(), SLOW_MS);
    try {
      const [b, m] = await Promise.all([
        supabase.from('branches').select('id, name, prefix, is_main, phone, address, kind').is('deleted_at', null).order('is_main', { ascending: false }).order('created_at'),
        supabase.rpc('my_branch_ids'),
      ]);
      if (b.error) throw b.error;
      if (m.error) throw m.error;
      done = true;
      if (n < applied.current) return true;
      applied.current = n;
      const list = (b.data ?? []) as Branch[];
      const ids = ((m.data ?? []) as string[]).filter((x) => list.some((y) => y.id === x));
      apply(list, ids);
      void cacheSet(localDb(), `branches:${uid}`, { list, ids }).catch(() => undefined);
      return true;
    } catch (e) {
      await saved();
      if (!known.current) setFailed(errorMessage(e));
      return false;
    } finally {
      clearTimeout(slow);
    }
  }, [uid]);
  const reload = useCallback(async () => void (await fetchNow()), [fetchNow]);

  // أول تحميل: بيتعاد لوحده لحد ما ينجح، حتى لو النسخة المحفوظة شغالة (ممكن تكون أقدم من فرع اتضاف)
  useEffect(() => {
    let on = true;
    let tm = 0;
    let n = 0;
    let busy = false;
    const go = async () => {
      if (busy) return;
      busy = true;
      clearTimeout(tm);
      const ok = await fetchNow();
      busy = false;
      if (!on || ok) return window.removeEventListener('online', go);
      tm = window.setTimeout(go, RETRY_MS[Math.min(n++, RETRY_MS.length - 1)]);
    };
    window.addEventListener('online', go);
    void go();
    return () => {
      on = false;
      clearTimeout(tm);
      window.removeEventListener('online', go);
    };
  }, [fetchNow]);

  const mine = useMemo(() => all.filter((b) => mineIds.includes(b.id)), [all, mineIds]);
  const multi = all.length > 1 && (owner || mine.length > 1);
  // الفرع الشغال: اللي اتختار آخر مرة (لو لسه من فروعه)، وإلا الرئيسي أو أول فرع ليه
  const working = mine.find((b) => b.id === workId) ?? mine.find((b) => b.is_main) ?? mine[0] ?? null;
  const viewOk = view === 'all' ? owner && multi : mine.some((b) => b.id === view);
  const effView: string = !multi ? (working?.id ?? 'all') : viewOk ? view : (working?.id ?? 'all');

  // layout: قبل ما الشاشات تعيد التحميل بعد تغيير الفرع. والشاشات بتتفتح بعد ما الهيدر يتحط (open)، مش معاه
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!ready) return;
    // محل بفرع واحد: مفيش هيدر (قاعدة البيانات بتشتغل على الرئيسي)
    setBranchHeader(multi ? (working?.id ?? null) : null);
    setOpen(true);
  }, [multi, working?.id, ready]);
  // خروج أو مستخدم تاني: فرع اللي قبله ما يفضلش
  useEffect(() => () => setBranchHeader(null), []);

  const setView = useCallback(
    (v: string | 'all') => {
      if (!uid) return;
      setViewState(v);
      write(viewKey(uid), v);
      if (v !== 'all') {
        setWorkId(v);
        write(workKey(uid), v);
      }
    },
    [uid],
  );
  const name = useCallback((id: string | null | undefined) => all.find((b) => b.id === id)?.name ?? '', [all]);

  const value: BranchState = {
    all,
    mine,
    multi,
    working,
    view: effView,
    setView,
    filter: multi && effView !== 'all' ? effView : null,
    name,
    reload,
    ready,
  };
  if (!open)
    return (
      <div className="grid min-h-dvh place-items-center px-4" data-testid="branches-wait">
        {failed ? (
          <div className="glass-strong flex max-w-md flex-col items-center rounded-xl p-6" role="alert">
            <ErrorState message={`${t('branch.loadFailed')} ${failed}`} onRetry={() => void reload()} />
            <Button variant="ghost" onClick={() => void signOut()}>
              {t('suspended.signOut')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-fg-3" role="status">{t('common.loading')}</p>
        )}
      </div>
    );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const EMPTY: BranchState = { all: [], mine: [], multi: false, working: null, view: 'all', setView: () => undefined, filter: null, name: () => '', reload: async () => undefined, ready: true };

export function useBranch(): BranchState {
  return useContext(Ctx) ?? EMPTY;
}
