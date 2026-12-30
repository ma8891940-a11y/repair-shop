import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Eye, ImagePlus, KeyRound, Printer, QrCode, Receipt, ShieldCheck, Trash2, X } from 'lucide-react';
import { DeleteDialog } from '../app/DeleteDialog';
import { useShopList } from '../app/lists';
import { ChipToggle } from '../ui/Checkbox';
import { readExtras } from '../lib/extras';
import { readPrint } from '../lib/printPlan';
import { PrintSendPanel } from '../app/print/PrintSendPanel';
import { DeviceBranchPanel } from '../app/DeviceBranchPanel';
import { useCanCorrect } from '../app/correct';
import { useMe } from '../app/auth';
import { useLoad, must } from '../app/useLoad';
import { useLiveRefresh } from '../app/AppShell';
import { WhatsAppButton, WhatsAppDialog, type MessageTarget } from '../app/messaging';
import { labelsOf, type CheckItems } from '../lib/checks';
import { inWarranty } from '../lib/customers';
import { CheckCompare, QuickCheck } from '../ui/QuickCheck';
import { supabase } from '../lib/supabase';
import { nextStatusesFor, type DeviceStatus } from '../lib/status';
import { errorMessage } from '../lib/errors';
import { PhoneUploadQR } from '../app/PhoneUploadQR';
import { ProofPicker, useProofBlocked, type ProofHandle } from '../ui/ProofPicker';
import { deliverDevice, EMPTY_PROOF, proofReady, useProofCaps, type ProofValue } from '../app/proof';
import { hasProof } from '../app/print/ProofMark';
import { withMasterResult } from '../app/masterAsk';
import { useDeviceTemplate } from '../app/checkTemplates';
import { formatPounds, parsePounds } from '../lib/money';
import { MAX_PHOTOS, signedPhotoUrls, uploadDevicePhoto } from '../lib/photos';
import { PICKUP_OK, type Customer, type Device, type DeviceCost } from '../lib/types';
import { useFormat } from '../i18n/format';
import { Panel, PanelHeader } from '../ui/Panel';
import { StatusBadge } from '../ui/StatusBadge';
import { Alert, EmptyState, Skeleton } from '../ui/Feedback';
import { Button } from '../ui/Button';
import { Field, Input, Textarea } from '../ui/Field';
import { DateInput } from '../ui/DateInput';
import { Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';
import { DeviceMoneyPanel, PartsPanel } from '../app/finance/DeviceMoneyPanel';
import { StepsPanel } from '../app/tech/StepsPanel';
import { shouldQueue, useSync } from '../offline/sync';
import { StaleNote } from '../ui/StaleNote';
import { cn } from '../ui/cn';
import { FaultGuidePanel } from '../app/FaultGuidePanel';
import { clearDraft, loadDraft, saveDraft } from '../lib/draft';
import { useLeaveGuard } from '../app/leaveGuard';

interface LogRow {
  id: string;
  new_status: DeviceStatus;
  created_at: string;
  profiles: { full_name: string } | null;
}
interface NoteRow {
  id: string;
  body: string;
  created_at: string;
  profiles: { full_name: string } | null;
}
interface PhotoRow {
  id: string;
  storage_path: string;
}
interface CheckRow {
  id: string;
  stage: 'intake' | 'delivery';
  items: CheckItems;
  labels?: Record<string, string>;
}
interface LockRow {
  kind: 'pin' | 'pattern';
  secret_id: string | null;
  erased_at: string | null;
}

/**
 * تفاصيل الجهاز. لو اتفتحت من كارت (overlay) بتظهر فوق الشاشة اللي قبلها،
 * والكارت نفسه بيكبر ويتحول لرأس الصفحة (layoutId مشترك).
 */
export function DeviceDetailScreen({ overlay = false }: { overlay?: boolean }) {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  const { profile, shop } = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const front = (profile.role === 'owner' || profile.role === 'reception');
  const canSeeLock = profile.role === 'owner' || profile.role === 'technician';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const [confirmDeliver, setConfirmDeliver] = useState(false);
  // C2: إثبات العميل وقت التسليم (مطلوب)، وبيتطبع على الفاتورة وورقة الفحص
  const proofCaps = useProofCaps();
  const [proof, setProof] = useState<ProofValue>(EMPTY_PROOF);
  const picker = useRef<ProofHandle>(null);
  const proofBlocked = useProofBlocked(proof);
  const delivering = useRef(false);
  // التسليم اترفض: السبب (err) بيبان جوه النافذة كمان، مش في "تغيير الحالة" بس
  const [deliverFailed, setDeliverFailed] = useState(false);
  const [wa, setWa] = useState(false);
  const canCorrect = useCanCorrect()('devices');
  const [del, setDel] = useState(false);
  const [moneyVer, setMoneyVer] = useState(0);
  const [localStatus, setLocalStatus] = useState<DeviceStatus | null>(null);
  const sync = useSync();

  // آخر قيم سليمة: لو استعلام العميل أو التكلفة فشل لحظة وقت تحديث (ضغط أو نت مهزوز)، الصفحة بتفضل بالقيمة اللي كانت
  // بدل ما تبقى "مفيش عميل" لحظة (كان ده بيقفل نافذة الدفعة ويفتحها تاني بالمبلغ المستحق بدل اللي اتكتب)
  const lastGood = useRef<{ customer: Customer | null; cost: DeviceCost | null } | null>(null);
  const { data, error, loading, reload, stale } = useLoad(async () => {
    const d = must(await supabase.from('devices').select('*').eq('id', id).is('deleted_at', null).maybeSingle()) as Device | null;
    if (!d) return null;
    const [c, k, l, n, p, lk, ck] = await Promise.all([
      front ? supabase.from('customers').select('id, name, phone, area').eq('id', d.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      front ? supabase.from('device_costs').select('id, device_id, estimated_cost, final_cost').eq('device_id', id).is('deleted_at', null).maybeSingle() : Promise.resolve({ data: null, error: null }),
      supabase.from('status_log').select('id, new_status, created_at, profiles(full_name)').eq('device_id', id).order('created_at'),
      supabase.from('device_notes').select('id, body, created_at, profiles(full_name)').eq('device_id', id).is('deleted_at', null).order('created_at'),
      supabase.from('device_photos').select('id, storage_path').eq('device_id', id).is('deleted_at', null).order('created_at'),
      supabase.from('device_passcodes').select('kind, secret_id, erased_at').eq('device_id', id).maybeSingle(),
      supabase.from('device_checks').select('id, stage, items, labels').eq('device_id', id).is('deleted_at', null),
    ]);
    const photos = (must(p) ?? []) as PhotoRow[];
    let urls: Record<string, string> = {};
    try {
      urls = await signedPhotoUrls(photos.map((x) => x.storage_path));
    } catch {
      /* الصور مش ضرورية لعرض الصفحة */
    }
    const customer = c.error ? (lastGood.current?.customer ?? null) : ((c.data as Customer | null) ?? null);
    const cost = k.error ? (lastGood.current?.cost ?? null) : ((k.data as DeviceCost | null) ?? null);
    if (!c.error && !k.error) lastGood.current = { customer, cost };
    return {
      device: d,
      customer,
      cost,
      log: (must(l) ?? []) as unknown as LogRow[],
      notes: (must(n) ?? []) as unknown as NoteRow[],
      photos,
      urls,
      lock: (lk.data as LockRow | null) ?? null,
      checks: (must(ck) ?? []) as CheckRow[],
      // الرسايل بتتبعت باسم الفني اللي شغال على الجهاز
      techName: front ? (((await supabase.rpc('device_tech_name', { p_device: id })).data as string | null) ?? null) : null,
    };
  }, [id, front], { cacheKey: `device:${id}:${profile.id}` });
  useLiveRefresh(reload);

  const close = () => (overlay ? navigate(-1) : navigate('/devices'));
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog][data-state=open]')) navigate(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, navigate]);

  async function run(fn: () => Promise<unknown>, okTitle?: string) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      if (okTitle) toast({ tone: 'ok', title: okTitle });
      reload();
      return true;
    } catch (e) {
      setErr((x) => ({ msg: errorMessage(e), n: (x?.n ?? 0) + 1 }));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // الإثبات بيتمسح مع القفل، إلا لو التسليم اترفض (لسه عليه فلوس مثلًا): بيفضل لحد ما السبب يتصلّح، والعميل ما بيوقّعش تاني
  function closeDeliver() {
    setConfirmDeliver(false);
    if (!deliverFailed) setProof(EMPTY_PROOF);
    setDeliverFailed(false);
  }

  /** بعد ما الحالة اتغيّرت فعلًا (والتسليم اتحفظ إثباته). التسليم العادي والتسليم بالآجل بيعدّوا من هنا الاتنين */
  function changed(to: DeviceStatus) {
    setLocalStatus(null);
    // رفض قديم (مثلًا "لازم يتدفع") ما يفضلش ظاهر بعد ما التسليم بالآجل نجح
    setErr(null);
    // التسليم: فاتورة التسليم الورقية (لو متعلّمة في الإعدادات ← الطباعة)
    if (to === 'delivered' && readPrint(shop.extras).deliveryPaper) {
      toast({ tone: 'info', title: t('print.deliveryReady'), duration: 10000, action: { label: t('print.docs.invoice'), onClick: () => navigate(`/print/invoice/${id}`) } });
    }
    // كل تغيير حالة بيبعت رسالة للعميل (واتساب برابط جاهز): التنبيه فيه زرار يفتح الرسالة المناسبة للحالة
    toast({
      tone: 'ok',
      title: `${t('device.statusChanged')}: ${t(`status.${to}`)}`,
      ...(target ? { duration: 8000, action: { label: t('device.notifyCustomer'), onClick: () => setWa(true) } } : {}),
    });
  }

  async function deliver(p: ProofValue) {
    if (delivering.current) return;
    if (!proven && !proofReady(p)) return picker.current?.start();
    delivering.current = true;
    const ok = await run(async () => {
      await deliverDevice(id, proven ? null : p, proofCaps);
      changed('delivered');
    });
    delivering.current = false;
    if (ok) {
      closeDeliver();
      setProof(EMPTY_PROOF);
    } else setDeliverFailed(true);
  }

  async function change(to: DeviceStatus) {
    if (to === 'delivered') return setConfirmDeliver(true);
    // بدون نت: التغيير بيتسجل على الجهاز ويتبعت بعدين ("آخر تعديل بالوقت يكسب"). التسليم محتاج نت (الدفع)
    const offline = async () => {
      await sync.queue('status', crypto.randomUUID(), { device: id, status: to });
      setLocalStatus(to);
      toast({ tone: 'warn', title: t('sync.queued'), description: t(`status.${to}`) });
    };
    if (!navigator.onLine) return void offline();
    await run(
      async () => {
        const r = await supabase.from('devices').update({ status: to }).eq('id', id);
        if (r.error) {
          if (shouldQueue(r.error)) return offline();
          throw r.error;
        }
        changed(to);
      },
    );
  }

  const d = data?.device ? { ...data.device, status: localStatus ?? data.device.status } : undefined;
  // جهاز اتسلّم قبل كده (مرتجع ضمان): إثبات أول تسليم بيفضل، ومفيش إثبات تاني
  const proven = !!d && hasProof(d, 'delivery');
  const readyLog = data?.log.filter((l) => l.new_status === 'ready').at(-1);
  const target: MessageTarget | null =
    d && data?.customer
      ? {
          deviceId: d.id,
          customerId: data.customer.id,
          customerName: data.customer.name,
          phone: data.customer.phone,
          orderNo: d.order_no,
          device: `${d.brand} ${d.model}`,
          status: d.status,
          token: d.tracking_token,
          cost: data.cost?.final_cost ?? data.cost?.estimated_cost ?? null,
          readySince: readyLog?.created_at ?? null,
          warrantyUntil: d.warranty_until,
          tech: data.techName,
          etaMinutes: d.est_minutes ?? null,
        }
      : null;
  const waInitial = d
    ? d.status === 'ready'
      ? 'ready'
      : d.status === 'awaiting_approval'
        ? 'approval'
        : d.status === 'delivered'
          ? 'delivered'
          : d.status === 'received'
            ? 'received'
            : 'status'
    : 'status';
  const body = (
    <div className={cn('mx-auto w-full max-w-6xl', overlay && 'px-4 py-6 md:px-6')}>
      <StaleNote at={stale} />
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" onClick={close} className="inline-flex items-center gap-1.5 rounded-sm text-sm text-fg-3 hover:text-fg">
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
          {t('device.back')}
        </button>
        {front && d && (
          <div className="flex flex-wrap gap-2">
            {target && <WhatsAppButton onClick={() => setWa(true)} />}
            <Link to={`/print/label/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong">
              <QrCode className="size-4" /> {t('detail.label')}
            </Link>
            <Link to={`/print/sticker/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong" data-testid="print-sticker-link">
              <Printer className="size-4" /> {t('print.docs.sticker')}
            </Link>
            <Link to={`/print/sticker-out/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong" data-testid="print-sticker-out-link">
              <Printer className="size-4" /> {t('print.docs.sticker-out')}
            </Link>
            <Link to={`/print/receipt/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong">
              <Printer className="size-4" /> {t('detail.receipt')}
            </Link>
            <Link to={`/print/receipt-a4/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong" data-testid="print-receipt-a4-link">
              <Receipt className="size-4" /> {t('print.docs.receipt-a4')}
            </Link>
            <Link to={`/print/invoice/${id}`} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg hover:border-glass-border-strong">
              <Receipt className="size-4" /> {t('detail.invoice')}
            </Link>
            {canCorrect && (
              <button type="button" onClick={() => setDel(true)} className="glass inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm text-fg-2 hover:text-danger" data-testid="device-delete">
                <Trash2 className="size-4" /> {t('del.delete')}
              </button>
            )}
            <DeleteDialog target={del ? { kind: 'device', id, name: d.order_no } : null} onOpenChange={setDel} onDone={close} />
          </div>
        )}
      </div>

      <motion.div layoutId={`device-card-${id}`} className="glass-strong edge-glow relative overflow-hidden rounded-xl p-5" transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}>
        {loading || !d ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-64" />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pe-8">
            <div>
              <div className="readout-label">{t('intake.orderNo')}</div>
              <motion.div layoutId={`device-order-${id}`} className="num text-glow text-2xl text-fg" dir="ltr">
                {d.order_no}
              </motion.div>
            </div>
            {/* الموبايل: الاسم في سطر لوحده تحت الرقم والحالة، بدل عمود ضيق بيكسر الكلمة من نصها */}
            <div className="order-last min-w-0 flex-1 basis-full sm:order-none sm:basis-0">
              <div className="break-words text-lg font-semibold text-fg" data-testid="device-title">
                {d.brand} {d.model}
              </div>
              <div className="text-sm text-fg-3">
                {data?.customer && (
                  <>
                    <bdi>{data.customer.name}</bdi>
                    {' · '}
                  </>
                )}
                {f.dateTime(d.received_at)}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <StatusBadge status={d.status} />
              {d.sub_status && (
                <span className="text-2xs text-fg-2" data-testid="device-sub-status">
                  {d.sub_status}
                </span>
              )}
            </div>
          </div>
        )}
        {overlay && (
          <button type="button" onClick={close} aria-label={t('common.close')} className="absolute end-3 top-3 rounded-sm p-1 text-fg-3 hover:bg-raised hover:text-fg">
            <X className="size-4" />
          </button>
        )}
      </motion.div>

      {error ? (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      ) : !loading && !d ? (
        <Panel className="mt-4">
          <EmptyState line="scan" title={t('device.notFound')} />
        </Panel>
      ) : (
        d &&
        data && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12, duration: 0.25 }}
            className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]"
          >
            <div className="flex min-w-0 flex-col gap-4">
              <Panel>
                <PanelHeader index="01" title={t('device.changeStatus')} />
                <div className="p-4">
                  {err && (
                    <div key={err.n} className="mb-3">
                      <Alert tone="danger">{err.msg}</Alert>
                    </div>
                  )}
                  <SubStatusPicker deviceId={id} status={d.status} value={d.sub_status ?? null} onChanged={reload} />
                  {nextStatusesFor(d.status, profile.role).length === 0 ? (
                    <p className="text-sm text-fg-3">{t('device.noNext')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {nextStatusesFor(d.status, profile.role).map((s) => (
                        <button
                          key={s}
                          type="button"
                          disabled={busy}
                          onClick={() => void change(s)}
                          className="lift inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium disabled:opacity-50"
                          style={{
                            color: `var(--st-${s})`,
                            borderColor: `color-mix(in srgb, var(--st-${s}) 40%, transparent)`,
                            background: `color-mix(in srgb, var(--st-${s}) 10%, transparent)`,
                          }}
                        >
                          <ArrowRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
                          {t(`status.${s}`)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>

              {front && <CostPanel deviceId={id} shopId={profile.shop_id} cost={data.cost} pickup={d.pickup_on ?? null} currency={f.currency(shop.currency)} onSaved={reload} />}
              {front && (
                <DeviceMoneyPanel
                  deviceId={id}
                  customer={data.customer ? { id: data.customer.id, name: data.customer.name } : null}
                  orderNo={d.order_no}
                  status={d.status}
                  finalCost={data.cost?.final_cost}
                  estimate={data.cost?.estimated_cost ?? null}
                  version={moneyVer}
                  branchId={d.branch_id}
                  onChanged={reload}
                  proven={proven}
                  onDelivered={() => changed('delivered')}
                />
              )}
              {front && <DeviceBranchPanel device={d} onChanged={reload} />}
              {/* "طباعة وإرسال": نفس أزرار شاشة الاستلام، عشان تطبع أو تبعت تاني بعدين */}
              {front && (
                <Panel className="p-4">
                  <PrintSendPanel deviceId={id} estMinutes={d.est_minutes} />
                </Panel>
              )}
              {(profile.role !== 'reception' || !readExtras(shop.extras).link_inventory) && (
                <PartsPanel
                  deviceId={id}
                  branchId={d.branch_id}
                  status={d.status}
                  onChanged={() => {
                    setMoneyVer((v) => v + 1);
                    reload();
                  }}
                />
              )}

              <Panel>
                <PanelHeader index={front ? '03' : '02'} title={t('device.info')} />
                <dl className="grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2.5 p-4 text-sm">
                  {data.customer && (
                    <Row label={t('device.customer')}>
                      <bdi>{data.customer.name}</bdi> ·{' '}
                      <span className="num" dir="ltr">
                        {data.customer.phone}
                      </span>
                    </Row>
                  )}
                  <Row label={t('device.device')}>
                    {d.brand} {d.model} {d.color && `· ${d.color}`}
                  </Row>
                  <Row label="IMEI">
                    <span className="num" dir="ltr">
                      {d.imei || t('common.none')}
                    </span>
                  </Row>
                  <Row label={t('device.accessories')}>{d.accessories.length ? d.accessories.map((a) => t(`intake.acc.${a}`, { defaultValue: a })).join(t('common.sep')) : t('device.withoutAcc')}</Row>
                  <Row label={t('device.issue')}>{d.issue}</Row>
                  <Row label={t('device.condition')}>{d.cosmetic_condition || t('common.none')}</Row>
                  {d.warranty_until && (
                    <Row label={t('print.warranty')}>
                      <span className={cn('inline-flex items-center gap-1', inWarranty(d.warranty_until, new Date()) ? 'text-ok' : 'text-fg-3')}>
                        <ShieldCheck className="size-3.5" aria-hidden />
                        {inWarranty(d.warranty_until, new Date()) ? t('warranty.until', { d: f.date(d.warranty_until) }) : t('warranty.expired')}
                      </span>
                    </Row>
                  )}
                </dl>
              </Panel>

              <StepsPanel deviceId={id} routeId={d.route_id ?? null} priority={d.priority ?? 'normal'} estMinutes={d.est_minutes ?? null} onChanged={reload} />

              {(profile.role === 'technician' || profile.role === 'owner') && <FaultGuidePanel issue={d.issue ?? ''} />}

              <ChecksPanel deviceId={id} shopId={profile.shop_id} status={d.status} brand={d.brand} branch={(d as { branch_id?: string | null }).branch_id ?? null} checks={data.checks} onSaved={reload} />

              <PhotosPanel deviceId={id} shopId={profile.shop_id} photos={data.photos} urls={data.urls} canEdit={front && d.status !== 'delivered'} onChanged={reload} />
              {d.imei && <ImeiHistory imei={d.imei} deviceId={id} />}
            </div>

            <div className="flex min-w-0 flex-col gap-4">
              <LockPanel deviceId={id} lock={data.lock} canSee={canSeeLock} canSet={front && d.status !== 'delivered'} onChanged={reload} />
              <NotesPanel deviceId={id} shopId={profile.shop_id} notes={data.notes} onAdded={reload} />
              <Panel>
                <PanelHeader title={t('device.history')} />
                <ol className="relative m-4 border-s border-line ps-5">
                  {data.log.map((l, i) => (
                    <motion.li key={l.id} initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.04 }} className="relative mb-4 last:mb-0">
                      <span
                        className="absolute -start-[25px] top-1 size-2.5 rounded-full border-2 border-bg"
                        style={{
                          backgroundColor: `var(--st-${l.new_status})`,
                          boxShadow: `0 0 8px var(--st-${l.new_status})`,
                        }}
                        aria-hidden
                      />
                      <StatusBadge status={l.new_status} size="sm" />
                      <div className="mt-1 text-xs text-fg-3">
                        {l.profiles?.full_name ?? t('common.none')} · {f.dateTime(l.created_at)}
                      </div>
                    </motion.li>
                  ))}
                </ol>
              </Panel>
            </div>
          </motion.div>
        )
      )}

      <WhatsAppDialog open={wa} onOpenChange={setWa} target={target} initial={waInitial} />
      <Dialog
        open={confirmDeliver}
        // ما بتتقفلش والتسليم شغال: "إلغاء" ما بيوقفش اللي اتبعت للسيرفر
        onOpenChange={(v) => !v && !busy && closeDeliver()}
        title={t('detail.deliverTitle')}
        description={t('detail.deliverText')}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={closeDeliver}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" needsNet loading={busy} disabled={!proven && proofBlocked} onClick={() => void deliver(proof)}>
              {t('detail.confirm')}
            </Button>
          </>
        }
      >
        <div data-testid="deliver-signature">
          {proven ? (
            <Alert tone="info">{t('proof.kept')}</Alert>
          ) : (
            <ProofPicker
              ref={picker}
              event="delivery"
              deviceId={id}
              caps={proofCaps}
              value={proof}
              onChange={(v) => {
                setProof(v);
                setDeliverFailed(false);
              }}
              onProof={(v) => void deliver(v)}
            />
          )}
        </div>
        {deliverFailed && err && (
          <Alert tone="danger" className="mt-3">
            {err.msg}
          </Alert>
        )}
      </Dialog>
    </div>
  );

  if (!overlay) return body;
  return (
    <motion.div className="fixed inset-0 z-40 overflow-y-auto" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} role="dialog" aria-modal data-enter-scope="off">
      <div className="fixed inset-0 bg-[color-mix(in_srgb,var(--bg)_78%,transparent)] backdrop-blur-md" onClick={close} aria-hidden />
      <div className="relative">{body}</div>
    </motion.div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-3">{label}</dt>
      <dd className="min-w-0 text-fg">{children}</dd>
    </>
  );
}

function CostPanel({ deviceId, shopId, cost, pickup, currency, onSaved }: { deviceId: string; shopId: string; cost: DeviceCost | null; pickup: string | null; currency: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const sync = useSync();
  const plain = (v: number | null | undefined) => (v == null ? '' : formatPounds(v).replace(/,/g, ''));
  const [est, setEst] = useState(plain(cost?.estimated_cost));
  const [fin, setFin] = useState(plain(cost?.final_cost));
  const [errs, setErrs] = useState<{ est?: string; fin?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEst(plain(cost?.estimated_cost));
    setFin(plain(cost?.final_cost));
  }, [cost?.estimated_cost, cost?.final_cost]);

  // بيتحفظ لما تسيب الخانة بس (مش مع كل رقم)، ولو اتغيّر وسليم؛ ومن غير نت بيقول غلط زي المدة المتوقعة (مش بيتطابر)
  const [pk, setPk] = useState(pickup ?? '');
  useEffect(() => setPk(pickup ?? ''), [pickup]);
  // v: من النتيجة (الخانة ما بتتسابش، والـ state لسه ما اتحدّثش)
  async function savePickup(v = pk) {
    if (v === (pickup ?? '')) return;
    if (v && !PICKUP_OK.test(v)) return toast({ tone: 'danger', title: t('intake.pickupBad') });
    const r = await supabase.from('devices').update({ pickup_on: v || null }).eq('id', deviceId);
    if (r.error) return toast({ tone: 'danger', title: errorMessage(r.error) });
    toast({ tone: 'ok', title: t('detail.pickupSaved') });
    onSaved();
  }

  async function save() {
    const e: { est?: string; fin?: string } = {};
    const a = est.trim() ? parsePounds(est) : null;
    const b = fin.trim() ? parsePounds(fin) : null;
    if (est.trim() && a === null) e.est = t('intake.estimateBad');
    if (fin.trim() && b === null) e.fin = t('intake.estimateBad');
    setErrs(e);
    if (e.est || e.fin) return;
    setBusy(true);
    const row = { id: cost?.id ?? crypto.randomUUID(), shop_id: shopId, device_id: deviceId, estimated_cost: a, final_cost: b };
    // البند 14: من غير نت التكلفة بتتسجل على الجهاز وتتبعت لوحدها
    const queueIt = async () => {
      await sync.queue('cost', `cost:${deviceId}:${Date.now()}`, row);
      setBusy(false);
      toast({ tone: 'warn', title: t('sync.queued') });
    };
    if (!navigator.onLine) return queueIt();
    const r = await withMasterResult(() => (cost ? supabase.from('device_costs').update({ estimated_cost: a, final_cost: b }).eq('id', cost.id) : supabase.from('device_costs').insert(row)));
    if (r.error && shouldQueue(r.error)) return queueIt();
    setBusy(false);
    if (r.error) return toast({ tone: 'danger', title: errorMessage(r.error) });
    toast({ tone: 'ok', title: t('detail.costsSaved') });
    onSaved();
  }

  return (
    <Panel>
      <PanelHeader index="02" title={t('detail.costs')} />
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        <Field label={t('detail.estimated')} error={errs.est}>
          <Input dir="ltr" mono inputMode="decimal" value={est} onChange={(e) => setEst(e.target.value)} suffix={currency} className="text-start" />
        </Field>
        <Field label={t('detail.final')} error={errs.fin}>
          <Input dir="ltr" mono inputMode="decimal" value={fin} onChange={(e) => setFin(e.target.value)} suffix={currency} className="text-start" />
        </Field>
        <p className="text-xs text-fg-3 sm:col-span-2">{t('detail.costHint')}</p>
        {/* 0094: ميعاد الاستلام بيتحفظ لوحده أول ما يتغيّر (زي المدة المتوقعة)، وبيتطبع على الإيصال */}
        <Field label={t('print.pickup')} hint={t('intake.pickupHint')}>
          <DateInput value={pk} onChange={setPk} onBlur={() => void savePickup()} onPick={(v) => void savePickup(v)} className="text-start" data-testid="device-pickup" />
        </Field>
        <div className="sm:col-span-2">
          <Button loading={busy} onClick={() => void save()}>
            {t('detail.saveCosts')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function LockPanel({ deviceId, lock, canSee, canSet, onChanged }: { deviceId: string; lock: LockRow | null; canSee: boolean; canSet: boolean; onChanged: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<'pin' | 'pattern'>('pin');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const hideTimer = useRef(0);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  async function reveal() {
    setBusy(true);
    const { data, error } = await supabase.rpc('reveal_device_passcode', {
      p_device_id: deviceId,
    });
    setBusy(false);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    const row = Array.isArray(data) ? data[0] : null;
    setShown(row?.value ?? null);
    // بيتخفي لوحده بعد 20 ثانية
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setShown(null), 20_000);
  }
  async function save() {
    if (!value.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_device_passcode', {
      p_device_id: deviceId,
      p_kind: kind,
      p_value: value.trim(),
    });
    setBusy(false);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    setEditing(false);
    setValue('');
    toast({ tone: 'ok', title: t('detail.lockSaved') });
    onChanged();
  }

  const has = lock && lock.secret_id;
  return (
    <Panel>
      <PanelHeader title={t('detail.lock')} actions={<KeyRound className="size-4 text-fg-3" aria-hidden />} />
      <div className="p-4 text-sm">
        {!lock ? (
          <p className="text-fg-3">{t('detail.lockNone')}</p>
        ) : !has ? (
          <p className="text-fg-3">{t('detail.lockErased')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-sm border border-glass-border bg-sunken/60 px-2 py-0.5 text-xs text-fg-2">{t(`detail.lockKinds.${lock.kind}`)}</span>
            <AnimatePresence mode="wait">
              <motion.span
                key={shown ?? 'hidden'}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={cn('num text-lg tracking-widest', shown ? 'text-glow text-fg' : 'text-fg-3')}
                dir="ltr"
              >
                {shown ?? '••••••'}
              </motion.span>
            </AnimatePresence>
            {canSee && !shown && (
              <Button size="sm" variant="outline" loading={busy} icon={<Eye className="size-3.5" />} onClick={() => void reveal()}>
                {t('detail.lockShow')}
              </Button>
            )}
          </div>
        )}
        {canSee && has && <p className="mt-2 text-2xs text-fg-3">{t('detail.lockShowHint')}</p>}
        {canSet && (
          <div className="mt-3">
            {editing ? (
              <div className="flex flex-col gap-2">
                <div className="flex gap-1" role="radiogroup" aria-label={t('intake.lockType')}>
                  {(['pin', 'pattern'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={cn('h-7 rounded-sm border px-2.5 text-xs', kind === k ? 'border-accent bg-accent-soft text-fg' : 'border-line text-fg-3')}
                    >
                      {t(`detail.lockKinds.${k}`)}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    dir="ltr"
                    mono
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    autoComplete="off"
                    placeholder={kind === 'pattern' ? '1-5-9-6' : '••••'}
                    className="text-start"
                    aria-label={t('detail.lock')}
                  />
                  <Button variant="primary" loading={busy} onClick={() => void save()}>
                    {t('detail.lockSave')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                {t('detail.lockSet')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function NotesPanel({ deviceId, shopId, notes, onAdded }: { deviceId: string; shopId: string; notes: NoteRow[]; onAdded: () => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const sync = useSync();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  async function add() {
    const b = body.trim();
    if (!b) return;
    setBusy(true);
    const row = { id: crypto.randomUUID(), shop_id: shopId, device_id: deviceId, body: b };
    const { error } = navigator.onLine ? await supabase.from('device_notes').insert(row) : { error: new Error('offline') };
    if (error && (!navigator.onLine || shouldQueue(error))) {
      // البند 14: من غير نت الملاحظة بتتسجل على الجهاز وتتبعت لوحدها
      await sync.queue('note', row.id, row);
      setBusy(false);
      setBody('');
      return toast({ tone: 'warn', title: t('sync.queued') });
    }
    setBusy(false);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    setBody('');
    onAdded();
  }
  return (
    <Panel>
      <PanelHeader title={t('detail.notes')} />
      <div className="p-4">
        <p className="mb-2 text-2xs text-fg-3">{t('detail.notesHint')}</p>
        {notes.length === 0 ? (
          <p className="mb-3 text-sm text-fg-3">{t('detail.noNotes')}</p>
        ) : (
          <ul className="mb-3 flex flex-col gap-2">
            {notes.map((n) => (
              <li key={n.id} className="rounded-md border border-[color-mix(in_srgb,var(--warn)_25%,var(--glass-border))] bg-warn-soft px-3 py-2">
                <div className="whitespace-pre-wrap text-sm text-fg">{n.body}</div>
                <div className="mt-1 text-2xs text-fg-3">
                  {n.profiles?.full_name ?? t('common.none')} · {f.dateTime(n.created_at)}
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-2">
          <Textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('detail.notePh')}
            maxLength={2000}
            aria-label={t('detail.notes')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void add();
              }
            }}
          />
          <Button size="sm" disabled={!body.trim()} loading={busy} onClick={() => void add()} className="self-start">
            {t('detail.addNote')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function PhotosPanel({
  deviceId,
  shopId,
  photos,
  urls,
  canEdit,
  onChanged,
}: {
  deviceId: string;
  shopId: string;
  photos: PhotoRow[];
  urls: Record<string, string>;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function add(files: File[]) {
    setBusy(true);
    try {
      for (const file of files.slice(0, MAX_PHOTOS - photos.length)) await uploadDevicePhoto(shopId, deviceId, file);
    } catch (e) {
      toast({ tone: 'danger', title: errorMessage(e) });
    }
    setBusy(false);
    onChanged();
  }
  async function hide(p: PhotoRow) {
    const { error } = await supabase.from('device_photos').update({ deleted_at: new Date().toISOString() }).eq('id', p.id);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    toast({ tone: 'ok', title: t('detail.photoHidden') });
    onChanged();
  }
  return (
    <Panel>
      <PanelHeader
        title={t('detail.photos')}
        actions={
          <div className="flex items-center gap-2">
            {canEdit && photos.length < MAX_PHOTOS && <PhoneUploadQR deviceId={deviceId} onPhotos={onChanged} compact />}
            <span className="num text-xs text-fg-3">
              {photos.length}/{MAX_PHOTOS}
            </span>
          </div>
        }
      />
      <div className="p-4">
        {photos.length === 0 && !canEdit ? (
          <p className="text-sm text-fg-3">{t('detail.noPhotos')}</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {photos.map((p, i) => (
              <div key={p.id} className="group relative aspect-square overflow-hidden rounded-md border border-glass-border bg-sunken">
                {urls[p.storage_path] ? (
                  <a href={urls[p.storage_path]} target="_blank" rel="noreferrer">
                    <img src={urls[p.storage_path]} alt={t('intake.photoN', { n: i + 1 })} className="size-full object-cover" />
                  </a>
                ) : (
                  <Skeleton className="size-full" />
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void hide(p)}
                    aria-label={t('detail.hidePhoto')}
                    className="absolute end-1 top-1 grid size-6 place-items-center rounded-sm bg-[rgb(0_0_0/0.6)] text-white opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
            {canEdit && photos.length < MAX_PHOTOS && (
              <button
                type="button"
                disabled={busy}
                onClick={() => ref.current?.click()}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line-strong text-xs text-fg-3 transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
              >
                <ImagePlus className="size-5" aria-hidden />
                {t('detail.addPhotos')}
              </button>
            )}
          </div>
        )}
        <input
          ref={ref}
          type="file"
          accept="image/*"
          multiple
          capture="environment"
          hidden
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </div>
    </Panel>
  );
}

function ChecksPanel({ deviceId, shopId, status, brand, branch, checks, onSaved }: { deviceId: string; shopId: string; status: DeviceStatus; brand: string; branch: string | null; checks: CheckRow[]; onSaved: () => void }) {
  const { t } = useTranslation();
  // C2: بنود الفحص حسب الماركة، والأسماء اللي كتبها صاحب المحل بتتحفظ مع الفحص
  const template = useDeviceTemplate(brand, branch);
  const toast = useToast();
  const sync = useSync();
  const intake = checks.find((c) => c.stage === 'intake') ?? null;
  const delivery = checks.find((c) => c.stage === 'delivery') ?? null;
  // فحص التسليم بيتفتح لما الجهاز يخلص صيانة
  const deliveryOpen = ['repaired', 'ready', 'delivered', 'unrepairable'].includes(status);
  const [stage, setStage] = useState<'intake' | 'delivery'>(deliveryOpen ? 'delivery' : 'intake');
  const current = stage === 'intake' ? intake : delivery;
  const [items, setItemsRaw] = useState<CheckItems>(current?.items ?? {});
  const [busy, setBusy] = useState(false);
  // البند 9: الفحص بيتحفظ مسودة على الجهاز مع كل اختيار، ولو رجعت لنفس الجهاز بيرجع زي ما سبته
  const draftKey = `check:${deviceId}:${stage}`;
  const [fromDraft, setFromDraft] = useState(false);
  useEffect(() => {
    const d = loadDraft<CheckItems>(draftKey);
    setItemsRaw(d?.value ?? (stage === 'intake' ? intake : delivery)?.items ?? {});
    setFromDraft(!!d);
  }, [stage, intake, delivery, draftKey]);
  const setItems = (v: CheckItems) => {
    setItemsRaw(v);
    saveDraft(draftKey, v);
  };
  const changed = JSON.stringify(items) !== JSON.stringify(current?.items ?? {});
  useLeaveGuard(changed && Object.keys(items).length > 0);

  async function save() {
    setBusy(true);
    const labels = { ...(current?.labels ?? {}), ...labelsOf(template) };
    const row = { id: current?.id ?? crypto.randomUUID(), shop_id: shopId, device_id: deviceId, stage, items, labels };
    const r = !navigator.onLine
      ? { error: new Error('offline') }
      : current
        ? await supabase.from('device_checks').update({ items, labels }).eq('id', current.id)
        : await supabase.from('device_checks').insert(row);
    if (r.error && (!navigator.onLine || shouldQueue(r.error))) {
      // البند 14: من غير نت الفحص بيتسجل على الجهاز وبيتبعت لوحده (والمسودة بتفضل لحد ما يوصل)
      await sync.queue('check', `check:${row.id}:${Date.now()}`, row);
      setBusy(false);
      return toast({ tone: 'warn', title: t('sync.queued') });
    }
    setBusy(false);
    if (r.error) return toast({ tone: 'danger', title: errorMessage(r.error) });
    clearDraft(draftKey);
    setFromDraft(false);
    toast({ tone: 'ok', title: t('checks.saved') });
    onSaved();
  }

  return (
    <Panel>
      <PanelHeader
        title={t('checks.title')}
        actions={
          <div className="flex rounded-sm border border-glass-border p-0.5" role="tablist">
            {(['intake', 'delivery'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={stage === k}
                disabled={k === 'delivery' && !deliveryOpen}
                onClick={() => setStage(k)}
                className={cn('h-6 rounded-xs px-2 text-2xs disabled:opacity-40', stage === k ? 'bg-raised text-fg' : 'text-fg-3')}
              >
                {t(`checks.${k}`)}
              </button>
            ))}
          </div>
        }
      />
      <div className="flex flex-col gap-3 p-4">
        {fromDraft && changed && (
          <p className="text-2xs text-warn" data-testid="check-draft">
            {t('draft.checkRestored')}
          </p>
        )}
        <QuickCheck value={items} onChange={setItems} items={template} disabled={status === 'delivered' && stage === 'delivery' && !!delivery} />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={busy} onClick={() => void save()}>
            {t('checks.save')}
          </Button>
          {(intake || delivery) && (
            <Link to={`/print/checklist/${deviceId}`} className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" data-testid="print-checklist">
              <Printer className="size-3.5" aria-hidden /> {t('checks.print')}
            </Link>
          )}
        </div>
        {intake && delivery && (
          <div className="mt-1 border-t border-glass-border pt-3">
            <div className="mb-1 text-xs font-medium text-fg-2">{t('checks.compare')}</div>
            <CheckCompare intake={intake.items} delivery={delivery.items} items={template} labels={{ ...(intake.labels ?? {}), ...(delivery.labels ?? {}) }} />
          </div>
        )}
      </div>
    </Panel>
  );
}

/** تفصيل الحالة (الحالات الفرعية تحت الحالة الحالية، من قوايم صاحب المحل). بيظهر بس لو فيه بنود للحالة دي */
function SubStatusPicker({ deviceId, status, value, onChanged }: { deviceId: string; status: DeviceStatus; value: string | null; onChanged: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { items } = useShopList('sub_statuses');
  const mine = items.filter((i) => i.parent === status);
  if (!mine.length && !value) return null;
  async function pick(v: string) {
    const { error } = await supabase.from('devices').update({ sub_status: v || null }).eq('id', deviceId);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    onChanged();
  }
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="sub-status-picker">
      <span className="text-xs text-fg-3">{t('lists.subStatus')}</span>
      <div className="flex flex-wrap gap-1.5">
        <ChipToggle pressed={!value} onChange={() => void pick('')}>
          {t('lists.none')}
        </ChipToggle>
        {mine.map((i) => (
          <ChipToggle key={i.value} pressed={value === i.value} onChange={(on) => void pick(on ? i.value : '')}>
            {i.value}
          </ChipToggle>
        ))}
      </div>
    </div>
  );
}

interface ImeiVisit {
  id: string;
  order_no: string | null;
  received_at: string;
  status: DeviceStatus;
  issue: string | null;
  warranty_until: string | null;
}
/** سجل أعطال الجهاز بالـ IMEI (كل مرة دخل فيها نفس المحل)، عشان لو رجع تاني الفني يشوف اللي اتعمل قبل كده */
function ImeiHistory({ imei, deviceId }: { imei: string; deviceId: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [rows, setRows] = useState<ImeiVisit[] | null>(null);
  useEffect(() => {
    let live = true;
    void supabase
      .from('devices')
      .select('id, order_no, received_at, status, issue, warranty_until')
      .eq('imei', imei)
      .neq('id', deviceId)
      .is('deleted_at', null)
      .order('received_at', { ascending: false })
      .limit(20)
      .then(({ data }) => live && setRows((data ?? []) as ImeiVisit[]));
    return () => {
      live = false;
    };
  }, [imei, deviceId]);
  if (rows === null) return <Skeleton className="h-20 w-full rounded-xl" />;
  return (
    <Panel data-testid="imei-history">
      <PanelHeader title={t('detail.imeiHistory')} actions={<span className="num text-xs text-fg-3">{rows.length}</span>} />
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-fg-3">{t('detail.imeiFirst')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm" data-testid="imei-visit">
              <div className="min-w-0">
                <Link to={`/devices/${r.id}`} className="num text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent" dir="ltr">
                  {r.order_no ?? '—'}
                </Link>
                <div className="truncate text-xs text-fg-3">
                  {f.date(r.received_at)} · {r.issue || t('common.none')}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <StatusBadge status={r.status} />
                {r.warranty_until && (
                  <span className={cn('text-2xs', new Date(r.warranty_until).getTime() >= Date.now() ? 'text-ok' : 'text-fg-3')}>
                    {t('detail.warrantyUntil', { date: f.date(r.warranty_until) })}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
