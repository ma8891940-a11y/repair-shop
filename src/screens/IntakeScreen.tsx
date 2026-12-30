import { useEffect, useMemo, useRef, useState } from 'react';
import { SelectMenu } from '../ui/SelectMenu';
import { readExtras } from '../lib/extras';
import type { Preset } from './settings/ExtrasTab';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ImagePlus, KeyRound, Phone, ShieldAlert, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useMe } from '../app/auth';
import { useBranch } from '../app/branch';
import { PageHeader } from '../app/AppShell';
import { useShortcuts } from '../app/shortcuts';
import { supabase } from '../lib/supabase';
import { normalizeEgyptPhone } from '../lib/phone';
import { isValidImei, normalizeImei } from '../lib/imei';
import { formatPounds, parsePounds } from '../lib/money';
import { errorMessage } from '../lib/errors';
import { MAX_PHOTOS, uploadDevicePhoto } from '../lib/photos';
import { PICKUP_OK, type Customer } from '../lib/types';
import { useFormat } from '../i18n/format';
import { Button } from '../ui/Button';
import { Field, Input, Textarea } from '../ui/Field';
import { DateInput } from '../ui/DateInput';
import { ChipToggle } from '../ui/Checkbox';
import { Panel, PanelHeader } from '../ui/Panel';
import { Alert, Skeleton } from '../ui/Feedback';
import { Dialog } from '../ui/Dialog';
import { Kbd } from '../ui/Kbd';
import { LineIcon } from '../ui/fx/LineIcon';
import { QuickCheck } from '../ui/QuickCheck';
import { ProofPicker, useProofBlocked, type ProofHandle } from '../ui/ProofPicker';
import { EMPTY_PROOF, proofColumns, proofReady, queuedProof, useProofCaps, type ProofValue } from '../app/proof';
import { PhoneUploadQR } from '../app/PhoneUploadQR';
import { useDeviceTemplate } from '../app/checkTemplates';
import { getBranchHeader } from '../lib/branchHeader';
import { RoutingFields, type Routing } from '../app/tech/RoutingFields';
import { shouldQueue, useSync } from '../offline/sync';
import { isDuplicate, localDb } from '../offline/outbox';
import { labelsOf, type CheckItems } from '../lib/checks';
import { inWarranty } from '../lib/customers';
import { useToast } from '../ui/Toast';
import { cn } from '../ui/cn';
import { useListLabel, useShopList } from '../app/lists';
import { ListCombo } from '../app/ListCombo';
import { ChipAdd, ChipRemove } from '../app/ChipEdit';
import { PrintSendPanel } from '../app/print/PrintSendPanel';
import { CustomerDebtBanner } from '../app/CustomerDebtBanner';
import { IntakeHints } from '../app/IntakeHints';
import { DraftBanner, useDraft } from '../app/useDraft';
import { useLeaveGuard } from '../app/leaveGuard';
import { hasContent } from '../lib/draft';

const noop = () => undefined;

// الماركات والملحقات والألوان من القوايم اللي بيديرها صاحب المحل (الإعدادات ← القوائم). الافتراضي في src/app/lists.tsx

type Lookup = { state: 'idle' } | { state: 'loading' } | { state: 'found'; customer: Customer; devices: number } | { state: 'new' };
interface Prev {
  id: string;
  order_no: string;
  received_at: string;
  status: string;
  warranty_until: string | null;
  route_id: string | null;
}

