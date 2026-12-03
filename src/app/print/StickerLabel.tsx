import type { StickerSettings } from '../../lib/printPlan';

/** طباعة اختبار: إطار ومسطرة صغيرة بالمليمتر بنفس المقاس والإزاحة، عشان تظبط الطابعة */
export function StickerTest({ st }: { st: StickerSettings }) {
  const ticks = Array.from({ length: Math.floor(st.w / 5) + 1 }, (_, i) => i * 5);
  return (
    <article
      data-testid="sticker-test"
      style={{ width: `${st.w}mm`, height: `${st.h}mm`, boxSizing: 'border-box', border: '0.3mm solid #000', position: 'relative', overflow: 'hidden', background: '#fff', color: '#000', transform: st.dx || st.dy ? `translate(${st.dx}mm, ${st.dy}mm)` : undefined }}
    >
      {ticks.map((x) => (
        <span key={x} style={{ position: 'absolute', left: `${x}mm`, top: 0, width: '0.2mm', height: x % 10 === 0 ? '3mm' : '1.5mm', background: '#000' }} />
      ))}
      <span dir="ltr" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: `${Math.min(st.h / 4, 5)}mm`, fontWeight: 800 }}>
        {st.w} × {st.h} mm
      </span>
    </article>
  );
}
