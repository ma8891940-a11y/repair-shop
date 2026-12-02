import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { useSearchParams } from 'react-router';
import { SelectMenu } from '../../ui/SelectMenu';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useBranch } from '../../app/branch';
import { usePerms } from '../../app/perms';
import { useLoad, must } from '../../app/useLoad';
import { supabase } from '../../lib/supabase';
import { errorMessage } from '../../lib/errors';
import { toLatinDigits } from '../../lib/digits';
import { defaultBlocks, move, normalizeBlocks, PRINTER_PRESETS, type Block, type PrinterKind, type TemplateDoc } from '../../lib/printTemplate';
import { VOUCHER_SOURCES } from '../../lib/ledger';
import { Panel, PanelHeader } from '../../ui/Panel';
import { Button } from '../../ui/Button';
import { Field, Input, Select } from '../../ui/Field';
import { Alert, EmptyState } from '../../ui/Feedback';
import { useToast } from '../../ui/Toast';
import { cn } from '../../ui/cn';
import { paperSize, templateError, type PrintDoc, type PrintLayout } from '../../lib/printLayout';
import { StickerDesigner } from './StickerDesigner';
import { BackgroundPicker } from './BackgroundPicker';
import { SAMPLE_ID } from '../../app/print/sample';

interface PrinterRow {
  id: string;
  branch_id: string | null;
  name: string;
  kind: PrinterKind;
  model: string | null;
  width_mm: number;
  height_mm: number | null;
  margin_mm: number;
  /** 50.7ج: إزاحة الطابعة بالمللي (فاضي = صفر) */
  offset_x: number | null;
  offset_y: number | null;
}
interface TplRow {
  id: string;
  doc: PrintDoc;
  branch_id: string | null;
  printer_id: string | null;
  name: string;
  mode: string;
  blocks: unknown;
  layout: unknown;
  is_default: boolean;
}
// 50.8: ستيكر الجهاز أول واحد (أكتر حاجة بتتطبع)
const DOCS: PrintDoc[] = ['sticker', 'receipt', 'receipt-a4', 'invoice', 'statement', 'voucher', 'sale', 'barcode'];

/** RLS بيتجاهل التعديل الممنوع من غير خطأ (صفر صفوف) */
const denied = (rows: unknown[] | null) => (rows?.length ? null : new Error('E_FORBIDDEN'));

/**
 * U5: الإعدادات ← الطابعات: ملفات الطابعات (بقوالب جاهزة لأشهر الموديلات) ومصمم الطباعة لكل نوع ورقة.
 * المتصفح ما بيعرضش الطابعات المتوصلة: الملف بيحدد المقاس والهوامش، والطباعة بتفتح نافذة الطباعة على المقاس الصح.
 */
