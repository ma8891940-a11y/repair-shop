import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, Printer, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useMe } from '../../app/auth';
import { supabase } from '../../lib/supabase';
import { errorMessage } from '../../lib/errors';
import { FONTS, FREE_FIELDS, MM, PT, templateError, type FreeField, type PrintLayout } from '../../lib/printLayout';
import { readPrint, stickerLayout, stickerPreset, STICKER_PRESET_KINDS, type StickerPresetKind } from '../../lib/printPlan';
import { sampleDevice } from '../../app/print/sample';
import { FreePage, fieldCaps, useBgUrl } from '../../app/print/engine';
import { pagePlan } from '../../lib/printEngine';
import { ticketMoney } from '../../lib/money';
import { useFormat } from '../../i18n/format';
import { useBranding } from '../../app/brand/branding';
import { BackgroundPicker } from './BackgroundPicker';
import { MIN_READ_PT, StickerCanvas, overlaps, sizeWarnings } from './StickerCanvas';
import { Button } from '../../ui/Button';
import { Field, Input } from '../../ui/Field';
import { SelectMenu } from '../../ui/SelectMenu';
import { Alert } from '../../ui/Feedback';
import { useToast } from '../../ui/Toast';
import { cn } from '../../ui/cn';

export interface StickerTpl {
  id: string;
  mode: string;
  layout: unknown;
}
const ERRS = ['bounds', 'number', 'pt', 'count', 'duplicate', 'paper', 'text', 'bgsize'];
const small = 'h-7 rounded border border-line bg-sunken/60 px-1 text-2xs';
// أزرار الحقل: 40px على الأقل عشان اللمس
const touch = 'grid size-10 shrink-0 place-items-center rounded-md text-sm';

/**
 * 50.8: ستيكر الجهاز في المصمم: قالب حر (كل حقل بمكانه بالمللي). البداية = شكل الاستيكر الحالي من الإعدادات ← الطباعة،
 * والحفظ بنفس فحص السيرفر (templateError). "رجّع الافتراضي" بيمسح القالب، فالستيكر بيرجع بالشكل القديم بالظبط.
 */
