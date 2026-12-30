import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Check, Phone, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { DeviceStatus } from '../lib/status';
import { useFormat } from '../i18n/format';
import { LangToggle, ThemeToggle } from '../ui/ThemeToggle';
import { Button } from '../ui/Button';
import { Alert, EmptyState, ErrorState, Skeleton } from '../ui/Feedback';
import { StatusBadge } from '../ui/StatusBadge';
import { cn } from '../ui/cn';
import { FitText } from '../ui/viz';
import { RatingBox } from './RatingBox';
import { trackingPhotoUrls } from '../lib/photos';

interface Tracking {
  order_no: string;
  status: DeviceStatus;
  brand: string;
  model: string;
  received_at: string;
  updated_at: string;
  estimated_cost: number | null;
  final_cost: number | null;
  technician: string | null;
  shop_name: string;
  shop_phone: string | null;
  shop_logo: string | null;
  currency: string;
  warranty_until: string | null;
  can_decide: boolean;
  decision: 'approved' | 'rejected' | null;
  /** المدفوع على الجهاز ده بس */
  paid: number | string | null;
  /** المتبقي على الجهاز ده (بعد التكلفة النهائية بس) */
  due: number | string | null;
  /** من الأقدم للأحدث. ناقصة لو القاعدة لسه ما اترقّتش لـ 0105 */
  history?: { status: DeviceStatus; at: string }[] | null;
}

/** المرحلة (من 4) اللي الجهاز فيها، لشريط التقدم */
function stage(s: DeviceStatus): number {
  if (s === 'delivered') return 3;
  if (s === 'ready' || s === 'repaired' || s === 'unrepairable') return 2;
  if (s === 'received') return 0;
  return 1;
}

/** صفحة تتبع العميل: من غير تسجيل دخول، وبالرمز العشوائي اللي في الرابط بس. فلوس الجهاز ده بس، ومن غير أي بيانات شخصية. */
export function TrackingScreen() {
  const { token } = useParams();
  // key: فتح رابط تاني في نفس التبويب بيبدأ من الأول (بيانات الجهاز اللي قبله ما تفضلش ظاهرة)
  return <Tracker key={token ?? ''} token={token} />;
}

