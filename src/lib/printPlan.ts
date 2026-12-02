// الطباعة: الإعدادات (الإعدادات ← الطباعة)، ومقاس الاستيكر، واللي بيتعمل تلقائي بعد الاستلام
import type { FreeField, PrintLayout } from './printLayout';
export type PrintDoc = 'sticker' | 'receipt' | 'receipt-a4' | 'invoice' | 'label';
/** أزرار "طباعة وإرسال" في الاستلام وصفحة الجهاز */
export const ACTIONS = ['thermal', 'paper', 'sticker', 'qr', 'whatsapp'] as const;
export type PrintAction = (typeof ACTIONS)[number];
export const ACTION_DOC: Record<Exclude<PrintAction, 'whatsapp'>, PrintDoc> = { thermal: 'receipt', paper: 'receipt-a4', sticker: 'sticker', qr: 'label' };

/** المقاسات الجاهزة للاستيكر (عرض × ارتفاع بالمليمتر) */
export const STICKER_PRESETS: [number, number][] = [
  [30, 20],
  [38, 25],
  [40, 30],
  [50, 25],
  [50, 30],
  [58, 40],
  [60, 40],
];

export interface StickerSettings {
  /** بالمليمتر */
  w: number;
  h: number;
  /** إطار حوالين الاستيكر */
  frame: boolean;
  /** إزاحة بالمليمتر (لو الطباعة طالعة مزحزحة) */
  dx: number;
  dy: number;
  /** عدد النسخ */
  copies: number;
}

export interface PrintSettings {
  /** التسليم: فاتورة ورقية A4 (بيظهر زرار "فاتورة التسليم" بعد التسليم) */
  deliveryPaper: boolean;
  /** اللي بيتعمل لوحده بعد الاستلام */
  auto: Record<PrintAction, boolean>;
  sticker: StickerSettings;
}

export const DEFAULT_STICKER: StickerSettings = { w: 40, h: 30, frame: false, dx: 0, dy: 0, copies: 1 };
export const DEFAULT_PRINT: PrintSettings = {
  deliveryPaper: true,
  auto: { thermal: false, paper: false, sticker: false, qr: false, whatsapp: false },
  sticker: DEFAULT_STICKER,
};

const num = (v: unknown, min: number, max: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 10) / 10)) : d);

export function readSticker(v: unknown): StickerSettings {
  const s = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return {
    w: num(s.w, 15, 120, DEFAULT_STICKER.w),
    h: num(s.h, 10, 120, DEFAULT_STICKER.h),
    frame: typeof s.frame === 'boolean' ? s.frame : DEFAULT_STICKER.frame,
    dx: num(s.dx, -10, 10, 0),
    dy: num(s.dy, -10, 10, 0),
    copies: Math.round(num(s.copies, 1, 20, 1)),
  };
}

export function readPrint(extras: unknown): PrintSettings {
  const ex = extras && typeof extras === 'object' ? (extras as Record<string, unknown>) : {};
  const p = ex.print && typeof ex.print === 'object' ? (ex.print as Record<string, unknown>) : {};
  const a = p.auto && typeof p.auto === 'object' ? (p.auto as Record<string, unknown>) : null;
  // الإعدادات القديمة (قبل "طباعة وإرسال"): "اطبع تلقائي" كان بيطبع اللي متعلّم في الاستلام
  const legacyOn = typeof p.autoAfterIntake === 'boolean' ? p.autoAfterIntake : ex.auto_print === true;
  const legacy = (k: string, d: boolean) => legacyOn && (typeof p[k] === 'boolean' ? (p[k] as boolean) : d);
  const auto = Object.fromEntries(
    ACTIONS.map((k) => [
      k,
      a ? a[k] === true : k === 'sticker' ? legacy('intakeSticker', true) : k === 'paper' ? legacy('intakePaper', true) : k === 'thermal' ? legacy('intakeThermal', false) : false,
    ]),
  ) as Record<PrintAction, boolean>;
  return {
    deliveryPaper: typeof p.deliveryPaper === 'boolean' ? p.deliveryPaper : true,
    auto,
    sticker: readSticker(p.sticker),
  };
}

/** مقاس الصفحة (@page) لكل مستند */
export function pageSize(doc: PrintDoc, st: StickerSettings): string {
  if (doc === 'sticker') return `${st.w}mm ${st.h}mm`;
  if (doc === 'label') return '50mm 30mm';
  if (doc === 'receipt') return '80mm auto';
  return 'A4';
}

/** الباقي = التكلفة − المقدم (بالقروش، أعداد صحيحة، ومش أقل من صفر) */
export function remaining(cost: number | null, paid: number): number | null {
  if (cost == null) return null;
  return Math.max(cost - paid, 0);
}

