import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { FreeField } from '../../lib/printLayout';
import { MM } from '../../lib/printLayout';
import { cn } from '../../ui/cn';

/** بكسل لكل مللي على الشاشة (96 نقطة في البوصة) */
export const PX_PER_MM = 96 / 25.4;
/** المسافة اللي الحقل بيلزق فيها في حافة الستيكر أو حافة حقل تاني */
export const SNAP_MM = 0.8;
type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Box = Pick<FreeField, 'x' | 'y' | 'w' | 'h'>;

const r1 = (n: number) => Math.round(n * 10) / 10;
/** أقرب حافة في المدى (لو فيه)، وإلا القيمة زي ما هي */
export function snapTo(v: number, targets: number[]): number {
  let best = v;
  let d = SNAP_MM;
  for (const t of targets) if (Math.abs(v - t) <= d) [best, d] = [t, Math.abs(v - t)];
  return best;
}

/**
 * 50.10ج: تحريك أو تكبير حقل بالمللي (بعد السحب): الحافة بتلزق في حواف الستيكر والحقول التانية،
 * والحقل بيفضل جوه الستيكر ومش أصغر من 1 مللي. أرقام بعلامة عشرية واحدة (زي فحص القالب).
 */
export function dragBox(f: Box, mode: 'move' | Corner, dx: number, dy: number, paper: { w: number; h: number }, others: Box[]): Box {
  // رقم فاضي أو غلط (من "متقدم") أو ستيكر مقاسه غلط: الحقل زي ما هو، عشان الغلط ما يوصلش للأرقام السليمة
  if (![f.x, f.y, f.w, f.h, paper.w, paper.h].every(Number.isFinite)) return f;
  const xs = [0, paper.w, ...others.flatMap((o) => [o.x, o.x + o.w])];
  const ys = [0, paper.h, ...others.flatMap((o) => [o.y, o.y + o.h])];
  const min = MM.minField;
  if (mode === 'move') {
    // الحافة الأقرب (الشمال أو اليمين، فوق أو تحت) هي اللي بتلزق
    const pick = (a: number, b: number) => (a === 0 ? b : b === 0 ? a : Math.abs(a) <= Math.abs(b) ? a : b);
    let x = f.x + dx;
    let y = f.y + dy;
    x += pick(snapTo(x, xs) - x, snapTo(x + f.w, xs) - (x + f.w));
    y += pick(snapTo(y, ys) - y, snapTo(y + f.h, ys) - (y + f.h));
    return { x: r1(Math.min(Math.max(0, x), paper.w - f.w)), y: r1(Math.min(Math.max(0, y), paper.h - f.h)), w: f.w, h: f.h };
  }
  let l = f.x, t = f.y, r = f.x + f.w, b = f.y + f.h;
  if (mode === 'nw' || mode === 'sw') l = Math.min(r - min, Math.max(0, snapTo(l + dx, xs)));
  else r = Math.max(l + min, Math.min(paper.w, snapTo(r + dx, xs)));
  if (mode === 'nw' || mode === 'ne') t = Math.min(b - min, Math.max(0, snapTo(t + dy, ys)));
  else b = Math.max(t + min, Math.min(paper.h, snapTo(b + dy, ys)));
  const x = r1(l), y = r1(t);
  return { x, y, w: r1(Math.min(r1(r) - x, paper.w - x)), h: r1(Math.min(r1(b) - y, paper.h - y)) };
}

/** أزواج الحقول اللي فوق بعض (مش مجرد حافة على حافة، زي اللزق). رقم غلط = مش بيتحسب */
export function overlaps(fields: Box[]): [number, number][] {
  const EPS = 0.05;
  const ok = (f: Box) => [f.x, f.y, f.w, f.h].every(Number.isFinite);
  const out: [number, number][] = [];
  fields.forEach((a, i) =>
    fields.forEach((b, j) => {
      if (j <= i || !ok(a) || !ok(b)) return;
      if (a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS) out.push([i, j]);
    }),
  );
  return out;
}

/** أصغر خط بيتقري على الطابعة الحرارية (أصغر منه = تحذير، مش منع) */
export const MIN_READ_PT = 6;
/** حقول صغيرة: خط أقل من MIN_READ_PT، أو خانة أقصر من سطر بخطها (الكلام بيتقص). رقم غلط = مش بيتحسب */
export function sizeWarnings(fields: Pick<FreeField, 'h' | 'pt'>[]): { i: number; kind: 'font' | 'short' }[] {
  const out: { i: number; kind: 'font' | 'short' }[] = [];
  fields.forEach((f, i) => {
    if (!Number.isFinite(f.pt) || !Number.isFinite(f.h)) return;
    if (f.pt < MIN_READ_PT) out.push({ i, kind: 'font' });
    else if (f.h < ((f.pt * 25.4) / 72) * 1.15 - 0.05) out.push({ i, kind: 'short' });
  });
  return out;
}