export function StickerDesigner({ current, branch, printer, onSaved }: { current: StickerTpl | null; branch: string; printer: string; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const { shop } = useMe();
  const start = (): PrintLayout => (current?.mode === 'free' && current.layout ? (current.layout as PrintLayout) : stickerLayout(readPrint(shop.extras).sticker));
  const [layout, setLayout] = useState<PrintLayout>(start);
  const [err, setErr] = useState<string | null>(null);
  // 50.10ب: الأرقام بالمللي (المكان والمقاس والخط والمحاذاة) في "متقدم"
  const [adv, setAdv] = useState(false);
  // 50.10ج: "تراجع" لكل تعديل (السحب، والتكبير، والأزرار، والأرقام، والأشكال الجاهزة)، آخر 30 خطوة
  const [hist, setHist] = useState<PrintLayout[]>([]);
  const record = () => setHist((h) => [...h.slice(-29), layout]);
  // الحقل المختار على المعاينة، والتكبير (ستيكر صغير = ×2 عشان اللمس)
  const [sel, setSel] = useState<number | null>(null);
  const [zoom, setZoom] = useState(() => ((layout.paper && 'w' in layout.paper ? layout.paper.w : 40) <= 60 ? 2 : 1));
  const applyPreset = (kind: StickerPresetKind) => {
    const cur = layout.paper && 'w' in layout.paper && Number.isInteger(layout.paper.w) && Number.isInteger(layout.paper.h) ? { w: layout.paper.w, h: layout.paper.h as number } : readPrint(shop.extras).sticker;
    record();
    setSel(null);
    const next = stickerPreset(kind, cur);
    setLayout(layout.bg ? { ...next, bg: layout.bg } : next);
    setErr(null);
  };
  const undo = () => {
    const prev = hist.at(-1);
    if (!prev) return;
    setHist((h) => h.slice(0, -1));
    setLayout(prev);
    setSel(null);
  };
  useEffect(() => {
    setLayout(start());
    setHist([]);
    setSel(null);
    setZoom(((((current?.layout as PrintLayout | undefined)?.paper as { w?: number } | undefined)?.w ?? 40) <= 60 ? 2 : 1));
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, branch]);

  const fields = layout.fields ?? [];
  const paper = layout.paper && 'w' in layout.paper ? layout.paper : { kind: 'custom' as const, w: 40, h: 30 };
  const setFields = (fn: (fs: FreeField[]) => FreeField[]) => setLayout((l) => ({ ...l, fields: fn(l.fields ?? []) }));
  // كل تعديل من الأزرار والأرقام نقطة تراجع، والسحب بيسجّل مرة واحدة في أوله (onBegin)
  const move = (i: number, p: Partial<FreeField>) => setFields((fs) => fs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const upd = (i: number, p: Partial<FreeField>) => {
    record();
    move(i, p);
  };
  const remove = (i: number) => {
    record();
    setSel(null);
    setFields((fs) => fs.filter((_, j) => j !== i));
  };
  // الرقم زي ما اتكتب (فاضي أو غلط = NaN، والفحص بيرفضه قبل الحفظ)
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
  const fieldName = (x: FreeField) => (x.key === 'text' && x.text ? `${t('printers.b.text')} «${x.text.slice(0, 20)}»` : t(`printers.b.${x.key}`));
  const overlapPairs = overlaps(fields);
  const tiny = sizeWarnings(fields);
  const overlapSet = new Set([...overlapPairs.flat(), ...tiny.map((x) => x.i)]);
  const free = FREE_FIELDS.sticker.filter((k) => k === 'text' || !fields.some((x) => x.key === k));
  const [adding, setAdding] = useState('');
  // ضغطتين ورا بعض: طلب واحد بس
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
    const e = templateError('sticker', 'free', [], layout);
    if (e) return setErr(t(`printers.err.${ERRS.includes(e) ? e : 'other'}`));
    setErr(null);
    const row = { doc: 'sticker', branch_id: branch || null, printer_id: printer || null, name: t('printers.docs.sticker'), mode: 'free', blocks: [], layout, is_default: true };
    const { data: done, error: er } = current
      ? await supabase.from('print_templates').update(row).eq('id', current.id).select('id')
      : await supabase.from('print_templates').insert({ id: crypto.randomUUID(), shop_id: crypto.randomUUID(), ...row }).select('id');
    const error = er ?? (done?.length ? null : new Error('E_FORBIDDEN'));
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    toast({ tone: 'ok', title: t('printers.saved') });
    onSaved();
  }
  async function reset() {
    if (current) {
      const { data: done, error: er } = await supabase.from('print_templates').update({ deleted_at: new Date().toISOString(), is_default: false }).eq('id', current.id).select('id');
      const error = er ?? (done?.length ? null : new Error('E_FORBIDDEN'));
      if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    }
    setLayout(stickerLayout(readPrint(shop.extras).sticker));
    setHist([]);
    setErr(null);
    toast({ tone: 'ok', title: t('printers.resetDone') });
    onSaved();
  }

  const bgUrl = useBgUrl(shop.id, layout.bg?.file);
  const logo = useBranding().data?.logo_thermal ?? null;
  const plan = { ...pagePlan('free', layout, null, { w: 40, h: 30, margin: 0 }, i18n.language), dx: 0, dy: 0 };
  const s = sampleDevice(t, null);
  const money = (n: number | null) => <span className="num" dir="ltr">{n == null ? '—' : f.money(n)}</span>;
  const values = {
    orderNo: <span dir="ltr">{s.d.order_no}</span>,
    customer: <bdi>{s.c.name}</bdi>,
    phone: <span dir="ltr">{s.c.phone}</span>,
    device: `${s.d.brand} ${s.d.model}`,
    issue: s.d.issue,
    imei: <span dir="ltr">{s.d.imei}</span>,
    price: money(s.money.final),
    paid: money(s.money.paid),
    remaining: money(ticketMoney(s.money.final, s.money.paid).remaining),
    date: f.date(s.d.received_at),
    shopName: shop.name,
    shopPhone: <span dir="ltr">{shop.phone}</span>,
    shopAddress: shop.address,
    logo: logo ? <img src={logo} alt={shop.name} style={{ height: '100%', width: 'auto', maxWidth: '100%', objectFit: 'contain' }} /> : null,
    warranty: shop.warranty_days > 0 ? t('print.warrantyDays', { n: shop.warranty_days }) : '',
    terms: shop.receipt_terms.split('\n').map((x) => x.trim()).filter(Boolean).join(' - '),
    // الـ QR الحقيقي بيتعمل وقت الطباعة من رمز تتبع الجهاز: هنا مكانه بس
    qr: <span style={{ display: 'grid', placeItems: 'center', height: '100%', aspectRatio: '1', border: '0.2mm solid #000', fontSize: '6pt' }}>QR</span>,
    barcode: '',
  };
  const bump = (i: number, d: number) => upd(i, { pt: Math.min(PT.max, Math.max(PT.min, Math.round(Number.isFinite(fields[i].pt) ? fields[i].pt : 8) + d)) });
  // اسم قصير ظاهر فوق كل رقم (والاسم الكامل للقارئ الصوتي)
  const mm = (short: string, label: string, value: number, on: (n: number) => void, step = 0.1) => (
    <label className="flex flex-col items-center gap-0.5 text-2xs text-fg-3">
      <span aria-hidden>{short}</span>
      <input type="number" inputMode="decimal" step={step} value={Number.isNaN(value) ? '' : value} onChange={(e) => on(num(e.target.value))} aria-label={label} className={cn(small, 'num w-14 text-fg')} dir="ltr" />
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="sticker-designer">
      {/* الموبايل: المعاينة ثابتة تحت شريط البرنامج والحقول تحتها. الكمبيوتر: عمود لوحده جنب الحقول */}
      <div className="sticky top-14 z-10 -mx-4 flex min-w-0 flex-col items-center gap-2 border-b border-glass-border bg-raised px-4 py-2 lg:order-last lg:mx-0 lg:items-start lg:self-start lg:border-0 lg:bg-transparent lg:p-0 lg:top-[72px]" data-testid="tpl-preview-wrap">
        {/* الموبايل: سطر واحد (الكلام بيلف جوه مكانه)، عشان الجزء الثابت ما ياكلش مساحة الحقول */}
        <div className="flex w-full items-center gap-2 lg:w-auto lg:flex-wrap">
          <span className="readout-label min-w-0 flex-1 lg:flex-none">{t('printers.previewReal', { w: plan.w, h: plan.h })}</span>
          <div className="flex gap-1" role="group" aria-label={t('printers.drag.zoom')}>
            {[1, 2, 3].map((z) => (
              <Button key={z} size="sm" variant="ghost" className={cn('h-10 min-w-10', zoom === z && 'bg-accent-soft text-fg')} aria-pressed={zoom === z} onClick={() => setZoom(z)} data-testid={`tpl-zoom-${z}`}>
                ×{z}
              </Button>
            ))}
          </div>
          {/* دايمًا موجود (التركيز ما يضيعش بعد آخر تراجع)، ومقفول لما مفيش حاجة ترجع */}
          <Button size="sm" variant="ghost" className="h-10" icon={<Undo2 className="size-4" />} onClick={undo} disabled={!hist.length} data-testid="tpl-undo">
            {t('printers.f.undo')}
          </Button>
        </div>
        {/* ستيكر طويل: المعاينة لحد نص الشاشة في الموبايل وبتتمرر، عشان الحقول تفضل باينة */}
        <div className="max-h-[30dvh] max-w-full overflow-auto p-3 lg:max-h-none" data-testid="tpl-preview">
          <div className="inline-block ring-1 ring-line">
            {/* «تصميم كامل»: مفيش حقول بتتطبع، فمفيش مربعات تتسحب فوق التصميم */}
            <StickerCanvas paper={{ w: plan.w, h: plan.h ?? 30 }} zoom={zoom} fields={plan.bg?.alone ? [] : fields} sel={sel} onSelect={setSel} onBegin={record} onChange={(i, box) => move(i, box)} warn={overlapSet} label={(x) => t('printers.drag.box', { name: fieldName(x) })}>
              <FreePage plan={plan} fields={fields} values={values} caps={fieldCaps('sticker', t)} bgUrl={bgUrl} testid="sticker-preview" />
            </StickerCanvas>
          </div>
        </div>
        {sel != null && fields[sel] && (
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-glass-border bg-raised px-2 py-1 text-sm" role="toolbar" aria-label={t(`printers.b.${fields[sel].key}`)} data-testid="tpl-toolbar">
            <span className="min-w-[5rem] flex-1 truncate font-medium text-fg">{t(`printers.b.${fields[sel].key}`)}</span>
            <button type="button" onClick={() => bump(sel, -1)} className={cn(touch, 'text-fg-2 hover:text-fg')} aria-label={t('printers.f.smaller')} data-testid="tpl-toolbar-smaller"><Minus className="size-4" aria-hidden /></button>
            <output className="num w-7 text-center text-xs text-fg-2">{fields[sel].pt}</output>
            <button type="button" onClick={() => bump(sel, 1)} className={cn(touch, 'text-fg-2 hover:text-fg')} aria-label={t('printers.f.bigger')} data-testid="tpl-toolbar-bigger"><Plus className="size-4" aria-hidden /></button>
            <button type="button" onClick={() => upd(sel, { bold: !fields[sel].bold })} aria-pressed={fields[sel].bold} className={cn(touch, 'font-bold', fields[sel].bold ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={t('printers.bold')} data-testid="tpl-toolbar-bold">B</button>
            <button type="button" onClick={() => remove(sel)} className={cn(touch, 'text-fg-3 hover:text-danger')} aria-label={t('printers.remove', { name: t(`printers.b.${fields[sel].key}`) })} data-testid="tpl-toolbar-remove"><Trash2 className="size-4" aria-hidden /></button>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {/* التحذيرات بره الجزء الثابت فوق: في الموبايل ما تطوّلوش لحد ما يغطي الحقول */}
        {/* تحذير بس (الحفظ مسموح): حقلين فوق بعض بيتطبعوا فوق بعض */}
        {overlapPairs.length > 0 && (
          <div data-testid="tpl-overlap" role="status">
            <Alert tone="warn">
              {t('printers.drag.overlap', { list: overlapPairs.slice(0, 3).map(([a, b]) => t('printers.drag.pair', { a: fieldName(fields[a]), b: fieldName(fields[b]) })).join(t('common.sep')) })}
            </Alert>
          </div>
        )}
        {/* تحذير بس: خط صغير مش هيتقري على الحرارية، أو خانة أقصر من سطر والكلام هيتقص */}
        {tiny.length > 0 && (
          <div data-testid="tpl-small" role="status">
            <Alert tone="warn">
              {tiny.slice(0, 4).map((x) => t(x.kind === 'font' ? 'printers.drag.smallFont' : 'printers.drag.short', { name: fieldName(fields[x.i]), min: MIN_READ_PT })).join(t('common.sep'))}
            </Alert>
          </div>
        )}
        <div className="flex max-w-full flex-wrap items-center gap-1.5" role="group" aria-labelledby="tpl-presets-title" data-testid="tpl-presets">
          <span id="tpl-presets-title" className="text-xs text-fg-2">{t('printers.presets.title')}</span>
          {STICKER_PRESET_KINDS.map((k) => (
            <Button key={k} variant="ghost" className="h-10" onClick={() => applyPreset(k)} data-testid={`tpl-preset-${k}`}>
              {t(`printers.presets.${k}`)}
            </Button>
          ))}
        </div>
        <p className="text-2xs text-fg-3">{t('printers.drag.hint')}</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('printers.f.paperW')}>
            <Input type="number" inputMode="numeric" mono dir="ltr" value={Number.isNaN(paper.w) ? '' : paper.w} min={MM.minW} max={MM.maxW} onChange={(e) => (record(), setLayout((l) => ({ ...l, paper: { kind: 'custom', w: num(e.target.value), h: paper.h } })))} data-testid="tpl-paper-w" />
          </Field>
          <Field label={t('printers.f.paperH')}>
            <Input type="number" inputMode="numeric" mono dir="ltr" value={paper.h == null || Number.isNaN(paper.h) ? '' : paper.h} min={MM.minH} max={MM.maxH} onChange={(e) => (record(), setLayout((l) => ({ ...l, paper: { kind: 'custom', w: paper.w, h: num(e.target.value) } })))} data-testid="tpl-paper-h" />
          </Field>
        </div>
        <BackgroundPicker
          full
          paper={Number.isInteger(paper.w) && Number.isInteger(paper.h) ? { w: paper.w, h: paper.h as number } : null}
          bg={layout.bg}
          onChange={(b) => (record(), setLayout((l) => { const { bg: _x, ...r } = l; void _x; return b ? { ...r, bg: b } : r; }))}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-fg-2">{t('printers.f.fields')}</span>
          <Button size="sm" variant="ghost" onClick={() => setAdv((x) => !x)} aria-expanded={adv} data-testid="tpl-advanced">
            {t(adv ? 'printers.f.advancedHide' : 'printers.f.advanced')}
          </Button>
        </div>
        <ul className="flex flex-col gap-1" aria-label={t('printers.f.fields')} data-testid="tpl-fields">
          {fields.map((x, i) => {
            const name = t(`printers.b.${x.key}`);
            return (
              // ضغطة واحدة في أي حتة في السطر بتختار الحقل (في المعاينة والشريط)، والاسم زرار عشان الكيبورد
              <li key={`${x.key}-${i}`} onClick={() => setSel(i)} className={cn("flex flex-wrap items-center gap-1 rounded-md border px-2 py-1 text-sm", sel === i ? "border-accent bg-accent-soft/40" : "border-glass-border")} data-testid="tpl-field" data-key={x.key} data-selected={sel === i || undefined}>
                <button type="button" onClick={() => setSel(i)} aria-pressed={sel === i} className="min-h-10 min-w-[6.5rem] flex-1 truncate text-start text-fg" data-testid="tpl-field-pick">
                  {name}
                </button>
                <button type="button" onClick={() => bump(i, -1)} className={cn(touch, 'text-fg-2 hover:text-fg')} aria-label={`${t('printers.f.smaller')} ${name}`} data-testid="tpl-pt-down">
                  <Minus className="size-4" aria-hidden />
                </button>
                <output className="num w-7 text-center text-xs text-fg-2" aria-label={`${t('printers.f.pt')} ${name}`}>{Number.isFinite(x.pt) ? x.pt : '—'}</output>
                <button type="button" onClick={() => bump(i, 1)} className={cn(touch, 'text-fg-2 hover:text-fg')} aria-label={`${t('printers.f.bigger')} ${name}`} data-testid="tpl-pt-up">
                  <Plus className="size-4" aria-hidden />
                </button>
                <button type="button" onClick={() => upd(i, { bold: !x.bold })} aria-pressed={x.bold} className={cn(touch, 'font-bold', x.bold ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={`${t('printers.bold')} ${name}`}>
                  B
                </button>
                {x.key !== 'text' && (
                  <button type="button" onClick={() => upd(i, { cap: !x.cap })} aria-pressed={!!x.cap} className={cn(touch, 'w-auto px-2 text-xs', x.cap ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={`${t('printers.f.cap')} ${name}`} data-testid="tpl-cap">
                    {t('printers.f.capShort')}
                  </button>
                )}
                {/* ما توصلش للسطر: كان بيختار الحقل اللي بعده بعد المسح */}
                <button type="button" onClick={(e) => (e.stopPropagation(), remove(i))} className={cn(touch, 'text-fg-3 hover:text-danger')} aria-label={t('printers.remove', { name })} data-testid="tpl-field-remove">
                  <Trash2 className="size-4" aria-hidden />
                </button>
                {x.key === 'text' && <Input value={x.text ?? ''} onChange={(e) => upd(i, { text: e.target.value })} maxLength={300} className="basis-full" aria-label={t('printers.b.text')} />}
                {adv && (
                  <div className="flex basis-full flex-wrap items-end gap-1.5" data-testid="tpl-field-advanced">
                    {mm(t('printers.f.xS'), `${t('printers.f.x')} ${name}`, x.x, (n) => upd(i, { x: n }))}
                    {mm(t('printers.f.yS'), `${t('printers.f.y')} ${name}`, x.y, (n) => upd(i, { y: n }))}
                    {mm(t('printers.f.wS'), `${t('printers.width')} ${name}`, x.w, (n) => upd(i, { w: n }))}
                    {mm(t('printers.f.hS'), `${t('printers.height')} ${name}`, x.h, (n) => upd(i, { h: n }))}
                    {mm(t('printers.f.ptS'), `${t('printers.f.pt')} ${name} (${t('printers.f.number')})`, x.pt, (n) => upd(i, { pt: n }), 1)}
                    <SelectMenu value={x.font} onChange={(e) => upd(i, { font: e.target.value as FreeField['font'] })} aria-label={`${t('printers.f.font')} ${name}`} className={cn(small, 'pe-6')}>
                      {FONTS.map((z) => (
                        <option key={z} value={z}>
                          {t(`printers.fonts.${z}`)}
                        </option>
                      ))}
                    </SelectMenu>
                    <SelectMenu value={x.align} onChange={(e) => upd(i, { align: e.target.value as FreeField['align'] })} aria-label={`${t('printers.align')} ${name}`} className={cn(small, 'pe-6')}>
                      {(['start', 'center', 'end'] as const).map((z) => (
                        <option key={z} value={z}>
                          {t(`printers.aligns.${z}`)}
                        </option>
                      ))}
                    </SelectMenu>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('printers.f.add')}>
            <SelectMenu value={adding} onChange={(e) => setAdding(e.target.value)} className={cn(small, 'h-10 pe-7 text-sm')} data-testid="tpl-add-field">
              <option value="">—</option>
              {free.map((k) => (
                <option key={k} value={k}>
                  {t(`printers.b.${k}`)}
                </option>
              ))}
            </SelectMenu>
          </Field>
          <Button
            variant="ghost"
            icon={<Plus className="size-4" />}
            disabled={!adding}
            onClick={() => {
              record();
              setFields((fs) => [...fs, { key: adding, x: 1, y: 1, w: 20, h: 4, font: 'sans', pt: Math.max(PT.min, 8), align: 'start', bold: false, ...(adding === 'text' ? { text: '' } : {}) }]);
              setAdding('');
            }}
            data-testid="tpl-add-field-go"
          >
            {t('printers.f.addGo')}
          </Button>
        </div>
        {err && (
          <div data-testid="tpl-error">
            <Alert tone="danger">{err}</Alert>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" icon={<RotateCcw className="size-4" />} needsNet disabled={busy} onClick={once(reset)} data-testid="tpl-reset">
            {t('printers.reset')}
          </Button>
          <Button variant="primary" needsNet disabled={busy} onClick={once(save)} data-testid="tpl-save">
            {t('printers.save')}
          </Button>
          <a href="#/print/test/sticker" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-fg-2 hover:border-accent" data-testid="tpl-test-print">
            <Printer className="size-4" aria-hidden /> {t('printers.testPrint')}
          </a>
        </div>
      </div>
    </div>
  );
}