/**
 * مقاس الخط في الاستيكر عشان كل السطور تدخل في الارتفاع: رقم الصيانة أكبر سطر.
 * بيرجع مقاس كل سطر بالمليمتر. العرض بيتحكم فيه بالـ "..." للكلام الطويل.
 */
export const STICKER_LINES = [
  { key: 'order', weight: 1.7 },
  { key: 'name', weight: 1 },
  { key: 'phone', weight: 1 },
  { key: 'issue', weight: 1 },
  { key: 'money', weight: 0.95 },
  { key: 'date', weight: 0.85 },
] as const;
export const STICKER_PAD_MM = 1.2;
export const LINE_HEIGHT = 1.12;

export function stickerFont(st: Pick<StickerSettings, 'w' | 'h'>): Record<(typeof STICKER_LINES)[number]['key'], number> {
  // 4% احتياطي عشان تقريب البكسلات في الطباعة والمعاينة
  const inner = (st.h - STICKER_PAD_MM * 2) * 0.96;
  const total = STICKER_LINES.reduce((a, l) => a + l.weight, 0) * LINE_HEIGHT;
  // ومش أكبر من اللي العرض يستحمله (رقم الطلب 9 حروف تقريبًا)
  const byWidth = (st.w - STICKER_PAD_MM * 2) / (9 * 0.62 * 1.7);
  const unit = Math.min(inner / total, byWidth);
  return Object.fromEntries(STICKER_LINES.map((l) => [l.key, Math.round(unit * l.weight * 100) / 100])) as Record<(typeof STICKER_LINES)[number]['key'], number>;
}

/** رابط صفحة الطباعة لمستند (embed = جوه إطار مخفي من غير ما تسيب الشاشة) */
export function printUrl(doc: PrintDoc, deviceId: string, o: { embed?: boolean; no?: string } = {}): string {
  const q = new URLSearchParams();
  if (o.embed) q.set('embed', '1');
  if (o.no) q.set('no', o.no);
  const qs = q.toString();
  return `/print/${doc}/${deviceId}${qs ? `?${qs}` : ''}`;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const clampInt = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));
/**
 * 50.10أ: نقطة البداية لقالب الستيكر في المصمم (القوالب المحفوظة ما بتتغيّرش):
 * كل حاجة في سطر لوحدها بعرض الستيكر (رقم الطلب، والعميل، والتليفون، والجهاز، والعطل)، والفلوس مربع واحد تحت
 * (اسم كل مبلغ فوقه). الخط بيكبر ويصغر مع المقاس (40×30 = المرجع)، والمسافة اللي فاضلة بتتوزع بين السطور.
 * من غير قالب محفوظ، الاستيكر بيتطبع بـ StickerLabel زي ما هو بالظبط.
 */
export const STICKER_LINES_PT = [
  { key: 'orderNo', pt: 12, font: 'mono' as const, bold: true },
  { key: 'customer', pt: 10, font: 'sans' as const, bold: true },
  { key: 'phone', pt: 9, font: 'mono' as const, bold: false },
  { key: 'device', pt: 9, font: 'sans' as const, bold: false },
  { key: 'issue', pt: 9, font: 'sans' as const, bold: false },
];
const MONEY_PT = 8;
// أقل مسافة بين السطور (الستيكر يتقري ومش متزنق): لو مش داخلة، السطور بتصغر شوية، والفلوس لأ
const MIN_GAP_MM = 0.5;
const lineMm = (pt: number) => (pt * 25.4) / 72 * 1.15;
export function stickerLayout(st: Pick<StickerSettings, 'w' | 'h'>): PrintLayout {
  const w = clampInt(st.w, 20, 120);
  const h = clampInt(st.h, 10, 120);
  const inner = r1(w - STICKER_PAD_MM * 2);
  const innerH = h - STICKER_PAD_MM * 2;
  // الخط بنسبة المقاس، ولو مش داخل في الطول بيصغر لحد ما يدخل (وأقل حاجة 5pt)
  const base = Math.min(w / 40, h / 30);
  let scale = base;
  const moneyPt = Math.max(5, Math.round(MONEY_PT * base));
  const pts = () => ({ lines: STICKER_LINES_PT.map((l) => Math.max(5, Math.round(l.pt * scale))), money: moneyPt });
  const need = (p: ReturnType<typeof pts>) => p.lines.reduce((a, x) => a + Math.ceil(lineMm(x) * 10) / 10, 0) + Math.ceil(lineMm(p.money) * 2 * 10) / 10;
  let p = pts();
  while (need(p) + MIN_GAP_MM * (STICKER_LINES_PT.length + 1) > innerH && scale > 0.2) {
    scale *= 0.95;
    p = pts();
  }
  const heights = [...p.lines.map((x) => Math.ceil(lineMm(x) * 10) / 10), Math.ceil(lineMm(p.money) * 2 * 10) / 10];
  // صغير جدًا (أقل من 5pt مش داخل): السطور بتتقص بالتساوي عشان كله يفضل جوه الستيكر
  const total = heights.reduce((a, x) => a + x, 0);
  const fit = total > innerH ? innerH / total : 1;
  const hs = heights.map((x) => Math.max(1, Math.floor(x * fit * 10) / 10));
  const gap = Math.max(0, Math.floor(((innerH - hs.reduce((a, x) => a + x, 0)) / hs.length) * 10) / 10);
  const fields: FreeField[] = [];
  let y = STICKER_PAD_MM;
  STICKER_LINES_PT.forEach((l, i) => {
    fields.push({ key: l.key, x: STICKER_PAD_MM, y: r1(y), w: inner, h: hs[i], font: l.font, pt: p.lines[i], align: 'start', bold: l.bold });
    y += hs[i] + gap;
  });
  // الفلوس: تلات خانات جنب بعض، واسم كل مبلغ فوقه (الخانة بطول سطرين)
  const third = r1(inner / 3);
  const mh = hs[hs.length - 1];
  // ستيكر أقصر من 17 مللي: الخانة مش هتكفي اسم ومبلغ، فالمبلغ لوحده
  const cap = h >= 17;
  const money = (key: string, x: number, fw: number): FreeField => ({ key, x: r1(STICKER_PAD_MM + x), y: r1(y), w: fw, h: mh, font: 'sans', pt: p.money, align: 'center', bold: true, ...(cap ? { cap: true } : {}) });
  // من اليمين (عربي): التكلفة ثم المقدم ثم الباقي
  fields.push(money('price', r1(inner - third), third), money('paid', third, r1(inner - 2 * third)), money('remaining', 0, third));
  return { paper: { kind: 'custom', w, h }, fields };
}

