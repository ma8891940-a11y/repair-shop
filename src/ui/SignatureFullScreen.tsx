import * as RD from '@radix-ui/react-dialog';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Eraser } from 'lucide-react';
import { Button } from './Button';
import { cn } from './cn';

const MAX_W = 1200;
const MAX_H = 800;
const OUT_W = 900;
// القاعدة بترفض 300000 حرف أو أكتر
const MAX_URL = 240_000;

const makeCanvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

/** التوقيع نفسه بس (من غير الفراغ اللي حواليه)، بعرض 900 بالكتير وحجم تقبله القاعدة. null = مفيش حبر */
function exportInk(c: HTMLCanvasElement): string | null {
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (px[(y * c.width + x) * 4 + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = 14;
  [x0, y0] = [Math.max(0, x0 - pad), Math.max(0, y0 - pad)];
  const w = Math.min(c.width, x1 + pad + 1) - x0;
  const h = Math.min(c.height, y1 + pad + 1) - y0;
  for (let k = Math.min(1, OUT_W / w); ; k *= 0.8) {
    const out = makeCanvas(w * k, h * k);
    out.getContext('2d')?.drawImage(c, x0, y0, w, h, 0, 0, out.width, out.height);
    const url = out.toDataURL('image/png');
    if (url.length <= MAX_URL) return url;
  }
}

/** مساحة التوقيع وأزرارها: شاشة المحل الكاملة، وصفحة العميل على موبايله */
export function SigningArea({ onDone, onCancel, busy, className, testid }: { onDone: (png: string) => void; onCancel?: () => void; busy?: boolean; className?: string; testid: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  // المقاس من المكان نفسه. لفّ الشاشة ما بيضيّعش اللي اتوقّع: بيتنقل بنسبته للمقاس الجديد
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const fit = () => {
      const { clientWidth: cw, clientHeight: ch } = c;
      if (!cw || !ch) return;
      const k = Math.min(window.devicePixelRatio || 1, MAX_W / cw, MAX_H / ch);
      const [w, h] = [Math.round(cw * k), Math.round(ch * k)];
      if (c.width === w && c.height === h) return;
      const old = makeCanvas(c.width, c.height);
      old.getContext('2d')?.drawImage(c, 0, 0);
      [c.width, c.height] = [w, h];
      const s = Math.min(1, w / old.width, h / old.height);
      c.getContext('2d')?.drawImage(old, 0, 0, old.width * s, old.height * s);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const draw = (e: React.PointerEvent<HTMLCanvasElement>, start: boolean) => {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    const p = { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
    const from = start ? { x: p.x + 0.1, y: p.y + 0.1 } : last.current;
    const ctx = c.getContext('2d');
    if (!ctx || !from) return;
    // الحبر أسود دايمًا: بيتطبع على ورق أبيض
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(2, 3 * (c.width / r.width));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const stop = () => {
    last.current = null;
  };

  return (
    <div className={cn('flex min-h-0 flex-col gap-3', className)}>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-dashed border-line-strong bg-white">
        <canvas
          ref={ref}
          className="absolute inset-0 size-full touch-none select-none"
          role="img"
          aria-label={t('signature.area')}
          data-testid={`${testid}-canvas`}
          onPointerDown={(e) => {
            if (!e.isPrimary || busy) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            draw(e, true);
            setEmpty(false);
          }}
          onPointerMove={(e) => e.isPrimary && last.current && draw(e, false)}
          onPointerUp={stop}
          onPointerCancel={stop}
        />
        {empty && <span className="pointer-events-none absolute inset-0 grid place-items-center px-4 text-center text-sm text-neutral-500">{t('signature.hint')}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          disabled={empty || busy}
          icon={<Eraser className="size-4" />}
          onClick={() => {
            const c = ref.current;
            c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
            setEmpty(true);
          }}
          data-testid={`${testid}-clear`}
        >
          {t('signature.wipe')}
        </Button>
        <span className="ms-auto flex items-center gap-2">
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} data-testid={`${testid}-cancel`}>
              {t('common.cancel')}
            </Button>
          )}
          <Button
            variant="primary"
            size="lg"
            disabled={empty}
            loading={busy}
            icon={<Check className="size-4" />}
            onClick={() => {
              const png = ref.current && exportInk(ref.current);
              if (png) onDone(png);
            }}
            data-testid={`${testid}-done`}
          >
            {t('signature.done')}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** توقيع العميل على الشاشة كلها. Escape والضغط برّا ما بيقفلوهاش (توقيع العميل ما يضيعش بدوسة غلط): "إلغاء" بس */
export function SignatureFullScreen({ open, title, onDone, onCancel }: { open: boolean; title: ReactNode; onDone: (png: string) => void; onCancel: () => void }) {
  const { i18n } = useTranslation();
  // قبل Radix (على document): لحظة الفتح نافذة التسليم اللي تحت كانت لسه فاكرة نفسها الأعلى، فـ Escape كان بيقفلها ومعاها التوقيع
  useLayoutEffect(() => {
    if (!open) return;
    const hold = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', hold, true);
    return () => window.removeEventListener('keydown', hold, true);
  }, [open]);
  return (
    <RD.Root open={open}>
      <RD.Portal>
        {/* الـ Overlay هو اللي بيقفل سكرول الصفحة ورا */}
        <RD.Overlay className="fixed inset-0 z-[70] bg-bg" />
        <RD.Content
          dir={i18n.dir()}
          aria-describedby={undefined}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed inset-0 z-[70] flex flex-col gap-3 bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] focus:outline-none sm:p-5"
          data-testid="sign-fullscreen"
        >
          <RD.Title className="shrink-0 text-md font-semibold text-fg">{title}</RD.Title>
          <SigningArea className="flex-1" testid="sign-fullscreen" onDone={onDone} onCancel={onCancel} />
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
