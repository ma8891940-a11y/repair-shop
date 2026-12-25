import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../i18n/format';
import { SHOP_TZ } from '../../lib/dates';
import type { StickerSettings } from '../../lib/printPlan';

/**
 * استيكرين التذكرة بالتصميم المعتمد (أبيض وأسود، للطابعة الحرارية):
 * - intake (على الجهاز وهو داخل الصيانة): رقم التذكرة والتاريخ كبار، واسم المحل ولوجوه مكان الـ QR، من غير فلوس ولا QR.
 * - delivery (مع الجهاز للعميل بعد الصيانة): زي المرجع، بسطر الفلوس (الإجمالي والعربون والباقي) والـ QR لصفحة المحل (لو موجودة).
 * كل حقل في مربع بحواف مدوّرة، والخطوط 0.3 مللي على الأقل (أكتر من نقطتين في 203dpi) وأسود بس، ومفيش رمادي.
 * التصميم على 60×40 (k = 1) وبيكبر/يصغر لكل المقاسات، والارتفاع بيتوزع بالنسبة (flex).
 */
export interface TicketData {
  no: string;
  date: string | Date;
  name: string;
  phone: string;
  device: string;
  fault: string;
  /** بالقروش. التكلفة النهائية وإلا المتوقعة */
  total: number | null;
  /** بالقروش. المدفوع لحد دلوقتي (العربون) */
  deposit: number;
  /** بالقروش. الإجمالي − العربون */
  remaining: number | null;
}

const LINE = 0.3; // mm: أقل خط (≈ 2.4 نقطة على 203dpi)
const INK = '#000';