export function IntakeScreen() {
  const { t } = useTranslation();
  const f = useFormat();
  const { profile, shop } = useMe();
  const br = useBranch();
  const navigate = useNavigate();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const brands = useShopList('brands').items;
  const accList = useShopList('accessories').items;
  const issueList = useShopList('issues').items;
  const listLabel = useListLabel();

  const [phone, setPhone] = useState('');
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  // Enter في الموبايل قبل ما البحث يخلص: الاسم بياخد التركيز أول ما يظهر
  const wantName = useRef(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (lookup.state === 'loading' || lookup.state === 'idle') return;
    if (wantName.current && lookup.state === 'new') nameRef.current?.focus();
    wantName.current = false;
  }, [lookup.state]);
  const [custName, setCustName] = useState('');
  const [custArea, setCustArea] = useState('');
  const [brand, setBrand] = useState('');
  // C2: بنود الفحص حسب ماركة الجهاز (قالب صاحب المحل أو الجاهز)
  const checkTemplate = useDeviceTemplate(brand, getBranchHeader());
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [deviceType, setDeviceType] = useState('');
  const [imei, setImei] = useState('');
  const [prev, setPrev] = useState<Prev[]>([]);
  const [lockType, setLockType] = useState<'none' | 'pin' | 'pattern'>('none');
  const [lockValue, setLockValue] = useState('');
  const [accessories, setAccessories] = useState<string[]>([]);
  const [issue, setIssue] = useState('');
  const [condition, setCondition] = useState('');
  const [estimate, setEstimate] = useState('');
  // 0094: ميعاد الاستلام المتوقع (تاريخ بس، اختياري، وسنة 20xx بس عشان الكتابة رقم رقم ما تحفظش سنة 0002)
  const [pickup, setPickup] = useState('');
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [check, setCheck] = useState<CheckItems>({});

  const proofCaps = useProofCaps();
  const [proof, setProof] = useState<ProofValue>(EMPTY_PROOF);
  const picker = useRef<ProofHandle>(null);
  const proofBlocked = useProofBlocked(proof);
  // رقم الجهاز جاهز من أول ما الفورم يتفتح: طلب التوقيع من موبايل العميل بيتعمل عليه قبل ما الجهاز نفسه يتسجل
  const [plannedId, setPlannedId] = useState(() => crypto.randomUUID());
  // رقم العميل الجديد ثابت زي رقم الجهاز: لو العميل اتسجل والجهاز لأ، الحفظ تاني بيكمّل بنفس العميل
  const [newCustomerId, setNewCustomerId] = useState(() => crypto.randomUUID());
  const saving = useRef(false);
  /** تليفون العميل الجديد اللي الفورم دي بعتته للسيرفر، أو null */
  const sentPhone = useRef<string | null>(null);
  /** محاولة وقعت والجهاز اتسجل فيها أو ممكن يكون اتسجل: اللي كان مكتوب ساعتها. الجهاز ده عمره ما بيتكتب فوقه من هنا */
  const tried = useRef<{ device: string; all: string } | null>(null);
  const [routing, setRouting] = useState<Routing>({ routeId: null, priority: 'normal', estMinutes: null });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState<{ id: string; orderNo: string | null; partial?: boolean; firstKept?: boolean } | null>(null);
  const extras = readExtras(shop.extras);
  const [presets, setPresets] = useState<Preset[]>([]);
  // البند 9: المسودة بتتحفظ على الجهاز وانت بتكتب، وفيه تنبيه قبل الخروج من غير حفظ.
  // كلمة سر الجهاز والصور والتوقيع ما بيتحفظوش في المسودة أبدًا.
  const draftValue = { phone, custName, custArea, brand, model, color, imei, lockType, accessories, issue, condition, estimate, pickup, check, routing };
  // اللي المستخدم كتبه فعلًا (من غير القيم الافتراضية: "من غير قفل"، والأولوية "عادية")
  const typed = { phone, custName, custArea, brand, model, color, imei, accessories, issue, condition, estimate, pickup, check, route: routing.routeId ?? '', lock: lockType === 'none' ? '' : lockType, lockValue, photos: photos.length ? 'x' : '' };
  const draft = useDraft(`intake:${profile.id}`, draftValue, !saved, hasContent({ ...typed, lockValue: '', photos: '' }));
  useLeaveGuard(!saved && hasContent(typed));
  function restoreDraft() {
    const d = draft.take() as Partial<typeof draftValue> | null;
    if (!d) return;
    setPhone(d.phone ?? '');
    setCustName(d.custName ?? '');
    setCustArea(d.custArea ?? '');
    setBrand(d.brand ?? '');
    setModel(d.model ?? '');
    setColor(d.color ?? '');
    setImei(d.imei ?? '');
    setLockType(d.lockType ?? 'none');
    setAccessories(Array.isArray(d.accessories) ? d.accessories : []);
    setIssue(d.issue ?? '');
    setCondition(d.condition ?? '');
    setEstimate(d.estimate ?? '');
    setPickup(d.pickup ?? '');
    setCheck(d.check ?? {});
    if (d.routing) setRouting(d.routing);
  }
  useEffect(() => {
    if (!extras.quick_issues) return;
    void supabase
      .from('issue_presets')
      .select('id, label, issue, est_cost, sort')
      .is('deleted_at', null)
      .order('sort')
      .order('created_at')
      .then(({ data }) => setPresets((data as Preset[] | null) ?? []));
  }, [extras.quick_issues]);
  const sync = useSync();

  const normPhone = normalizeEgyptPhone(phone);
  const imeiClean = normalizeImei(imei);
  const imeiOk = imeiClean.length > 0 && isValidImei(imeiClean);
  const estMinor = estimate.trim() ? parsePounds(estimate) : null;

  useEffect(() => {
    if (!normPhone) {
      setLookup({ state: 'idle' });
      return;
    }
    let live = true;
    setNewCustomerId(crypto.randomUUID()); // رقم تليفون تاني = عميل تاني
    setLookup({ state: 'loading' });
    void (async () => {
      if (!navigator.onLine) return setLookup({ state: 'new' });
      const { data, error } = await supabase.from('customers').select('id, name, phone, area').eq('phone', normPhone).is('deleted_at', null).maybeSingle();
      if (!live) return;
      if (error) {
        // بدون نت: بنكمّل كعميل جديد، والمزامنة بتربطه بالعميل الموجود لو الرقم متسجل قبل كده
        if (shouldQueue(error)) return setLookup({ state: 'new' });
        setFormError(errorMessage(error));
        return setLookup({ state: 'idle' });
      }
      if (!data) return setLookup({ state: 'new' });
      const { count } = await supabase.from('devices').select('id', { count: 'exact', head: true }).eq('customer_id', data.id).is('deleted_at', null);
      if (live) setLookup({ state: 'found', customer: data as Customer, devices: count ?? 0 });
    })();
    return () => {
      live = false;
    };
  }, [normPhone]);

  useEffect(() => {
    if (imeiClean.length < 14) return setPrev([]);
    let live = true;
    const tm = setTimeout(async () => {
      const { data } = await supabase.from('devices').select('id, order_no, received_at, status, warranty_until, route_id').eq('imei', imeiClean).is('deleted_at', null).order('received_at', { ascending: false }).limit(5);
      if (live) setPrev((data ?? []) as Prev[]);
    }, 250);
    return () => {
      live = false;
      clearTimeout(tm);
    };
  }, [imeiClean]);

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const shortcuts = useMemo(() => [{ combo: 'Ctrl+Enter', handler: () => formRef.current?.requestSubmit(), allowInInputs: true }], []);
  useShortcuts(shortcuts);

  function addPhotos(files: File[]) {
    setPhotos((cur) => [...cur, ...files.filter((x) => x.type.startsWith('image/')).map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, MAX_PHOTOS));
  }

  function validate(p: ProofValue): boolean {
    const e: Record<string, string> = {};
    if (!normPhone) e.phone = t('intake.phoneInvalid');
    if (lookup.state === 'new' && !custName.trim()) e.custName = t('intake.custNameReq');
    if (!brand.trim()) e.brand = t('intake.brandReq');
    if (!model.trim()) e.model = t('intake.modelReq');
    if (!issue.trim()) e.issue = t('intake.issueReq');
    if (estimate.trim() && estMinor === null) e.estimate = t('intake.estimateBad');
    if (pickup && !PICKUP_OK.test(pickup)) e.pickup = t('intake.pickupBad');
    if (lockType !== 'none' && !lockValue.trim()) e.lock = t('intake.lockReq');
    // إثبات واحد بالظبط. لو هو الوحيد الناقص وطريقته بشاشة، الحفظ بيفتحها بدل رسالة (submit)
    if (!proofReady(p) && (proofBlocked || Object.keys(e).length > 0)) e.signature = t(`proof.need.${p.kind}`);
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(proof: ProofValue) {
    if (saving.current) return;
    setFormError(null);
    if (!validate(proof)) return setAttempt((a) => a + 1);
    if (lookup.state === 'loading' || lookup.state === 'idle') return setFormError(t('intake.wait'));
    if (!proofReady(proof)) return picker.current?.start();
    saving.current = true;
    setBusy(true);
    try {
      await save(proof);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function save(proof: ProofValue) {
    // المسار من الوصف النهائي (لو الموظف ما اختاروش بإيده): الاقتراح بيتحدّث بعد ربع ثانية من آخر كتابة،
    // فلو حفظ على طول بعد ما كتب الوصف، كان ممكن يتسجل المسار القديم
    let routeId = routing.routeId;
    if (!routing.manual && issue.trim() && navigator.onLine) {
      const { data: detected } = await supabase.rpc('detect_route', { p_issue: issue.trim() });
      if (detected) routeId = detected as string;
    }
    // كل اللي هيتسجل، مبني مرة واحدة بأرقام من التطبيق (عشان لو النت قطع في النص، المزامنة تكمّل من غير تكرار)
    const id = plannedId;
    // العميل اتسجل من الفورم دي برقم تليفون، والرقم اتغيّر بعدها = عميل جديد
    const newId = sentPhone.current && sentPhone.current !== normPhone ? crypto.randomUUID() : newCustomerId;
    if (newId !== newCustomerId) setNewCustomerId(newId);
    let firstKept = false;
    let order: string | null = null;
    let uploaded = 0;
    const newCustomer = lookup.state === 'found' ? null : { id: newId, shop_id: profile.shop_id, name: custName.trim(), phone: normPhone, area: custArea.trim() || null };
    const customerIdPlanned = lookup.state === 'found' ? lookup.customer.id : newCustomer!.id;
    const payload = {
      customer: newCustomer,
      device: { id, shop_id: profile.shop_id, customer_id: customerIdPlanned, brand: brand.trim(), model: model.trim(), imei: imeiClean || null, color: color.trim() || null, device_type: deviceType.trim() || null, accessories, issue: issue.trim(), cosmetic_condition: condition.trim() || null, ...proofColumns('intake', proof, proofCaps), priority: routing.priority, est_minutes: routing.estMinutes, pickup_on: pickup || null },
      cost: { id: crypto.randomUUID(), shop_id: profile.shop_id, device_id: id, estimated_cost: estMinor },
      check: Object.keys(check).length > 0 ? { id: crypto.randomUUID(), shop_id: profile.shop_id, device_id: id, stage: 'intake', items: check, labels: labelsOf(checkTemplate) } : null,
      route: routeId,
      lock: lockType !== 'none' && lockValue.trim() ? { p_kind: lockType, p_value: lockValue.trim() } : null,
    };
    const typedNow = (() => {
      const { brand, model, imei, color, device_type, accessories, issue, cosmetic_condition, priority, est_minutes, pickup_on } = payload.device;
      const device = JSON.stringify([normPhone, newCustomer?.name, newCustomer?.area, brand, model, imei, color, device_type, accessories, issue, cosmetic_condition, priority, est_minutes, pickup_on]);
      return { device, all: JSON.stringify([device, estMinor, check]) };
    })();
    const before = tried.current;
    // ممكن يكون اتسجل باللي كان مكتوب، والموظف غيّر بعدها: ما ينفعش نقول "اتحفظ" قبل ما نسأل السيرفر
    const mustAsk = !!before && before.all !== typedNow.all;
    let unsure = mustAsk;
    // الباقي بيتسجل على الجهاز ويتبعت لوحده. order: الجهاز نفسه اتسجل خلاص وخطوة بعده فشلت
    const saveOffline = async () => {
      // الصور الأول: لو تخزين الجهاز مليان بيبان قبل ما الاستلام نفسه يدخل الطابور
      const pids: string[] = [];
      for (const p of photos.slice(uploaded)) {
        const pid = crypto.randomUUID();
        await localDb().blobs.put({ id: pid, deviceId: id, shopId: profile.shop_id, blob: p.file, createdAt: Date.now() });
        pids.push(pid);
      }
      await sync.queue('intake', id, { ...payload, device: { ...payload.device, ...queuedProof('intake', proof) } });
      tried.current = typedNow; // لو خطوة بعد كده وقعت: الاستلام في الطابور خلاص
      for (const pid of pids) await sync.queue('photo', pid, { device: id });
      setSaved({ id, orderNo: order, partial: !!order, firstKept });
      draft.clear();
      clearFields();
    };
    try {
      if (!navigator.onLine && !mustAsk) return await saveOffline(); // التخزين مليان: الرسالة من catch
      if (before) {
        const ex = await supabase.from('devices').select('order_no').eq('id', id).maybeSingle();
        if (ex.error) throw ex.error;
        order = (ex.data?.order_no as string | undefined) ?? null;
        unsure = false;
        if (!order) tried.current = null;
        firstKept = !!order && before.device !== typedNow.device;
      }
      let customerId = lookup.state === 'found' ? lookup.customer.id : null;
      if (!customerId && !order) {
        customerId = newCustomer!.id;
        sentPhone.current = normPhone;
        const r = await supabase.from('customers').insert(newCustomer!);
        if (r.error && isDuplicate(r.error)) {
          const ex = await supabase.from('customers').select('id, name, phone, area').eq('phone', normPhone!).is('deleted_at', null).maybeSingle();
          if (ex.error || !ex.data) throw ex.error ?? r.error;
          // اتسجل في محاولة قبل كده من هنا: كمّل باللي على الشاشة. غير كده زميل سجّله دلوقتي: الموظف يشوف الاسم الأول ويحفظ
          if (ex.data.id !== customerId) {
            setLookup({ state: 'found', customer: ex.data as Customer, devices: 0 });
            setAttempt((a) => a + 1);
            return setFormError(t('intake.customerExists', { name: ex.data.name }));
          }
          const up = await supabase.from('customers').update({ name: newCustomer!.name, area: newCustomer!.area }).eq('id', customerId);
          if (up.error) throw up.error;
        } else if (r.error) throw r.error;
      }
      if (!order) {
        let d: { data: { order_no: string } | null; error: unknown } = await supabase
          .from('devices')
          .insert({ ...payload.device, id, customer_id: customerId! })
          .select('order_no')
          .single();
        if (d.error) {
          tried.current = typedNow;
          if (shouldQueue(d.error)) throw d.error;
          // الرد خطأ، بس ممكن يكون اتسجل فعلًا: نسأل. لو السؤال نفسه وقع، الحفظ الجاي بيسأل الأول
          const ex = await supabase.from('devices').select('order_no').eq('id', id).maybeSingle();
          if (!ex.error && !ex.data) tried.current = null;
          if (!ex.data) throw d.error;
          d = { data: ex.data, error: null };
        }
        order = d.data!.order_no;
      }
      const c = await supabase.from('device_costs').insert(payload.cost);
      if (c.error && !(before && isDuplicate(c.error))) throw c.error;
      firstKept ||= !!c.error && mustAsk;
      // المرحلة 4: المسار والتوزيع على الفنيين
      if (routeId) {
        const rt = await supabase.rpc('set_route', { p_device: id, p_route: routeId });
        if (rt.error) throw rt.error;
      }
      if (lockType !== 'none' && lockValue.trim()) {
        const l = await supabase.rpc('set_device_passcode', { p_device_id: id, p_kind: lockType, p_value: lockValue.trim() });
        if (l.error) throw l.error;
      }
      if (Object.keys(check).length > 0) {
        const ck = await supabase.from('device_checks').insert(payload.check!);
        if (ck.error && !(before && isDuplicate(ck.error))) throw ck.error;
        firstKept ||= !!ck.error && mustAsk;
      }
      for (const p of photos) {
        await uploadDevicePhoto(profile.shop_id, id, p.file);
        uploaded++;
      }
      setSaved({ id, orderNo: order, firstKept });
      draft.clear();
      // الفورم ورا النافذة يتفضّى على طول، عشان لو الاستقبال خرج من غير "سجّل جهاز تاني"
      clearFields();
      // "طباعة وإرسال" بيظهر في نفس الشاشة، واللي متعلّم تلقائي في الإعدادات ← الطباعة بيتعمل لوحده
    } catch (caught) {
      let e: unknown = caught;
      if (order) tried.current = before ?? typedNow;
      if (unsure) {
        setAttempt((a) => a + 1);
        return setFormError(t('intake.askFirst'));
      }
      if (shouldQueue(e) || order) {
        // النت قطع في النص، أو الجهاز اتسجل وخطوة بعده فشلت: الباقي بيتسجل على الجهاز ويكمّل لوحده من غير تذكرة تانية
        try {
          return await saveOffline();
        } catch (x) {
          e = x; // تخزين الجهاز مليان أو مقفول: لازم يعرف
        }
      }
      setAttempt((a) => a + 1);
      setFormError(errorMessage(e));
      toast({ tone: 'danger', title: t('common.errorTitle'), description: errorMessage(e) });
    }
  }

  // الخانات بس (الصور اتحفظت أو اترفعت قبل كده)
  function clearFields() {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhone('');
    setCustName('');
    setCustArea('');
    setBrand('');
    setModel('');
    setColor('');
    setDeviceType('');
    setImei('');
    setLockType('none');
    setLockValue('');
    setAccessories([]);
    setIssue('');
    setCondition('');
    setEstimate('');
    setPickup('');
    setPhotos([]);
    setCheck({});
    setProof(EMPTY_PROOF);
    setPlannedId(crypto.randomUUID());
    setNewCustomerId(crypto.randomUUID());
    sentPhone.current = null;
    tried.current = null;
    setRouting({ routeId: null, priority: 'normal', estMinutes: null });
    setErrors({});
  }
  function reset() {
    clearFields();
    setSaved(null);
    setTimeout(() => document.getElementById('intake-phone')?.focus(), 50);
  }

  const errCount = Object.keys(errors).length;
  // نفس الجهاز اتسلّم قبل كده ولسه في الضمان: الأنسب يتسجل مرتجع ضمان على نفس الطلب
  const warrantyHit = prev.find((p) => p.status === 'delivered' && inWarranty(p.warranty_until, new Date())) ?? null;
  async function asWarrantyReturn(deviceId: string) {
    setBusy(true);
    const { error } = await supabase.from('devices').update({ status: 'warranty_return' }).eq('id', deviceId);
    setBusy(false);
    if (error) return setFormError(errorMessage(error));
    toast({ tone: 'ok', title: t('warranty.returned') });
    navigate(`/devices/${deviceId}`);
  }
  const cur = f.currency(shop.currency);

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(proof);
      }}
      noValidate
    >
      <PageHeader
        title={t('intake.title')}
        sub={t('intake.subtitle')}
        actions={
          <span className="hidden items-center gap-1.5 text-xs text-fg-3 sm:flex">
            {t('intake.saveHint')} <Kbd>Ctrl</Kbd>
            <Kbd>Enter</Kbd>
          </span>
        }
      />
      {draft.pending && <DraftBanner at={draft.pending.at} onRestore={restoreDraft} onDiscard={draft.discard} />}
      {/* العميل عليه فلوس من قبل: تنبيه بس، والاستلام بيكمّل عادي */}
      {lookup.state === 'found' && <CustomerDebtBanner key={lookup.customer.id} customerId={lookup.customer.id} detailsTo={`/customers/${lookup.customer.id}`} />}
      {/* B: فرع الاستلام (الجهاز ورقمه بيتسجلوا في الفرع ده) */}
      {br.multi && br.working && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-fg-2" data-testid="intake-branch">
          <span>{t('branch.intakeBranch')}:</span>
          {br.mine.length > 1 ? (
            <SelectMenu value={br.working.id} onChange={(e) => br.setView(e.target.value)} className="h-8 rounded-md border border-line bg-sunken/60 pe-7 ps-2 text-sm text-fg" aria-label={t('branch.intakeBranch')} data-testid="intake-branch-select">
              {br.mine.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectMenu>
          ) : (
            <span className="font-medium text-fg">{br.working.name}</span>
          )}
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* 01 العميل */}
          <Panel>
            <PanelHeader index="01" title={t('intake.customer')} />
            <div className="grid gap-3 p-4 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
              <Field label={t('intake.phone')} required error={errors.phone}>
                <Input
                  id="intake-phone"
                  dir="ltr"
                  inputMode="tel"
                  mono
                  autoFocus
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onBlur={() => normPhone && normPhone !== phone && setPhone(normPhone)}
                  onKeyDown={(e) => {
                    // Enter والبحث عن العميل لسه شغال: خانة الاسم لسه ما ظهرتش، فنستناها بدل ما Enter ينقل لخانة تانية
                    if (e.key === 'Enter' && normPhone && (lookup.state === 'loading' || lookup.state === 'idle')) {
                      e.preventDefault();
                      wantName.current = true;
                    }
                  }}
                  placeholder="01xxxxxxxxx"
                  className="text-start"
                />
              </Field>
              <div className="min-h-[60px]">
                {/* من غير AnimatePresence mode="wait": التغيير السريع (فاضي ← بيدوّر ← عميل جديد) كان ممكن يعلّق المكان ده فاضي، فخانة الاسم ما تظهرش */}
                  {lookup.state === 'loading' && (
                    <motion.div key="l" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex h-full flex-col justify-end gap-2 pb-1">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-24" />
                    </motion.div>
                  )}
                  {lookup.state === 'found' && (
                    <motion.div key="f" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex h-full items-end">
                      <div className="flex w-full items-center gap-3 rounded-md border border-[color-mix(in_srgb,var(--ok)_30%,var(--glass-border))] bg-ok-soft px-3 py-2">
                        <UserRound className="size-4 shrink-0 text-ok" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-fg">
                            <bdi>{lookup.customer.name}</bdi>
                          </div>
                          <div className="text-xs text-fg-3">
                            {t('intake.registered')}
                            {lookup.customer.area && (
                              <>
                                {' · '}
                                <bdi>{lookup.customer.area}</bdi>
                              </>
                            )}
                            {' · '}
                            {t('intake.prevDevices', { n: f.number(lookup.devices) })}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                  {lookup.state === 'new' && (
                    <motion.div key="n" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-3 sm:grid-cols-2">
                      <Field label={t('intake.custName')} required error={errors.custName} aside={<span className="text-2xs text-accent">{t('intake.newCustomer')}</span>}>
                        <Input
                          ref={nameRef}
                          value={custName}
                          onChange={(e) => setCustName(e.target.value)}
                          onKeyDown={(e) => {
                            // المؤشر بينقل هنا لوحده أول ما البحث يخلص: Enter اللي ورا الرقم ما يعدّيش الاسم وهو فاضي
                            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !custName.trim()) e.preventDefault();
                          }}
                          maxLength={120}
                          autoFocus
                        />
                      </Field>
                      <Field label={t('intake.area')}>
                        <Input value={custArea} onChange={(e) => setCustArea(e.target.value)} />
                      </Field>
                    </motion.div>
                  )}
                  {lookup.state === 'idle' && (
                    <motion.div key="i" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex h-full items-end gap-2 pb-2 text-sm text-fg-3">
                      <Phone className="size-4" aria-hidden />
                      {t('intake.phoneHint')}
                    </motion.div>
                  )}

              </div>
            </div>
          </Panel>

          {/* 02 الجهاز */}
          <Panel>
            <PanelHeader index="02" title={t('intake.device')} />
            <div className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('intake.brandQuick')}>
                {brands.map((it) => (
                  <span key={it.value} className="inline-flex items-center gap-0.5">
                    <ChipToggle pressed={brand === it.value} onChange={(v) => setBrand(v ? it.value : '')}>
                      <span dir="ltr">{it.value}</span>
                    </ChipToggle>
                    <ChipRemove list="brands" item={it} />
                  </span>
                ))}
                <ChipAdd list="brands" />
              </div>
              {/* قوايم الملء السريع: الاختيار والإضافة والحذف من نفس الخانة (والقايمة واحدة للبرنامج كله) */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label={t('intake.brand')} required error={errors.brand}>
                  <ListCombo list="brands" value={brand} onChange={setBrand} maxLength={60} dir="auto" testid="intake-brand" />
                </Field>
                <Field label={t('intake.model')} required error={errors.model}>
                  <ListCombo list="models" value={model} onChange={setModel} maxLength={80} dir="auto" placeholder={t('intake.modelPh')} testid="intake-model" />
                </Field>
                <Field label={t('intake.deviceType')}>
                  <ListCombo list="device_types" value={deviceType} onChange={setDeviceType} maxLength={60} testid="intake-device-type" />
                </Field>
                <Field label={t('intake.color')}>
                  <ListCombo list="colors" value={color} onChange={setColor} maxLength={40} testid="intake-color" />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t('intake.imei')}
                  hint={imeiClean && !imeiOk ? t('intake.imeiBad') : t('intake.imeiHint')}
                  aside={
                    imeiClean ? (
                      imeiOk ? (
                        <span className="flex items-center gap-1 text-2xs text-ok">
                          <ShieldCheck className="size-3.5" /> {t('intake.imeiOk')}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-2xs text-warn">
                          <ShieldAlert className="size-3.5" /> {t('intake.imeiCheck')}
                        </span>
                      )
                    ) : undefined
                  }
                >
                  <Input dir="ltr" inputMode="numeric" mono value={imei} onChange={(e) => setImei(e.target.value)} placeholder={t('intake.imeiPh')} className="text-start tracking-wider" />
                </Field>
                <Field label={t('intake.lock')} error={errors.lock} hint={t('intake.lockHint')} aside={<KeyRound className="size-3.5 text-fg-3" aria-hidden />}>
                  <Input
                    dir="ltr"
                    mono
                    disabled={lockType === 'none'}
                    value={lockValue}
                    onChange={(e) => setLockValue(e.target.value)}
                    placeholder={lockType === 'pattern' ? '1-5-9-6' : lockType === 'pin' ? '••••' : t('common.none')}
                    autoComplete="off"
                    className="text-start"
                    leading={
                      <div className="flex shrink-0 rounded-md border border-glass-border bg-sunken/60 p-0.5" role="radiogroup" aria-label={t('intake.lockType')}>
                        {(['none', 'pin', 'pattern'] as const).map((k) => (
                          <button
                            key={k}
                            type="button"
                            role="radio"
                            aria-checked={lockType === k}
                            onClick={() => setLockType(k)}
                            className={cn('relative h-7 rounded-sm px-2.5 text-xs transition-colors', lockType === k ? 'text-fg' : 'text-fg-3 hover:text-fg')}
                          >
                            {lockType === k && <motion.span layoutId="lock-pill" className="absolute inset-0 rounded-sm bg-raised shadow-1" transition={{ duration: 0.18 }} />}
                            <span className="relative">{t(k === 'none' ? 'intake.lockNone' : k === 'pin' ? 'intake.lockPin' : 'intake.lockPattern')}</span>
                          </button>
                        ))}
                      </div>
                    }
                  />
                </Field>
              </div>
              {warrantyHit && (
                <Alert
                  tone="info"
                  title={t('warranty.inTitle')}
                  action={
                    <Button size="sm" variant="primary" loading={busy} onClick={() => void asWarrantyReturn(warrantyHit.id)}>
                      {t('warranty.asReturn')}
                    </Button>
                  }
                >
                  {t('warranty.inText', { order: warrantyHit.order_no, until: f.date(warrantyHit.warranty_until!) })}
                  {/* نفس نوع العطل اللي اتصلح قبل كده = غالبًا مرتجع ضمان حقيقي */}
                  {warrantyHit.route_id && warrantyHit.route_id === routing.routeId && (
                    <span className="mt-1 block font-semibold text-warn" data-testid="warranty-same-fault">
                      {t('warranty.sameFault')}
                    </span>
                  )}
                </Alert>
              )}
              <AnimatePresence>
                {prev.length > 0 && (
                  <Alert tone="warn" title={t('intake.seenBefore', { n: prev.length })}>
                    {prev.map((p) => (
                      <span key={p.id} className="me-3 inline-block">
                        <span className="num" dir="ltr">
                          {p.order_no}
                        </span>{' '}
                        · {f.date(p.received_at)}
                      </span>
                    ))}
                  </Alert>
                )}
              </AnimatePresence>
              <div>
                <div className="mb-1.5 text-sm font-medium text-fg-2">{t('intake.accessories')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {accList.map((it) => (
                    <span key={it.value} className="inline-flex items-center gap-0.5">
                      <ChipToggle pressed={accessories.includes(it.value)} onChange={(v) => setAccessories((c) => (v ? [...c, it.value] : c.filter((x) => x !== it.value)))}>
                        {listLabel('accessories', it.value)}
                      </ChipToggle>
                      <ChipRemove list="accessories" item={it} />
                    </span>
                  ))}
                  <ChipAdd list="accessories" />
                </div>
              </div>
            </div>
          </Panel>

          {/* 03 العطل والحالة */}
          <Panel>
            <PanelHeader index="03" title={t('intake.issueSec')} />
            <div className="grid gap-3 p-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Field label={t('intake.issue')} required error={errors.issue}>
                  <Textarea rows={2} value={issue} onChange={(e) => setIssue(e.target.value)} maxLength={1000} />
                </Field>
                {extras.quick_issues && presets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('extras.presets')} data-testid="intake-presets">
                    {presets.map((p) => (
                      <span key={p.id} className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIssue(p.issue);
                          if (p.est_cost != null) setEstimate(formatPounds(p.est_cost));
                        }}
                        className="h-7 rounded-sm border border-accent/50 px-2.5 text-xs font-medium text-fg transition-[border-color,transform] active:scale-95 hover:border-accent"
                      >
                        {p.label}
                        {p.est_cost != null && <span className="num ms-1.5 text-fg-3">{f.money(p.est_cost)}</span>}
                      </button>
                      <ChipRemove
                        label={p.label}
                        onRemove={async () => {
                          const { error } = await supabase.from('issue_presets').update({ deleted_at: new Date().toISOString() }).eq('id', p.id);
                          if (error) return false;
                          setPresets((c) => c.filter((x) => x.id !== p.id));
                          return true;
                        }}
                      />
                      </span>
                    ))}

                  </div>
                )}
                {/* الأعطال السريعة: قايمة من القوايم (تضيف وتشيل من هنا) */}
                <div className="flex flex-wrap items-center gap-1.5" data-testid="quick-issues">
                  {issueList.map((it) => {
                    const label = listLabel('issues', it.value);
                    return (
                      <span key={it.value} className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setIssue((c) => (c.includes(label) ? c : c ? `${c}${t('common.sep')}${label}` : label))}
                          className="h-6 rounded-sm border border-dashed border-line-strong px-2 text-xs text-fg-2 transition-[border-color,color,transform] active:scale-95 hover:border-accent hover:text-accent"
                        >
                          + {label}
                        </button>
                        <ChipRemove list="issues" item={it} />
                      </span>
                    );
                  })}
                  <ChipAdd list="issues" placeholder={t('lists.addIssue')} />
                </div>
              </div>
              <div className="sm:col-span-2">
                <IntakeHints
                  brand={brand}
                  model={model}
                  onApply={(v) => {
                    setIssue(v.issue);
                    if (v.cost != null) setEstimate(formatPounds(v.cost));
                  }}
                />
              </div>
              <RoutingFields issue={issue} brand={brand} value={routing} onChange={setRouting} />
              <div>
                <ConditionChips value={condition} onPick={setCondition} />
                <Field label={t('intake.condition')} hint={t('intake.conditionHint')}>
                <Textarea rows={2} value={condition} onChange={(e) => setCondition(e.target.value)} />
              </Field>
              </div>
              {/* الميعاد قبل التكلفة: Enter في آخر خانة (التكلفة) بيحفظ الاستلام */}
              <Field label={t('print.pickup')} hint={t('intake.pickupHint')} error={errors.pickup}>
                <DateInput
                  value={pickup}
                  onChange={(v) => {
                    setPickup(v);
                    // غلط الميعاد القديم يختفي أول ما التاريخ يتغيّر (من النتيجة بالذات كان بيفضل أحمر على تاريخ سليم)
                    if (errors.pickup) setErrors(({ pickup: _old, ...rest }) => rest);
                  }}
                  className="text-start"
                  data-testid="intake-pickup"
                />
              </Field>
              <Field label={t('intake.estimate')} error={errors.estimate} hint={t('intake.estimateHint')}>
                <Input dir="ltr" inputMode="decimal" mono value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="0" suffix={cur} className="text-start text-md" />
              </Field>
            </div>
          </Panel>

 {/* 04 الفحص السريع */}
          <Panel>
            <PanelHeader index="04" title={t('checks.title')} actions={<span className="text-2xs text-fg-3">{t('common.optional')}</span>} />
            <div className="p-4">
              <QuickCheck value={check} onChange={setCheck} items={checkTemplate} />
            </div>
          </Panel>

          {/* 05 الصور */}
          <Panel>
            <PanelHeader index="05" title={t('intake.photos')} actions={<span className="num text-xs text-fg-3">{photos.length}/{MAX_PHOTOS}</span>} />
            <div className="p-4">
              <PhotoDrop
                photos={photos}
                onAdd={addPhotos}
                onRemove={(i) =>
                  setPhotos((c) => {
                    URL.revokeObjectURL(c[i].url);
                    return c.filter((_, j) => j !== i);
                  })
                }
              />
            </div>
          </Panel>

          {/* 06 توقيع العميل */}
          <Panel>
            <PanelHeader index="06" title={t('signature.title')} />
            <div className="p-4">
              <p className="mb-2 text-xs text-fg-3">{t('signature.text')}</p>
              <ProofPicker
                ref={picker}
                event="intake"
                deviceId={plannedId}
                caps={proofCaps}
                value={proof}
                onChange={(v) => {
                  setProof(v);
                  if (errors.signature) setErrors(({ signature: _old, ...rest }) => rest);
                }}
                onProof={(v) => void submit(v)}
              />
              {errors.signature && (
                <p className="mt-1 text-xs text-danger" role="alert">
                  {errors.signature}
                </p>
              )}
            </div>
          </Panel>
        </div>

        {/* الملخص */}
        <aside className="lg:sticky lg:top-[72px]">
          <Panel elevated glow className="overflow-hidden">
            <div className="border-b border-glass-border px-4 py-3">
              <div className="readout-label">{t('intake.orderNo')}</div>
              <div className="num mt-0.5 text-lg text-fg-3" dir="ltr">
                {new Date().getFullYear()}-····
              </div>
              <div className="text-2xs text-fg-3">{t('intake.orderAuto')}</div>
            </div>
            <dl className="divide-y divide-glass-border text-sm">
              <SummaryRow label={t('intake.customer')} value={lookup.state === 'found' ? lookup.customer.name : custName || null} />
              <SummaryRow label={t('intake.phone')} value={normPhone} mono />
              <SummaryRow label={t('intake.device')} value={[brand, model].filter(Boolean).join(' ') || null} />
              <SummaryRow label="IMEI" value={imeiClean || null} mono warn={!!imeiClean && !imeiOk} />
              <SummaryRow label={t('intake.accessories')} value={accessories.length ? accessories.map((a) => listLabel('accessories', a)).join(t('common.sep')) : null} />
              <SummaryRow label={t('intake.sumLock')} value={t(`intake.lockKind.${lockType}`)} />
              <SummaryRow label={t('intake.photos')} value={t('intake.sumPhotos', { n: photos.length, max: MAX_PHOTOS })} />
            </dl>
            <div className="border-t border-glass-border px-4 py-3">
              <div className="readout-label">{t('intake.estimate')}</div>
              <div className={cn('num mt-1 text-xl', estMinor != null ? 'text-glow text-fg' : 'text-fg-3')}>
                {estMinor != null ? f.money(estMinor) : t('common.none')} <span className="font-sans text-sm text-fg-3">{cur}</span>
              </div>
            </div>
            <div className="flex flex-col gap-2 border-t border-glass-border p-4">
              {formError && (
                <div key={`e${attempt}`}>
                  <Alert tone="danger">{formError}</Alert>
                </div>
              )}
              {errCount > 0 && (
                <div key={`w${attempt}`}>
                  <Alert tone="warn">{t('intake.fix', { n: errCount })}</Alert>
                </div>
              )}
              <Button type="submit" variant="primary" size="lg" loading={busy} disabled={proofBlocked} className="w-full justify-center" shortcut="Ctrl+Enter" tip={t('intake.save')}>
                {t('intake.save')}
              </Button>
              <Button variant="ghost" size="sm" className="w-full justify-center" onClick={() => navigate('/')}>
                {t('common.cancel')}
              </Button>
            </div>
          </Panel>
        </aside>
      </div>

      <Dialog
        open={!!saved}
        onOpenChange={(v) => !v && reset()}
        title={t('intake.saved')}
        description={t(saved?.partial || saved?.firstKept ? 'intake.savedCheck' : 'intake.savedText')}
        footer={
          <>
            <Button variant="ghost" onClick={reset}>
              {t('intake.another')}
            </Button>
            <Button variant="primary" onClick={() => saved && navigate(`/devices/${saved.id}`)}>
              {t('intake.open')}
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-3">
          <motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 16 }}>
            <CheckCircle2 className="size-9 text-ok drop-shadow-[0_0_10px_var(--ok)]" aria-hidden />
          </motion.span>
          <div>
            <div className="readout-label">{t('intake.orderNo')}</div>
            {saved?.orderNo ? (
              <div className="num text-glow text-2xl text-fg" dir="ltr">
                {saved.orderNo}
              </div>
            ) : (
              <div>
                <div className="text-lg font-semibold text-warn">{t('sync.tempOrder')}</div>
                <div className="text-2xs text-fg-3">{t('sync.tempOrderHint')}</div>
              </div>
            )}
          </div>
        </div>
        {/* طباعة وإرسال: الحراري، والورقي، والاستيكر، والـ QR، وواتساب، في نفس الشاشة */}
        {saved?.firstKept && (
          <Alert tone="warn" className="mt-4">
            {t('intake.firstKept')}
          </Alert>
        )}
        {saved?.partial && (
          <Alert tone="warn" className="mt-4">
            {t('intake.partial')}
          </Alert>
        )}
        {saved?.orderNo && <PrintSendPanel deviceId={saved.id} autoRun={!saved.partial && !saved.firstKept} className="mt-4" />}
        {/* C1: صور الاستلام من موبايل الفني بالـ QR */}
        {saved?.orderNo && (
          <div className="mt-3 flex justify-end">
            <PhoneUploadQR deviceId={saved.id} onPhotos={noop} />
          </div>
        )}
      </Dialog>
    </form>
  );
}

