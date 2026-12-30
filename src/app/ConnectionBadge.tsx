import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudOff, Download, Hourglass, RefreshCw, TriangleAlert, Wifi } from 'lucide-react';
import { useOwner, useSync } from '../offline/sync';
import { legacyCount, legacyFile } from '../offline/legacy';
import { failedItems, localDb, type OutboxItem } from '../offline/outbox';
import { errorMessage, overpayCap } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { useFormat } from '../i18n/format';
import { useMe } from './auth';
import { usePerms } from './perms';
import { must, useLoad } from './useLoad';
import { downloadFile } from './exporting';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Alert } from '../ui/Feedback';
import { useToast } from '../ui/Toast';
import { cn } from '../ui/cn';

/** مؤشر الاتصال في الشريط العلوي: متصل، أو بدون نت، أو بانتظار المزامنة (وعدد العمليات)، أو فيه عمليات اترفضت، أو شغل لحد تاني مستني صاحبه */
export function ConnectionBadge({ live }: { live: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { online, pending, failed, held, syncing, syncNow, retry } = useSync();
  const me = useOwner();
  const old = useLegacy();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OutboxItem[]>([]);
  // القايمة بتتحدّث مع كل مزامنة والنافذة مفتوحة (دفعة اتسجلت أو اترفضت تاني)
  useEffect(() => {
    if (open && me) void failedItems(localDb(), me).then(setItems);
  }, [open, me, failed, pending, syncing]);
  const waiting = held.staff.reduce((s, x) => s + x.n, 0) + (old.saved ? 0 : old.n);
  const state = !online ? 'offline' : failed > 0 ? 'failed' : pending > 0 ? 'pending' : waiting > 0 ? 'held' : 'online';
  const count = state === 'failed' ? failed : state === 'held' ? waiting : pending;
  const Icon = state === 'offline' ? CloudOff : state === 'failed' ? TriangleAlert : state === 'pending' ? RefreshCw : state === 'held' ? Hourglass : Wifi;
  const label =
    state === 'offline' ? t('sync.offline', { n: pending }) : state === 'failed' ? t('sync.failed', { n: failed }) : state === 'pending' ? t('sync.pending', { n: pending }) : state === 'held' ? t('sync.held', { n: waiting }) : live ? t('common.live') : t('sync.online');
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex h-7 items-center gap-1 rounded-full border text-2xs sm:gap-1.5 sm:px-2.5',
          state === 'online' ? 'px-2.5' : 'px-1.5',
          state === 'offline' || state === 'held' ? 'border-[color-mix(in_srgb,var(--warn)_50%,transparent)] text-warn' : state === 'failed' ? 'border-[color-mix(in_srgb,var(--danger)_50%,transparent)] text-danger' : state === 'pending' ? 'border-accent text-accent' : live ? 'border-[color-mix(in_srgb,var(--ok)_35%,transparent)] text-ok' : 'border-glass-border text-fg-3',
        )}
        data-testid="connection"
        data-state={state}
        aria-live="polite"
        title={state === 'online' && !live ? t('common.offlineRealtime') : undefined}
      >
        {state === 'online' ? (
          <span className="relative flex size-1.5" aria-hidden>
            {live && <span className="absolute inline-flex size-full animate-[ping-soft_1.8s_ease-out_infinite] rounded-full bg-ok" />}
            <span className={cn('relative inline-flex size-1.5 rounded-full', live ? 'bg-ok' : 'bg-fg-3')} />
          </span>
        ) : (
          <Icon className={cn('size-3.5', syncing && 'animate-spin')} aria-hidden />
        )}
        {/* الموبايل: الأيقونة والعدد بس، والكلام لقارئ الشاشة، عشان الشريط اللي فوق ما يعرضش */}
        <span className={state === 'online' ? 'hidden sm:inline' : 'sr-only sm:not-sr-only'}>{label}</span>
        {state !== 'online' && count > 0 && (
          <span className="num sm:hidden" aria-hidden>
            {count}
          </span>
        )}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        guard={false}
        title={t('sync.title')}
        description={t(`sync.desc.${state}`)}
        footer={
          <>
            {failed > 0 && (
              <Button onClick={() => void retry().then(() => setOpen(false))} icon={<RefreshCw className="size-4" />}>
                {t('sync.retry')}
              </Button>
            )}
            <Button variant="primary" disabled={!online || syncing} onClick={() => void syncNow()} icon={<RefreshCw className="size-4" />}>
              {t('sync.now')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-fg-2">{t('sync.pendingLine', { n: pending })}</p>
          {held.staff.map((x) => (
            <p key={x.userId} className="text-fg-2" data-testid="sync-held">
              {t('sync.heldStaff', { n: x.n, name: x.name })} {x.failed > 0 && t('sync.heldFailed', { n: x.failed })}
            </p>
          ))}
          {held.others > 0 && (
            <p className="text-fg-2" data-testid="sync-others">
              {t('sync.heldOthers', { n: held.others })}
            </p>
          )}
          {old.n > 0 && <LegacyWork n={old.n} onSaved={old.markSaved} />}
          {items.length > 0 && (
            <ul className="divide-y divide-glass-border rounded-md border border-glass-border">
              {items.map((i) => (
                <li key={i.id} className="px-3 py-2">
                  <div className="text-fg">
                    {t(`sync.kinds.${i.kind}`)} · <span className="text-2xs text-fg-3">{f.dateTime(new Date(i.createdAt))}</span>
                  </div>
                  {i.kind === 'payment' && f.date(new Date(i.createdAt)) !== f.date(new Date()) && (
                    <div className="text-2xs text-fg-2" data-testid="sync-date">
                      {t('sync.bookedOn', { date: f.date(new Date(i.createdAt)) })}
                    </div>
                  )}
                  {i.kind === 'payment' && overpayCap(i.lastError) != null ? <OverpaidPayment item={i} cap={overpayCap(i.lastError)!} /> : <div className="text-2xs text-danger">{errorMessage(i.lastError ?? '')}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>
    </>
  );
}

const SAVED_KEY = 'old-queue-saved';
const savedCount = () => {
  try {
    return Number(localStorage.getItem(SAVED_KEY) ?? 0);
  } catch {
    return 0;
  }
};
/** شغل النسخة القديمة على الجهاز: لصاحب المحل بس. بعد ما ينزّله المؤشر بيهدى، والشغل نفسه بيفضل */
function useLegacy() {
  const owner = useMe().profile.role === 'owner';
  const [n, setN] = useState(0);
  const [saved, setSaved] = useState(savedCount);
  useEffect(() => {
    if (owner) void legacyCount().then(setN, () => undefined);
  }, [owner]);
  return {
    n: owner ? n : 0,
    saved: saved >= n,
    markSaved: (k: number) => {
      setSaved(k);
      try {
        localStorage.setItem(SAVED_KEY, String(k));
      } catch {
        /* التخزين مقفول */
      }
    },
  };
}

function LegacyWork({ n, onSaved }: { n: number; onSaved: (n: number) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div data-testid="sync-legacy">
      <Alert tone="warn" title={t('sync.legacy.title', { n })}>
        <p>{t('sync.legacy.body')}</p>
        <p>{t('sync.legacy.private')}</p>
        {error && <p className="text-danger">{error}</p>}
        <Button
          className="mt-2"
          size="sm"
          loading={busy}
          icon={<Download className="size-4" />}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const f = await legacyFile(t);
              if (f) {
                downloadFile(f.data, 'gawalak-old-work.zip', 'application/zip');
                onSaved(f.n);
              }
            } catch (e) {
              setError(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('sync.legacy.download')}
        </Button>
      </Alert>
    </div>
  );
}

/** دفعة اتحصّلت من غير نت والقاعدة رفضتها عشان أكبر من المستحق. مفيش إلغاء (قرار صاحب المشروع): الفلوس في الدرج، فبتفضل هنا لحد ما تتسجل */
function OverpaidPayment({ item, cap }: { item: OutboxItem; cap: number }) {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const { profile, shop } = useMe();
  const { can } = usePerms();
  const { approve, online, syncing } = useSync();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  // نفس شروط record_payment. والجهاز ممكن يكون مشترك: الفني ما يشوفش مبالغ ولا أسماء عملاء
  const allowed = (profile.role === 'owner' || profile.role === 'reception') && can('cashbox', 'add');
  const { p_amount, p_customer } = item.payload as { p_amount: number; p_customer: string };
  const customer = useLoad(async () => (allowed ? (must<{ name: string } | null>(await supabase.from('customers').select('name').eq('id', p_customer).maybeSingle())?.name ?? '—') : null), [allowed, p_customer, online]);
  if (!allowed) return <div className="text-2xs text-danger">{t('sync.over.staff')}</div>;
  const money = (n: number) => `${f.money(n)} ${f.currency(shop.currency)}`;
  return (
    <div data-testid="sync-over" className="mt-1.5">
      <Alert tone="warn" title={t('sync.over.title')}>
        <p>
          {t('fin.customer')}: <bdi className="font-medium text-fg">{customer.data ?? customer.error ?? t('common.loading')}</bdi>
        </p>
        <p>{t('sync.over.detail', { amount: money(p_amount), owed: money(cap), extra: money(p_amount - cap) })}</p>
        <p>{t('sync.over.hint')}</p>
        <Checkbox className="mt-2" checked={ok} onChange={setOk} label={t('fin.overConfirm')} />
        <Button
          className="mt-2"
          size="sm"
          variant="primary"
          disabled={!ok || syncing || !customer.data}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              if (await approve(item.id)) toast({ tone: 'ok', title: t('fin.done'), description: money(p_amount) });
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('sync.over.record')}
        </Button>
      </Alert>
    </div>
  );
}