/**
 * المعاينة اللي بتتعدّل: الستيكر نفسه (children) متكبّر zoom مرة، وفوقه مربع لكل حقل:
 * دوسة = اختيار، سحب = تحريك، الأركان = تكبير وتصغير، والأسهم في الكيبورد = نص مللي (مع Shift عُشر مللي).
 * ماوس ولمس بنفس الـ pointer events، والسحب ما بيحرّكش الصفحة (touch-action: none).
 */
export function StickerCanvas({ paper, zoom, fields, sel, onSelect, onBegin, onChange, label, warn, children }: {
  paper: { w: number; h: number };
  zoom: number;
  fields: FreeField[];
  sel: number | null;
  onSelect: (i: number | null) => void;
  /** قبل أول حركة في السحب أو الكيبورد: نقطة للتراجع */
  onBegin: () => void;
  onChange: (i: number, box: Box) => void;
  label: (f: FreeField) => string;
  /** الحقول اللي فوق حقل تاني: إطار أحمر */
  warn?: ReadonlySet<number>;
  children: ReactNode;
}) {
  const k = PX_PER_MM * zoom;
  const drag = useRef<{ id: number; touch: boolean; i: number; mode: 'move' | Corner; x0: number; y0: number; f0: Box; moved: boolean } | null>(null);
  const others = (i: number) => fields.filter((_, j) => j !== i);
  const down = (e: PointerEvent, i: number, mode: 'move' | Corner) => {
    e.stopPropagation();
    // صباع واحد بس، والزرار الشمال في الماوس بس
    if (drag.current || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(i);
    drag.current = { id: e.pointerId, touch: e.pointerType !== 'mouse', i, mode, x0: e.clientX, y0: e.clientY, f0: fields[i], moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const px = e.clientX - d.x0;
    const py = e.clientY - d.y0;
    if (!d.moved) {
      // دوسة = اختيار بس (مش حركة ولا خطوة تراجع): الصباع بيهتز لحد 6 بكسل، والماوس 3
      if (Math.hypot(px, py) < (d.touch ? 6 : 3)) return;
      d.moved = true;
      onBegin();
    }
    onChange(d.i, dragBox(d.f0, d.mode, px / k, py / k, paper, others(d.i)));
  };
  const up = (e: PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const key = (e: KeyboardEvent, i: number) => {
    const step = e.shiftKey ? 0.1 : 0.5;
    const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.key === 'Escape') return onSelect(null);
    if (!dir) return;
    e.preventDefault();
    if (sel !== i) onSelect(i);
    const f = fields[i];
    if (![f.x, f.y, f.w, f.h, paper.w, paper.h].every(Number.isFinite)) return;
    const next = { x: r1(Math.min(Math.max(0, f.x + dir[0]), paper.w - f.w)), y: r1(Math.min(Math.max(0, f.y + dir[1]), paper.h - f.h)), w: f.w, h: f.h };
    if (next.x === f.x && next.y === f.y) return;
    // ضغطة مطوّلة (تكرار) = خطوة تراجع واحدة
    if (!e.repeat) onBegin();
    onChange(i, next);
  };
  return (
    <div dir="ltr" className="relative" style={{ width: paper.w * k, height: paper.h * k }} onPointerDown={() => onSelect(null)} data-testid="tpl-canvas">
      <div className="pointer-events-none" style={{ width: `${paper.w}mm`, height: `${paper.h}mm`, transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
        {children}
      </div>
      {fields.map((f, i) => (
        <div
          key={`${f.key}-${i}`}
          role="button"
          tabIndex={0}
          aria-pressed={sel === i}
          aria-label={label(f)}
          onPointerDown={(e) => down(e, i, 'move')}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={(e) => key(e, i)}
          onFocus={() => onSelect(i)}
          className={cn('absolute cursor-move rounded-[1px] outline-offset-0 focus-visible:outline-2 focus-visible:outline-accent', sel === i ? 'outline outline-2 outline-accent' : warn?.has(i) ? 'outline outline-2 outline-dashed outline-danger' : 'outline outline-1 outline-dashed outline-line hover:outline-accent')}
          style={{ left: f.x * k, top: f.y * k, width: f.w * k, height: f.h * k, touchAction: 'none' }}
          data-testid="tpl-box"
          data-key={f.key}
          data-overlap={warn?.has(i) || undefined}
        >
          {sel === i &&
            (['nw', 'ne', 'sw', 'se'] as const).map((c) => (
              // المقبض صغير في الشكل، ومنطقة اللمس حواليه 24px
              <span
                key={c}
                onPointerDown={(e) => down(e, i, c)}
                className="absolute grid size-6 place-items-center"
                style={{ [c.includes('n') ? 'top' : 'bottom']: -12, [c.includes('w') ? 'left' : 'right']: -12, touchAction: 'none', cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }}
                data-testid={`tpl-handle-${c}`}
                aria-hidden
              >
                <span className="size-2.5 rounded-sm border-2 border-accent bg-raised" />
              </span>
            ))}
        </div>
      ))}
    </div>
  );
}