/** تاريخ يوم/شهر/سنة بأرقام إنجليزي (أوضح على الحرارية)، بتوقيت المحل */
export function ticketDate(d: string | Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: SHOP_TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year}`;
}

/**
 * مقاس خط بيدخل فيه النص كله في عرض الخانة الحقيقي (100cqw = عرض الخانة اللي عليها container-type)، ومش أكبر من max.
 * lines = عدد السطور المسموحة (اسم المحل من غير لوجو 3 سطور). 0.62 = عرض الحرف التقريبي من الخط.
 */
export function fitFont(text: string, maxMm: number, lines = 1): string {
  // ومفيش كلمة تتكسر في نصها: أطول كلمة لازم تدخل في سطر لوحدها
  const longest = Math.max(0, ...text.split(/\s+/).map((w) => [...w].length));
  const chars = Math.max(1, Math.ceil([...text].length / lines), longest);
  return `min(${maxMm.toFixed(3)}mm, calc(100cqw / ${(chars * 0.62).toFixed(2)}))`;
}

export function TicketSticker({ kind, st, data, shop, qr, testid = 'sticker' }: { kind: 'intake' | 'delivery'; st: Pick<StickerSettings, 'w' | 'h' | 'dx' | 'dy' | 'frame'>; data: TicketData; shop: { name: string; logo: string | null; logoIsThermal: boolean; currency?: string }; qr: string | null; testid?: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const k = Math.min(st.w / 60, st.h / 40);
  const mm = (n: number) => `${(n * k).toFixed(3)}mm`;
  const pad = 0.8 * k;
  const gap = 0.6 * k;
  const intake = kind === 'intake';
  // رأس الاستيكر: [رقم التذكرة | التاريخ | QR] ومربع الشعار. في الاستلام مفيش QR، ومربع الشعار أعرض (اللوجو واسم المحل)
  const headerFlex = intake ? 3.6 : 3;
  const logoW = (intake ? 15 : 11) * k;
  const qrSide = qr && !intake ? 9.2 * k : 0;
  const noMax = (intake ? 7.2 : 5.4) * k;
  const dateMax = (intake ? 4.4 : 3.6) * k;
  const date = ticketDate(data.date);
  const box: CSSProperties = { border: `${Math.max(LINE, 0.3 * k)}mm solid ${INK}`, borderRadius: mm(1.2), boxSizing: 'border-box', overflow: 'hidden', minHeight: 0 };
  const divider: CSSProperties = { borderRight: `${Math.max(LINE, 0.3 * k)}mm solid ${INK}` };
  const one: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.1 };
  const label = (text: string, size = 2.4): ReactNode => <span style={{ ...one, fontSize: mm(size), fontWeight: 700 }}>{text}:</span>;
  const row = (key: string, text: string, value: string, ltr = false) => (
    <div key={key} data-testid={`sticker-row-${key}`} style={{ ...box, flex: '1.4 1 0', display: 'flex', alignItems: 'stretch' }}>
      <div style={{ ...one, flex: `0 0 ${mm(13)}`, display: 'flex', alignItems: 'center', paddingInline: mm(1), fontSize: mm(2.8), fontWeight: 700 }}>{text}:</div>
      <div data-testid={`sticker-${key}`} dir={ltr ? 'ltr' : 'auto'} style={{ ...one, ...divider, flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingInline: mm(1), fontSize: mm(3.2), fontWeight: 700 }}>
        {value}
      </div>
    </div>
  );
  const money = (key: string, text: string, n: number | null) => (
    <div key={key} style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: mm(0.3), ...(key !== 'total' ? divider : {}) }}>
      {label(text)}
      <span data-testid={`sticker-${key}`} style={{ ...one, fontSize: mm(3.6), fontWeight: 700 }}>
        {/* من غير تكلفة: القيمة فاضية، والمسافة بتحفظ ارتفاع السطر */}
        {n == null ? '\u00a0' : <><span dir="ltr" style={{ fontVariantNumeric: 'tabular-nums' }}>{f.money(n)}</span> {f.currency(shop.currency)}</>}
      </span>
    </div>
  );
  // لوجو ملوّن على الحرارية: أسود وأبيض صريح (من غير رمادي)
  const logo = shop.logo ? <img src={shop.logo} alt={shop.name} data-testid="sticker-logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', ...(shop.logoIsThermal ? {} : { filter: 'grayscale(1) contrast(8)' }) }} /> : null;
  return (
    <article
      dir="rtl"
      data-testid={testid}
      data-kind={kind}
      data-size={`${st.w}x${st.h}`}
      className="ticket-sticker"
      style={{
        width: `${st.w}mm`,
        height: `${st.h}mm`,
        padding: `${pad}mm`,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: `${gap}mm`,
        overflow: 'hidden',
        background: '#fff',
        color: INK,
        fontWeight: 700,
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        border: st.frame ? `${LINE}mm solid ${INK}` : undefined,
        transform: st.dx || st.dy ? `translate(${st.dx}mm, ${st.dy}mm)` : undefined,
      }}
    >
      <div data-testid="sticker-header" style={{ flex: `${headerFlex} 1 0`, minHeight: 0, display: 'flex', gap: `${gap}mm` }}>
        <div style={{ ...box, flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'stretch' }}>
          <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingInline: mm(0.7), containerType: 'inline-size' }}>
            {label(t('ticket.no'))}
            <span data-testid="sticker-order" dir="ltr" style={{ ...one, maxWidth: '100%', fontSize: fitFont(data.no, noMax), fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
              {data.no}
            </span>
          </div>
          <div style={{ ...divider, flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingInline: mm(0.7), containerType: 'inline-size' }}>
            {label(t('ticket.date'))}
            <span data-testid="sticker-date" dir="ltr" style={{ ...one, maxWidth: '100%', fontSize: fitFont(date, dateMax), fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
              {date}
            </span>
          </div>
          {qrSide > 0 && (
            <div style={{ ...divider, flex: `0 0 ${(qrSide + 1.2 * k).toFixed(3)}mm`, display: 'grid', placeItems: 'center' }}>
              <img src={qr!} alt="" data-testid="sticker-qr" style={{ width: `${qrSide.toFixed(3)}mm`, height: `${qrSide.toFixed(3)}mm`, imageRendering: 'pixelated' }} />
            </div>
          )}
        </div>
        <div data-testid="sticker-shop" style={{ ...box, flex: `0 0 ${logoW.toFixed(3)}mm`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: mm(0.4), padding: mm(0.6), containerType: 'inline-size' }}>
          {logo && <div style={{ flex: '1 1 0', minHeight: 0, width: '100%', display: 'grid', placeItems: 'center' }}>{logo}</div>}
          {/* من غير لوجو: الاسم كبير. في الاستلام: الاسم تحت اللوجو كمان */}
          {(!logo || intake) && (
            <span data-testid="sticker-shop-name" style={{ maxWidth: '100%', textAlign: 'center', lineHeight: 1.1, fontSize: fitFont(shop.name, (logo ? 2.2 : intake ? 3.4 : 2.8) * k, logo ? 1 : 3), fontWeight: 800, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: logo ? 1 : 3, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>
              {shop.name}
            </span>
          )}
        </div>
      </div>
      {row('customer', t('ticket.name'), data.name)}
      {row('issue', t('ticket.fault'), data.fault)}
      {row('phone', t('ticket.phone'), data.phone, true)}
      {row('device', t('ticket.device'), data.device, true)}
      {!intake && (
        <div data-testid="sticker-money" style={{ ...box, flex: '2.2 1 0', display: 'flex', alignItems: 'stretch' }}>
          {money('total', t('ticket.total'), data.total)}
          {money('paid', t('ticket.deposit'), data.deposit)}
          {money('due', t('ticket.remaining'), data.remaining)}
        </div>
      )}
    </article>
  );
}