/**
 * 50.10د: أشكال جاهزة للستيكر تبدأ منها (كلها بنسبة المقاس):
 * default = الافتراضي (stickerLayout)، big = رقم الطلب كبير والعميل والتليفون (يتقري من بعيد على الرف)،
 * qr = كود التتبع على الشمال والبيانات جنبه.
 */
export const STICKER_PRESET_KINDS = ['default', 'big', 'qr'] as const;
export type StickerPresetKind = (typeof STICKER_PRESET_KINDS)[number];
// أكبر pt يدخل في طول ما، ومش أعرض من الخانة لعدد حروف تقريبي (0.6 من الخط للحرف)
const ptFor = (hMm: number, wMm: number, chars: number) => clampInt(Math.floor(Math.min((hMm / 1.15) * (72 / 25.4), (wMm / (chars * 0.6)) * (72 / 25.4))), 5, 72);
const tenthDown = (n: number) => Math.floor(n * 10) / 10;
export function stickerPreset(kind: StickerPresetKind, st: Pick<StickerSettings, 'w' | 'h'>): PrintLayout {
  if (kind === 'default') return stickerLayout(st);
  const w = clampInt(st.w, 20, 120);
  const h = clampInt(st.h, 10, 120);
  const pad = STICKER_PAD_MM;
  const innerW = r1(w - pad * 2);
  const innerH = h - pad * 2;
  const fields: FreeField[] = [];
  // سطور بنسب من الطول، والخط على قد السطر
  const lines = (x: number, lw: number, rows: { key: string; share: number; chars: number; font: FreeField['font']; bold: boolean }[]) => {
    let y = pad;
    for (const r of rows) {
      const lh = Math.max(1, tenthDown(innerH * r.share));
      fields.push({ key: r.key, x: r1(x), y: r1(y), w: r1(lw), h: lh, font: r.font, pt: ptFor(lh, lw, r.chars), align: 'start', bold: r.bold });
      y += lh;
    }
  };
  if (kind === 'big') {
    lines(pad, innerW, [
      { key: 'orderNo', share: 0.5, chars: 9, font: 'mono', bold: true },
      { key: 'customer', share: 0.25, chars: 14, font: 'sans', bold: true },
      { key: 'phone', share: 0.25, chars: 11, font: 'mono', bold: false },
    ]);
  } else {
    // QR مربع على الشمال (لحد نص العرض)، والبيانات في اللي فاضل يمين
    const q = tenthDown(Math.min(innerH, innerW * 0.5));
    fields.push({ key: 'qr', x: pad, y: r1(pad + (innerH - q) / 2), w: q, h: q, font: 'sans', pt: 8, align: 'center', bold: false });
    const gap = 1;
    lines(pad + q + gap, innerW - q - gap, [
      { key: 'orderNo', share: 0.31, chars: 9, font: 'mono', bold: true },
      { key: 'customer', share: 0.23, chars: 12, font: 'sans', bold: true },
      { key: 'phone', share: 0.23, chars: 11, font: 'mono', bold: false },
      { key: 'device', share: 0.23, chars: 12, font: 'sans', bold: false },
    ]);
  }
  return { paper: { kind: 'custom', w, h }, fields };
}