function Tracker({ token }: { token?: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [data, setData] = useState<Tracking | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const fail = (msg: string) => setErr((x) => ({ msg, n: (x?.n ?? 0) + 1 }));

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setErr(null);
    const { data: rows, error } = await supabase.rpc('get_tracking', { p_token: token });
    setBusy(false);
    if (error) return fail(/E_RATE_LIMIT/.test(error.message) ? t('track.rateLimit') : t('errors.network'));
    const row = Array.isArray(rows) ? (rows[0] as Tracking | undefined) : undefined;
    setData(row ?? null);
    setMissing(!row);
  }, [token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(decision: 'approved' | 'rejected') {
    if (!token) return;
    setBusy(true);
    const { data: saved, error } = await supabase.rpc('decide_quote', { p_decision: decision, p_token: token });
    setBusy(false);
    if (error) return fail(/E_RATE_LIMIT/.test(error.message) ? t('track.rateLimit') : t('errors.generic'));
    if (!saved) return void load(); // الرمز ما بقاش بيفتح جهاز: القرار ما اتسجلش، فمفيش "شكرًا"
    setDone(decision === 'approved' ? t('track.approved') : t('track.rejected'));
    void load();
  }

  const cost = data ? (data.final_cost ?? data.estimated_cost) : null;
  // لوجو المحل (صورة جاهزة من الهوية)، مش لوجو التطبيق
  const logo = data?.shop_logo?.startsWith('data:image/') ? data.shop_logo : null;
  const st = data ? stage(data.status) : 0;
  const money = (v: number | string) => `${f.money(Number(v))} ${f.currency(data?.currency ?? '')}`;
  const history = [...(data?.history ?? [])].reverse();

  return (
    <div className="relative min-h-dvh overflow-hidden">
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-10">
        <header className="flex items-center justify-between py-4">
          <div className="flex items-center gap-2.5">
            {logo && <img src={logo} alt={data?.shop_name ?? ''} className="h-10 max-w-[140px] rounded-md bg-white object-contain p-1" data-testid="shop-logo-color" />}
            <div className={logo ? 'text-sm font-semibold text-fg' : 'text-lg font-bold text-fg'}>{data?.shop_name ?? t('track.title')}</div>
          </div>
          <div className="flex items-center gap-1">
            <LangToggle />
            <ThemeToggle />
          </div>
        </header>

        <AnimatePresence mode="wait">
          {!data ? (
            <motion.div key="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="glass edge-glow shadow-3 relative mt-6 rounded-2xl p-4">
              {!token ? (
                <div data-testid="track-no-token">
                  <EmptyState line="scan" title={<h1>{t('track.noTokenTitle')}</h1>}>
                    {t('track.noTokenText')}
                  </EmptyState>
                </div>
              ) : missing ? (
                <div data-testid="track-not-found" role="status">
                  <EmptyState line="scan" title={<h1>{t('track.notFound')}</h1>} />
                </div>
              ) : err ? (
                <ErrorState message={err.msg} onRetry={() => void load()} />
              ) : (
                <div className="flex flex-col gap-3 p-2" aria-busy="true">
                  <Skeleton className="h-8 w-40 rounded-md" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div key="result" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 flex flex-col gap-4">
              <div className="glass edge-glow shadow-3 relative rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="@container min-w-0 flex-1 basis-60">
                    <div className="readout-label">{t('intake.orderNo')}</div>
                    <h1 className="num text-glow text-2xl text-fg rtl:text-end" dir="ltr">
                      <FitText>{data.order_no}</FitText>
                    </h1>
                    <div className="mt-0.5 text-sm text-fg-2">
                      {data.brand} {data.model}
                    </div>
                  </div>
                  <StatusBadge status={data.status} />
                </div>
                {/* شريط التقدم بأربع مراحل */}
                <ol className="mt-5 grid grid-cols-4 gap-1.5" aria-label={t('track.status')}>
                  {(['received', 'work', 'ready', 'delivered'] as const).map((k, i) => (
                    <li key={k} className="flex flex-col gap-1.5">
                      <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
                        <motion.div
                          className="h-full rounded-full bg-accent shadow-[0_0_8px_var(--accent-glow)]"
                          style={{ transformOrigin: 'var(--start-origin)' }}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: i <= st ? 1 : 0 }}
                          transition={{ delay: 0.15 * i, duration: 0.35 }}
                        />
                      </div>
                      <span className={cn('text-center text-2xs', i <= st ? 'text-fg' : 'text-fg-3')}>{t(`track.steps.${k}`)}</span>
                    </li>
                  ))}
                </ol>
                {history.length > 0 && (
                  <section className="mt-5">
                    <h2 className="text-sm font-semibold text-fg">{t('track.history')}</h2>
                    <p className="mt-0.5 text-2xs text-fg-3">{t('track.historyHint')}</p>
                    <ol className="mt-2 divide-y divide-glass-border rounded-md border border-glass-border bg-sunken/40 px-3" data-testid="track-history">
                      {history.map((h, i) => (
                        <li key={`${h.at}-${i}`} data-status={h.status} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                          <span className="text-sm text-fg">{t(`status.${h.status}`)}</span>
                          <time dateTime={h.at} className="text-xs text-fg-3">
                            {f.dateTime(h.at)}
                          </time>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
                  <Item label={t('track.updated')} value={f.dateTime(data.updated_at)} />
                  <Item label={t('track.received')} value={f.date(data.received_at)} />
                  {data.final_cost != null && <Item label={t('track.total')} value={money(data.final_cost)} mono testId="track-total" />}
                  {data.final_cost == null && data.estimated_cost != null && <Item label={t('track.estimated')} value={money(data.estimated_cost)} mono testId="track-estimated" />}
                  {cost != null && data.paid != null && <Item label={t('track.paid')} value={money(data.paid)} mono testId="track-paid" />}
                  {data.due != null && (Number(data.due) > 0 ? <Item label={t('track.due')} value={money(data.due)} mono testId="track-due" /> : <Item label={t('track.due')} value={t('track.paidFull')} testId="track-due" />)}
                  {data.technician && <Item label={t('track.tech')} value={data.technician} />}
                  {data.warranty_until && (
                    <Item
                      label={t('track.warranty')}
                      value={`${f.date(data.warranty_until)} · ${new Date(data.warranty_until).getTime() >= Date.now() ? t('track.warrantyActive') : t('track.warrantyEnded')}`}
                    />
                  )}
                </dl>
              </div>

              {token && <TrackPhotos token={token} />}

              {done && <Alert tone="ok">{done}</Alert>}
              {err && (
                <div key={err.n}>
                  <Alert tone="danger">{err.msg}</Alert>
                </div>
              )}

              {data.can_decide ? (
                <div className="glass relative rounded-2xl border-[color-mix(in_srgb,var(--warn)_40%,var(--glass-border))] p-5">
                  <div className="text-md font-semibold text-fg">{t('track.approveTitle')}</div>
                  <p className="mt-1 text-sm text-fg-2">{t('track.approveText', { cost: cost != null ? money(cost) : t('common.none') })}</p>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <Button variant="primary" size="lg" loading={busy} icon={<Check className="size-4" />} className="justify-center" onClick={() => void decide('approved')}>
                      {t('track.approve')}
                    </Button>
                    <Button variant="outline" size="lg" disabled={busy} icon={<X className="size-4" />} className="justify-center" onClick={() => void decide('rejected')}>
                      {t('track.reject')}
                    </Button>
                  </div>
                </div>
              ) : (
                data.decision && !done && <Alert tone="info">{t('track.decided', { d: t(`track.decisions.${data.decision}`) })}</Alert>
              )}

              {token && data.status === 'delivered' && <RatingBox token={token} />}

              <div className="flex flex-wrap gap-2">
                {data.shop_phone && (
                  <a href={`tel:${data.shop_phone}`} className="glass inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm text-fg hover:border-glass-border-strong">
                    <Phone className="size-4 text-accent" /> {t('track.call')}
                  </a>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-2xs text-fg-3">
          <ShieldCheck className="size-3.5" aria-hidden /> {t('track.privacy')}
        </p>
      </div>
    </div>
  );
}

function Item({ label, value, mono, testId }: { label: string; value: string; mono?: boolean; testId?: string }) {
  return (
    <div data-testid={testId} className="min-w-0 rounded-md border border-glass-border bg-sunken/40 px-3 py-2">
      <dt className="readout-label">{label}</dt>
      <dd className={cn('mt-0.5 break-words text-fg', mono && 'num @container')}>{mono ? <FitText>{value}</FitText> : value}</dd>
    </div>
  );
}

/** C1: صور الاستلام لصاحب رابط التتبع بس (بتثبت حالة الجهاز وقت ما اتسلّم للمحل) */
function TrackPhotos({ token }: { token: string }) {
  const { t } = useTranslation();
  const [urls, setUrls] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    trackingPhotoUrls(token)
      .then((u) => live && setUrls(u))
      .catch(() => live && setUrls([]));
    return () => {
      live = false;
    };
  }, [token]);
  if (urls === null) return <Skeleton className="h-24 w-full rounded-2xl" />;
  if (!urls.length) return null;
  return (
    <section className="glass edge-glow shadow-3 relative rounded-2xl p-5" data-testid="track-photos">
      <h2 className="text-sm font-semibold text-fg">{t('track.photos')}</h2>
      <p className="mt-0.5 text-2xs text-fg-3">{t('track.photosHint')}</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {urls.map((u, i) => (
          <a key={u} href={u} target="_blank" rel="noreferrer" className="aspect-square overflow-hidden rounded-lg bg-sunken focus-visible:outline-2 focus-visible:outline-accent">
            <img src={u} alt={t('intake.photoN', { n: i + 1 })} className="size-full object-cover" loading="lazy" />
          </a>
        ))}
      </div>
    </section>
  );
}
