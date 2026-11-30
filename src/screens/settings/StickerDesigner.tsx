import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useMe } from '../../app/auth';
import { supabase } from '../../lib/supabase';
import { errorMessage } from '../../lib/errors';
import { FONTS, FREE_FIELDS, MM, PT, templateError, type FreeField, type PrintLayout } from '../../lib/printLayout';
import { readPrint, stickerLayout } from '../../lib/printPlan';
import { SAMPLE_ID } from '../../app/print/sample';
import { BackgroundPicker } from './BackgroundPicker';
import { Button } from '../../ui/Button';
import { Field, Input } from '../../ui/Field';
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

/**
 * 50.8: ستيكر الجهاز في المصمم: قالب حر (كل حقل بمكانه بالمللي). البداية = شكل الاستيكر الحالي من الإعدادات ← الطباعة،
 * والحفظ بنفس فحص السيرفر (templateError). "رجّع الافتراضي" بيمسح القالب، فالستيكر بيرجع بالشكل القديم بالظبط.
 */
export function StickerDesigner({ current, branch, printer, lastDevice, onSaved }: { current: StickerTpl | null; branch: string; printer: string; lastDevice: string | null; onSaved: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { shop } = useMe();
  const start = (): PrintLayout => (current?.mode === 'free' && current.layout ? (current.layout as PrintLayout) : stickerLayout(readPrint(shop.extras).sticker));
  const [layout, setLayout] = useState<PrintLayout>(start);
  const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    setLayout(start());
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, branch]);
  // المعاينة الحية: المسودة في الجلسة، والإطار بيقراها
  useEffect(() => {
    try {
      sessionStorage.setItem('tpl-preview:sticker', JSON.stringify(layout));
    } catch {
      /* مفيش تخزين: المعاينة بالقالب المحفوظ */
    }
    const tm = setTimeout(() => setV((x) => x + 1), 250);
    return () => clearTimeout(tm);
  }, [layout]);

  const fields = layout.fields ?? [];
  const paper = layout.paper && 'w' in layout.paper ? layout.paper : { kind: 'custom' as const, w: 40, h: 30 };
  const setFields = (fn: (fs: FreeField[]) => FreeField[]) => setLayout((l) => ({ ...l, fields: fn(l.fields ?? []) }));
  const upd = (i: number, p: Partial<FreeField>) => setFields((fs) => fs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // الرقم زي ما اتكتب (فاضي أو غلط = NaN، والفحص بيرفضه قبل الحفظ)
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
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
    setErr(null);
    toast({ tone: 'ok', title: t('printers.resetDone') });
    onSaved();
  }

  // اسم قصير ظاهر فوق كل رقم (والاسم الكامل للقارئ الصوتي)
  const mm = (short: string, label: string, value: number, on: (n: number) => void, step = 0.1) => (
    <label className="flex flex-col items-center gap-0.5 text-2xs text-fg-3">
      <span aria-hidden>{short}</span>
      <input type="number" inputMode="decimal" step={step} value={Number.isNaN(value) ? '' : value} onChange={(e) => on(num(e.target.value))} aria-label={label} className={cn(small, 'num w-14 text-fg')} dir="ltr" />
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="sticker-designer">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('printers.f.paperW')}>
            <Input type="number" inputMode="numeric" mono dir="ltr" value={Number.isNaN(paper.w) ? '' : paper.w} min={MM.minW} max={MM.maxW} onChange={(e) => setLayout((l) => ({ ...l, paper: { kind: 'custom', w: num(e.target.value), h: paper.h } }))} data-testid="tpl-paper-w" />
          </Field>
          <Field label={t('printers.f.paperH')}>
            <Input type="number" inputMode="numeric" mono dir="ltr" value={paper.h == null || Number.isNaN(paper.h) ? '' : paper.h} min={MM.minH} max={MM.maxH} onChange={(e) => setLayout((l) => ({ ...l, paper: { kind: 'custom', w: paper.w, h: num(e.target.value) } }))} data-testid="tpl-paper-h" />
          </Field>
        </div>
        <BackgroundPicker
          paper={Number.isInteger(paper.w) && Number.isInteger(paper.h) ? { w: paper.w, h: paper.h as number } : null}
          bg={layout.bg}
          onChange={(b) => setLayout((l) => { const { bg: _x, ...r } = l; void _x; return b ? { ...r, bg: b } : r; })}
        />
        <ul className="flex flex-col gap-1" aria-label={t('printers.f.fields')} data-testid="tpl-fields">
          {fields.map((x, i) => {
            const name = t(`printers.b.${x.key}`);
            return (
              <li key={`${x.key}-${i}`} className="flex flex-wrap items-end gap-1.5 rounded-md border border-glass-border px-2 py-1 text-sm" data-testid="tpl-field" data-key={x.key}>
                <span className="min-w-0 basis-full truncate text-fg sm:basis-auto sm:flex-1">{name}</span>
                {x.key === 'text' && <Input value={x.text ?? ''} onChange={(e) => upd(i, { text: e.target.value })} maxLength={300} className="h-7 w-40" aria-label={t('printers.b.text')} />}
                {mm(t('printers.f.xS'), `${t('printers.f.x')} ${name}`, x.x, (n) => upd(i, { x: n }))}
                {mm(t('printers.f.yS'), `${t('printers.f.y')} ${name}`, x.y, (n) => upd(i, { y: n }))}
                {mm(t('printers.f.wS'), `${t('printers.width')} ${name}`, x.w, (n) => upd(i, { w: n }))}
                {mm(t('printers.f.hS'), `${t('printers.height')} ${name}`, x.h, (n) => upd(i, { h: n }))}
                {mm(t('printers.f.ptS'), `${t('printers.f.pt')} ${name}`, x.pt, (n) => upd(i, { pt: n }), 1)}
                <select value={x.font} onChange={(e) => upd(i, { font: e.target.value as FreeField['font'] })} aria-label={`${t('printers.f.font')} ${name}`} className={small}>
                  {FONTS.map((z) => (
                    <option key={z} value={z}>
                      {t(`printers.fonts.${z}`)}
                    </option>
                  ))}
                </select>
                <select value={x.align} onChange={(e) => upd(i, { align: e.target.value as FreeField['align'] })} aria-label={`${t('printers.align')} ${name}`} className={small}>
                  {(['start', 'center', 'end'] as const).map((z) => (
                    <option key={z} value={z}>
                      {t(`printers.aligns.${z}`)}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={() => upd(i, { bold: !x.bold })} aria-pressed={x.bold} className={cn('h-7 rounded px-1.5 text-2xs font-bold', x.bold ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={`${t('printers.bold')} ${name}`}>
                  B
                </button>
                {x.key !== 'text' && (
                  <button type="button" onClick={() => upd(i, { cap: !x.cap })} aria-pressed={!!x.cap} className={cn('h-7 rounded px-1.5 text-2xs', x.cap ? 'bg-accent-soft text-fg' : 'text-fg-3')} aria-label={`${t('printers.f.cap')} ${name}`} data-testid="tpl-cap">
                    {t('printers.f.capShort')}
                  </button>
                )}
                <button type="button" onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))} className="grid size-7 place-items-center rounded text-fg-3 hover:text-danger" aria-label={t('printers.remove', { name })}>
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('printers.f.add')}>
            <select value={adding} onChange={(e) => setAdding(e.target.value)} className={cn(small, 'h-8 text-sm')} data-testid="tpl-add-field">
              <option value="">—</option>
              {free.map((k) => (
                <option key={k} value={k}>
                  {t(`printers.b.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Button
            size="sm"
            variant="ghost"
            icon={<Plus className="size-4" />}
            disabled={!adding}
            onClick={() => {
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
          <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} needsNet disabled={busy} onClick={once(reset)} data-testid="tpl-reset">
            {t('printers.reset')}
          </Button>
          <Button size="sm" variant="primary" needsNet disabled={busy} onClick={once(save)} data-testid="tpl-save">
            {t('printers.save')}
          </Button>
          <a href="#/print/test/sticker" target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-fg-2 hover:border-accent" data-testid="tpl-test-print">
            <Printer className="size-4" aria-hidden /> {t('printers.testPrint')}
          </a>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="readout-label">{t('printers.preview', { w: paper.w })}</div>
        {/* 50.7د: من غير أجهزة: الجهاز التجريبي (sample) */}
        <div className="overflow-auto rounded-md border border-glass-border bg-white p-2">
          <iframe title={t('printers.preview', { w: paper.w })} src={`${window.location.pathname}#/print/sticker/${lastDevice ?? SAMPLE_ID}?preview=1&embed=1&v=${v}`} style={{ width: `${(Number(paper.w) || 40) + 10}mm`, height: `${(Number(paper.h) || 30) + 20}mm`, border: 0, background: 'white' }} data-testid="tpl-preview" />
        </div>
      </div>
    </div>
  );
}