function SummaryRow({ label, value, mono, warn }: { label: string; value: string | null; mono?: boolean; warn?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-2">
      <dt className="shrink-0 text-xs text-fg-3">{label}</dt>
      {/* القيمة بتتغير مع كل حرف: دخول بس من غير انتظار خروج القديمة (mode="wait" كان ممكن يعلّق) */}
      <motion.dd
          key={value ?? '-'}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.14 }}
          className={cn('min-w-0 truncate text-end', value ? 'text-fg' : 'text-fg-3', mono && 'num', warn && 'text-warn')}
          dir={mono ? 'ltr' : undefined}
        >
          {value || t('common.none')}
        </motion.dd>
    </div>
  );
}

function PhotoDrop({ photos, onAdd, onRemove }: { photos: { url: string }[]; onAdd: (f: File[]) => void; onRemove: (i: number) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = photos.length >= MAX_PHOTOS;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      <AnimatePresence initial={false}>
        {photos.map((p, i) => (
          <motion.div key={p.url} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="group relative aspect-square overflow-hidden rounded-md border border-glass-border bg-sunken">
            <img src={p.url} alt={t('intake.photoN', { n: i + 1 })} className="size-full object-cover" />
            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label={t('intake.photoRemove', { n: i + 1 })}
              className="absolute end-1 top-1 grid size-6 place-items-center rounded-sm bg-[rgb(0_0_0/0.6)] text-white opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
            >
              <Trash2 className="size-3.5" />
            </button>
            <span className="num absolute bottom-1 start-1 rounded-xs bg-[rgb(0_0_0/0.55)] px-1 text-2xs text-white">{i + 1}</span>
          </motion.div>
        ))}
      </AnimatePresence>
      {!full && (
        <button
          type="button"
          onClick={() => ref.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onAdd(Array.from(e.dataTransfer.files));
          }}
          className={cn(
            'flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs transition-colors',
            over ? 'border-accent bg-accent-soft text-accent' : 'border-line-strong text-fg-3 hover:border-accent hover:text-accent',
            photos.length === 0 && 'col-span-3 aspect-auto h-28 flex-row gap-3 text-sm sm:col-span-6',
          )}
        >
          {photos.length === 0 ? <LineIcon name="scan" size={44} /> : <ImagePlus className="size-5" aria-hidden />}
          {photos.length === 0 ? t('intake.photosEmpty') : t('intake.photoAdd')}
        </button>
      )}
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        capture="environment"
        hidden
        onChange={(e) => {
          onAdd(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** الحالة الشكلية الجاهزة (من القوايم): دوسة بتضيف البند للخانة */
function ConditionChips({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const { t } = useTranslation();
  const label = useListLabel();
  const { items } = useShopList('conditions');
  if (!items.length) return null;
  const parts = value.split(/[\u060C,]\s*/).map((x) => x.trim()).filter(Boolean);
  return (
    <div className="mb-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t('lists.names.conditions')} data-testid="condition-chips">
      {items.map((i) => {
        const l = label('conditions', i.value);
        const on = parts.includes(l);
        return (
          <span key={i.value} className="inline-flex items-center gap-0.5">
            <ChipToggle pressed={on} onChange={(v) => onPick((v ? [...parts, l] : parts.filter((x) => x !== l)).join(t('common.sep')))}>
              {l}
            </ChipToggle>
            <ChipRemove list="conditions" item={i} />
          </span>
        );
      })}
      <ChipAdd list="conditions" />
    </div>
  );
}