export function PrintersTab() {
  const { t } = useTranslation();
  const toast = useToast();
  const br = useBranch();
  // 50.1: اللي مش معاه كل الفروع: قوالب وطابعات فروعه بس (نفس القاعدة في can_edit_print)
  const wide = br.all.length > 0 && br.all.every((b) => br.mine.some((m) => m.id === b.id));
  const mayEdit = (branch: string | null) => (branch ? br.mine.some((m) => m.id === branch) : wide);
  const { data, reload } = useLoad(async () => {
    const [p, tp, dev, cash, ent, sale, bc] = await Promise.all([
      supabase.from('printers').select('id, branch_id, name, kind, model, width_mm, height_mm, margin_mm, offset_x, offset_y').is('deleted_at', null).order('created_at'),
      supabase.from('print_templates').select('id, doc, branch_id, printer_id, name, mode, blocks, layout, is_default').is('deleted_at', null).order('created_at'),
      supabase.from('devices').select('id').is('deleted_at', null).order('created_at', { ascending: false }).limit(1),
      // كشف الحساب: المعاينة على أول خزنة
      supabase.from('accounts').select('id').eq('kind', 'cash').is('deleted_at', null).order('created_at').limit(1),
      // السند: المعاينة على آخر قيد ليه سند
      supabase.from('journal_entries').select('id').in('source_type', VOUCHER_SOURCES).order('created_at', { ascending: false }).limit(1),
      // فاتورة البيع: المعاينة على آخر بيع
      supabase.from('journal_entries').select('id').eq('source_type', 'sale').order('created_at', { ascending: false }).limit(1),
      // ملصق الباركود: المعاينة على آخر صنف ليه باركود
      supabase.from('items').select('id').not('barcode', 'is', null).is('deleted_at', null).order('created_at', { ascending: false }).limit(1),
    ]);
    return {
      printers: must(p) as PrinterRow[],
      templates: must(tp) as TplRow[],
      lastDevice: ((dev.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
      cashbox: ((cash.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
      lastVoucher: ((ent.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
      lastSale: ((sale.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
      lastBarcode: ((bc.data ?? [])[0] as { id: string } | undefined)?.id ?? null,
    };
  }, []);
  const [preset, setPreset] = useState(0);
  // ضغطتين ورا بعض (أو لمستين على الموبايل) كانوا بيضيفوا طابعتين: طلب واحد بس لحد ما يخلص
  const [adding, setAdding] = useState(false);
  const addLock = useRef(false);
  async function addPrinter() {
    if (addLock.current) return;
    addLock.current = true;
    setAdding(true);
    try {
      await insertPrinter();
    } finally {
      addLock.current = false;
      setAdding(false);
    }
  }
  async function insertPrinter() {
    const p = PRINTER_PRESETS[preset];
    const { error } = await supabase.from('printers').insert({ id: crypto.randomUUID(), shop_id: crypto.randomUUID(), branch_id: wide ? null : br.working?.id, name: p.model, kind: p.kind, model: p.model, width_mm: p.width_mm, height_mm: p.height_mm, margin_mm: p.margin_mm });
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    reload();
  }
  // الإزاحة: من -10 لـ 10 مللي بعلامة عشرية واحدة (نفس قيد القاعدة)، والغلط رسالة والخانة بترجع للمحفوظ
  function saveOffset(x: PrinterRow, key: 'offset_x' | 'offset_y', e: FocusEvent<HTMLInputElement>) {
    // الكيبورد العربي: "١٫٥" = 1.5 (الأرقام والعلامة العشرية العربي)
    const raw = toLatinDigits(e.target.value).replace(/[,\u066B]/, '.').trim();
    const v = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(v) || Math.abs(v) > 10 || Math.round(v * 10) / 10 !== v) {
      e.target.value = String(Number(x[key] ?? 0));
      return toast({ tone: 'danger', title: t('printers.offset.bad') });
    }
    if (v !== Number(x[key] ?? 0)) void updPrinter(x, { [key]: v });
  }
  async function updPrinter(x: PrinterRow, patch: Partial<PrinterRow>) {
    const { data: done, error: e } = await supabase.from('printers').update(patch).eq('id', x.id).select('id');
    const error = e ?? denied(done);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    reload();
  }
  return (
    <div className="flex flex-col gap-4" data-testid="printers-settings">
      <Panel>
        <PanelHeader title={t('printers.title')} />
        <div className="flex flex-col gap-3 p-4">
          <p className="text-xs text-fg-3">{t('printers.hint')}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('printers.preset')}>
              <Select value={preset} onChange={(e) => setPreset(Number(e.target.value))} data-testid="printer-preset">
                {PRINTER_PRESETS.map((p, i) => (
                  <option key={p.model} value={i}>
                    {p.model} · {t(`printers.kinds.${p.kind}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button icon={<Plus className="size-4" />} needsNet loading={adding} onClick={() => void addPrinter()} className="mb-5" data-testid="printer-add">
              {t('printers.add')}
            </Button>
          </div>
          {!data?.printers.length ? (
            <EmptyState line="chip" title={t('printers.none')} />
          ) : (
            <ul className="flex flex-col divide-y divide-glass-border rounded-md border border-glass-border">
              {data.printers.map((x) => (
                <li key={x.id}>
                  <fieldset disabled={!mayEdit(x.branch_id)} className="m-0 grid min-w-0 border-0 grid-cols-2 items-end gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto_80px_80px_80px_auto] disabled:opacity-60" data-testid="printer-row">
                  <Input defaultValue={x.name} onBlur={(e) => e.target.value.trim() && e.target.value !== x.name && void updPrinter(x, { name: e.target.value.trim() })} aria-label={t('printers.name')} maxLength={60} dir="auto" />
                  <span className="text-2xs text-fg-3">{t(`printers.kinds.${x.kind}`)}</span>
                  <Input mono inputMode="numeric" defaultValue={x.width_mm} onBlur={(e) => Number(e.target.value) !== x.width_mm && void updPrinter(x, { width_mm: Number(e.target.value) })} aria-label={t('printers.width')} suffix="mm" />
                  <Input mono inputMode="numeric" defaultValue={x.height_mm ?? ''} onBlur={(e) => void updPrinter(x, { height_mm: e.target.value ? Number(e.target.value) : null })} aria-label={t('printers.height')} placeholder={t('printers.auto')} suffix="mm" />
                  <Input mono inputMode="numeric" defaultValue={x.margin_mm} onBlur={(e) => Number(e.target.value) !== x.margin_mm && void updPrinter(x, { margin_mm: Number(e.target.value) })} aria-label={t('printers.margin')} suffix="mm" />
                  <button type="button" onClick={() => void updPrinter(x, { deleted_at: new Date().toISOString() } as Partial<PrinterRow>)} className="mb-1 grid size-8 place-items-center rounded-md text-fg-3 hover:text-danger" aria-label={t('printers.remove', { name: x.name })}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                  {/* 50.7ج: الإزاحة بالمللي، والطباعة التجريبية بخطوط إرشاد بمقاس الطابعة دي */}
                  <div className="col-span-full flex flex-wrap items-end gap-2">
                    <Field label={t('printers.offset.x')}>
                      <Input mono inputMode="decimal" dir="ltr" defaultValue={Number(x.offset_x ?? 0)} onBlur={(e) => saveOffset(x, 'offset_x', e)} className="w-24" suffix="mm" data-testid="printer-offset-x" />
                    </Field>
                    <Field label={t('printers.offset.y')}>
                      <Input mono inputMode="decimal" dir="ltr" defaultValue={Number(x.offset_y ?? 0)} onBlur={(e) => saveOffset(x, 'offset_y', e)} className="w-24" suffix="mm" data-testid="printer-offset-y" />
                    </Field>
                    <a href={`#/print/test/${x.kind === 'label' ? 'sticker' : x.kind.startsWith('thermal') ? 'receipt' : 'receipt-a4'}?printer=${x.id}`} target="_blank" rel="noopener noreferrer" className="mb-0.5 inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-fg-2 hover:border-accent" aria-label={`${t('printers.offset.test')}: ${x.name}`} data-testid="printer-test">
                      <Printer className="size-4" aria-hidden /> {t('printers.offset.test')}
                    </a>
                    <span className="mb-2 text-2xs text-fg-3">{t('printers.offset.hint')}</span>
                  </div>
                  </fieldset>
                </li>
              ))}
            </ul>
          )}
          <Alert tone="info">{t('printers.direct')}</Alert>
        </div>
      </Panel>
      {data && br.ready && <Designer printers={data.printers} templates={data.templates} lastDevice={data.lastDevice} cashbox={data.cashbox} lastVoucher={data.lastVoucher} lastSale={data.lastSale} lastBarcode={data.lastBarcode} branches={br.all.length > 1 ? (wide ? br.all : br.mine) : []} wide={wide} onSaved={reload} />}
    </div>
  );
}

function Designer({ printers, templates, lastDevice, cashbox, lastVoucher, lastSale, lastBarcode, branches, wide, onSaved }: { printers: PrinterRow[]; templates: TplRow[]; lastDevice: string | null; cashbox: string | null; lastVoucher: string | null; lastSale: string | null; lastBarcode: string | null; branches: { id: string; name: string }[]; wide: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  // كشف الحساب والسند ليهم صفحة طباعة لصاحب صلاحية الوضع المالي بس
  const finance = usePerms().grant('finance');
  // ?doc=sticker: الفتح على نوع معيّن (من الإعدادات ← الطباعة)
  const [params] = useSearchParams();
  const [doc, setDoc] = useState<PrintDoc>(() => (DOCS as string[]).includes(params.get('doc') ?? '') ? (params.get('doc') as PrintDoc) : 'receipt');
  // الستيكر قالب حر (StickerDesigner)، والباقي خانات بالترتيب
  const flow = doc !== 'sticker';
  const fdoc = doc as TemplateDoc;
  const [branch, setBranch] = useState<string>(wide ? '' : (branches[0]?.id ?? ''));
  const current = templates.find((x) => x.doc === doc && x.is_default && (x.branch_id ?? '') === branch) ?? null;
  const [blocks, setBlocks] = useState<Block[]>(() => (!flow ? [] : current ? normalizeBlocks(fdoc, current.blocks) : defaultBlocks(fdoc)));
  const [printer, setPrinter] = useState<string>(current?.printer_id ?? '');
  // 50.7أ: مقاس الورقة للقالب (فاضي = من الطابعة، وإلا مقاس المستند المعتاد)
  const [paper, setPaper] = useState(() => paperState(current?.layout));
  // 50.7ب: صورة التصميم (لو فيه)
  const [bg, setBg] = useState(() => (current?.layout as PrintLayout | undefined)?.bg ?? null);
  const [err, setErr] = useState<string | null>(null);
  // الرسالة بتختفي أول ما المقاس يتعدّل (مش لحد الحفظ الجاي)
  useEffect(() => setErr(null), [paper, bg]);
  const [drag, setDrag] = useState<number | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    setBlocks(!flow ? [] : current ? normalizeBlocks(fdoc, current.blocks) : defaultBlocks(fdoc));
    setPrinter(current?.printer_id ?? '');
    setPaper(paperState(current?.layout));
    setBg((current?.layout as PrintLayout | undefined)?.bg ?? null);
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, branch, current?.id]);
  // القالب كله (الخلفية واللغة المحفوظين زي ما هم)، والمقاس الجديد أو من غيره
  const layout = useMemo((): PrintLayout => {
    const rest = { ...((current?.layout ?? {}) as PrintLayout) };
    delete rest.paper;
    delete rest.bg;
    const p = paper.kind === 'custom' ? { kind: 'custom' as const, w: num(paper.w), h: paper.h.trim() === '' ? null : num(paper.h) } : paper.kind ? { kind: paper.kind } : null;
    return { ...rest, ...(p ? { paper: p } : {}), ...(bg ? { bg } : {}) };
  }, [current?.layout, paper, bg]);
  // المعاينة الحية: القالب اللي بيتعدّل بيتحفظ مؤقتًا في الجلسة، والإطار بيقراه
  useEffect(() => {
    // الستيكر معاينته جوه StickerDesigner نفسه (مش إطار)
    if (!flow) return;
    try {
      sessionStorage.setItem(`tpl-preview:${doc}`, JSON.stringify({ blocks, layout }));
    } catch {
      /* مفيش تخزين: المعاينة بالقالب المحفوظ */
    }
    const tm = setTimeout(() => setV((x) => x + 1), 250);
    return () => clearTimeout(tm);
  }, [blocks, layout, doc, flow]);
  const pr = printers.find((x) => x.id === printer);
  const chosen = layout.paper ? paperSize(layout.paper) : null;
  const widthMm = chosen?.w ?? pr?.width_mm ?? (doc === 'receipt' ? 76 : doc === 'barcode' ? 50 : 210);
  const upd = (i: number, p: Partial<Block>) => setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...p } : b)));
  // ضغطتين ورا بعض: طلب واحد بس (الـ ref قبل ما الزرار يتقفل في الرسم)
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const once = (fn: () => Promise<unknown>) => async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  async function save() {
    // نفس فحص السيرفر قبل الحفظ (مقاس بره الحدود أو بكسر = رسالة ومن غير حفظ)
    const e0 = templateError(doc, 'flow', blocks, layout);
    if (e0) return setErr(t(`printers.err.${e0 === 'paper' || e0 === 'bgsize' ? e0 : 'other'}`));
    setErr(null);
    const row = { doc, branch_id: branch || null, printer_id: printer || null, name: t(`printers.docs.${doc}`), blocks, layout, is_default: true };
    const { data: done, error: e } = current
      ? await supabase.from('print_templates').update(row).eq('id', current.id).select('id')
      : await supabase.from('print_templates').insert({ id: crypto.randomUUID(), shop_id: crypto.randomUUID(), ...row }).select('id');
    const error = e ?? denied(done);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    toast({ tone: 'ok', title: t('printers.saved') });
    onSaved();
  }
  async function reset() {
    if (current) {
      const { data: done, error: e } = await supabase.from('print_templates').update({ deleted_at: new Date().toISOString(), is_default: false }).eq('id', current.id).select('id');
      const error = e ?? denied(done);
      if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    }
    setBlocks(defaultBlocks(fdoc));
    setPaper(paperState(null));
    setBg(null);
    setErr(null);
    toast({ tone: 'ok', title: t('printers.resetDone') });
    onSaved();
  }
  // الورقة اللي بتتعاين وبتتطبع تجربة: آخر جهاز (أو سند أو بيع أو صنف)، وكشف الحساب على أول خزنة.
  // 50.7د: من غيرهم بيانات تجريبية ثابتة (sample)، فالمعاينة شغالة من أول يوم. الكشف والسند لصاحب صلاحية الوضع المالي بس (صفحتهم)
  const S = SAMPLE_ID;
  const sample =
    doc === 'statement'
      ? finance
        ? `print/statement/cashbox/${cashbox ?? S}`
        : null
      : doc === 'voucher'
        ? finance
          ? `print/voucher/${lastVoucher ?? S}`
          : null
        : doc === 'sale'
          ? `print/sale/${lastSale ?? S}`
          : doc === 'barcode'
            ? `print/barcode/${lastBarcode ?? S}`
            : `print/${doc}/${lastDevice ?? S}`;
  // الملصق: المقاس من الطابعة اللي متختارة دلوقتي (حتى قبل الحفظ)
  const previewUrl = useMemo(
    () => (sample ? `${window.location.pathname}#/${sample}?preview=1&embed=1&v=${v}${doc === 'barcode' ? `&printer=${printer}` : ''}` : null),
    [sample, v, doc, printer],
  );
  return (
    <Panel data-testid="print-designer">
      <PanelHeader title={t('printers.designer')} />
      <div className={cn('grid grid-cols-1 gap-4 p-4', flow && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label={t('printers.doc')}>
              <Select value={doc} onChange={(e) => setDoc(e.target.value as PrintDoc)} data-testid="tpl-doc">
                {DOCS.map((d) => (
                  <option key={d} value={d}>
                    {t(`printers.docs.${d}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('printers.printer')}>
              <Select value={printer} onChange={(e) => setPrinter(e.target.value)} data-testid="tpl-printer">
                <option value="">{t('printers.defaultSize')}</option>
                {printers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
            {flow && (
              <Field label={t('printers.paper.label')}>
                <Select value={paper.kind} onChange={(e) => setPaper((p) => ({ ...p, kind: e.target.value as PaperKind }))} data-testid="tpl-paper">
                  <option value="">{t('printers.paper.fromPrinter')}</option>
                  {(fdoc === 'receipt' ? (['58', '80', 'custom'] as const) : fdoc === 'barcode' ? (['40x30', 'custom'] as const) : (['a4', 'custom'] as const)).map((k) => (
                    <option key={k} value={k}>
                      {t(`printers.paper.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {branches.length > 0 && (
              <Field label={t('printers.forBranch')}>
                <Select value={branch} onChange={(e) => setBranch(e.target.value)} data-testid="tpl-branch">
                  {wide && <option value="">{t('printers.allBranches')}</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {flow && paper.kind === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('printers.paper.w')}>
                <Input type="number" inputMode="numeric" mono dir="ltr" value={paper.w} onChange={(e) => setPaper((p) => ({ ...p, w: e.target.value }))} data-testid="tpl-paper-w" />
              </Field>
              <Field label={t('printers.paper.h')}>
                <Input type="number" inputMode="numeric" mono dir="ltr" value={paper.h} placeholder={t('printers.auto')} onChange={(e) => setPaper((p) => ({ ...p, h: e.target.value }))} data-testid="tpl-paper-h" />
              </Field>
            </div>
          )}
          {flow && fdoc !== 'barcode' && (chosen?.h || bg) && (
            <BackgroundPicker key={`${doc}-${branch}`} paper={chosen?.h ? { w: chosen.w, h: chosen.h } : null} bg={bg} onChange={setBg} />
          )}
          {flow && pr && chosen && pr.width_mm !== chosen.w && (
            <div data-testid="tpl-paper-mismatch">
              <Alert tone="info">{t('printers.paper.mismatch', { printer: pr.width_mm, paper: chosen.w })}</Alert>
            </div>
          )}
          {flow && err && (
            <div data-testid="tpl-error">
              <Alert tone="danger">{err}</Alert>
            </div>
          )}
          {!flow ? (
            <StickerDesigner key={branch} current={current} branch={branch} printer={printer} onSaved={onSaved} />
          ) : (
          <>
          <ul className="flex flex-col gap-1" aria-label={t('printers.blocks')} data-testid="tpl-blocks">
            {blocks.map((b, i) => (
              <li
                key={`${b.key}-${i}`}
                draggable
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (drag != null) setBlocks((bs) => move(bs, drag, i));
                  setDrag(null);
                }}
                className={cn('flex flex-wrap items-center gap-1.5 rounded-md border border-glass-border px-2 py-1 text-sm', !b.show && 'opacity-50', drag === i && 'border-accent')}
                data-testid="tpl-block"
                data-key={b.key}
              >
                <GripVertical className="size-4 cursor-grab text-fg-3" aria-hidden />
                <span className="min-w-0 flex-1 basis-[40%] truncate text-fg">{t(`printers.b.${b.key}`)}</span>
                {b.key === 'text' && <Input value={b.text ?? ''} onChange={(e) => upd(i, { text: e.target.value })} maxLength={300} className="h-7 w-40" aria-label={t('printers.b.text')} />}
                <SelectMenu value={b.size} onChange={(e) => upd(i, { size: e.target.value as Block['size'] })} aria-label={t('printers.size')} className="h-7 rounded border border-line bg-sunken/60 pe-7 ps-2 text-2xs">
                  {(['sm', 'md', 'lg'] as const).map((z) => (
                    <option key={z} value={z}>
                      {t(`printers.sizes.${z}`)}
                    </option>
                  ))}
                </SelectMenu>
                <SelectMenu value={b.align} onChange={(e) => upd(i, { align: e.target.value as Block['align'] })} aria-label={t('printers.align')} className="h-7 rounded border border-line bg-sunken/60 pe-7 ps-2 text-2xs">
                  {(['start', 'center', 'end'] as const).map((z) => (
                    <option key={z} value={z}>
                      {t(`printers.aligns.${z}`)}
                    </option>
                  ))}
                </SelectMenu>
                <button type="button" onClick={() => upd(i, { bold: !b.bold })} aria-pressed={b.bold} className={cn('h-7 rounded px-1.5 text-2xs font-bold', b.bold ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={t('printers.bold')}>
                  B
                </button>
                <button type="button" onClick={() => upd(i, { show: !b.show })} aria-pressed={b.show} className="grid size-7 place-items-center rounded text-fg-3 hover:text-fg" aria-label={`${b.show ? t('printers.hide') : t('printers.show')} ${t(`printers.b.${b.key}`)}`} data-testid="tpl-toggle">
                  {b.show ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
                </button>
                <button type="button" onClick={() => setBlocks((bs) => move(bs, i, i - 1))} disabled={i === 0} className="grid size-7 place-items-center rounded text-fg-3 hover:text-fg disabled:opacity-30" aria-label={t('printers.up')}>
                  <ArrowUp className="size-3.5" aria-hidden />
                </button>
                <button type="button" onClick={() => setBlocks((bs) => move(bs, i, i + 1))} disabled={i === blocks.length - 1} className="grid size-7 place-items-center rounded text-fg-3 hover:text-fg disabled:opacity-30" aria-label={t('printers.down')}>
                  <ArrowDown className="size-3.5" aria-hidden />
                </button>
                {b.key === 'text' && (
                  <button type="button" onClick={() => setBlocks((bs) => bs.filter((_, j) => j !== i))} className="grid size-7 place-items-center rounded text-fg-3 hover:text-danger" aria-label={t('printers.removeText')}>
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setBlocks((bs) => [...bs, { key: 'text', show: true, size: 'md', align: 'start', bold: false, text: '' }])} data-testid="tpl-add-text">
              {t('printers.addText')}
            </Button>
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} needsNet disabled={busy} onClick={once(reset)} data-testid="tpl-reset">
              {t('printers.reset')}
            </Button>
            <Button size="sm" variant="primary" needsNet disabled={busy} onClick={once(save)} data-testid="tpl-save">
              {t('printers.save')}
            </Button>
            {sample && (
              <a href={`#/${sample}?test=1`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-fg-2 hover:border-accent" data-testid="tpl-test-print">
                <Printer className="size-4" aria-hidden /> {t('printers.testPrint')}
              </a>
            )}
          </div>
          </>
          )}
        </div>
        {flow && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="readout-label">{t('printers.preview', { w: widthMm })}</div>
          {previewUrl ? (
            <div className="overflow-auto rounded-md border border-glass-border bg-white p-2">
              <iframe title={t('printers.preview', { w: widthMm })} src={previewUrl} style={{ width: `${widthMm + 10}mm`, height: '160mm', border: 0, background: 'white' }} data-testid="tpl-preview" />
            </div>
          ) : (
            <p className="text-xs text-fg-3">{t('printers.noDevice')}</p>
          )}
        </div>
        )}
      </div>
    </Panel>
  );
}

type PaperKind = '' | '40x30' | '58' | '80' | 'a4' | 'custom';
/** المقاس المحفوظ في القالب لخانات الشاشة (الأرقام نصوص عشان الكتابة) */
function paperState(layout: unknown): { kind: PaperKind; w: string; h: string } {
  const p = (layout as PrintLayout | null | undefined)?.paper;
  if (!p) return { kind: '', w: '', h: '' };
  if (p.kind === 'custom') return { kind: 'custom', w: String(p.w), h: p.h == null ? '' : String(p.h) };
  return { kind: p.kind, w: '', h: '' };
}
// فاضي أو غلط = NaN، والفحص بيرفضه قبل الحفظ
const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
