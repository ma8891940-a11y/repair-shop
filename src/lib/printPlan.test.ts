import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT, pageSize, printUrl, readPrint, readSticker, remaining, STICKER_LINES, STICKER_PAD_MM, STICKER_PRESETS, LINE_HEIGHT, stickerFont } from './printPlan';

// S5 (تعديل): الاستيكر الصغير، والمقاسات، واللي بيتعمل تلقائي بعد الاستلام
describe('إعدادات الطباعة', () => {
  it('الافتراضي: استيكر 40×30 من غير إطار ولا إزاحة، ونسخة واحدة، ومفيش حاجة تلقائي', () => {
    expect(readPrint({})).toEqual(DEFAULT_PRINT);
    expect(DEFAULT_PRINT.sticker).toEqual({ w: 40, h: 30, frame: false, dx: 0, dy: 0, copies: 1 });
    expect(STICKER_PRESETS.map(([w, h]) => `${w}x${h}`)).toEqual(['30x20', '38x25', '40x30', '50x25', '50x30', '58x40', '60x40']);
  });
  it('الإعدادات القديمة ("اطبع تلقائي") بتتنقل من غير ما حاجة تضيع', () => {
    expect(readPrint({ auto_print: true }).auto).toEqual({ thermal: false, paper: true, sticker: true, qr: false, whatsapp: false });
    expect(readPrint({ print: { autoAfterIntake: true, intakeSticker: false, intakeThermal: true } }).auto).toMatchObject({ sticker: false, thermal: true, paper: true });
    expect(readPrint({ print: { auto: { whatsapp: true, qr: true } } }).auto).toEqual({ thermal: false, paper: false, sticker: false, qr: true, whatsapp: true });
  });
  it('المقاس اللي بيتكتب باليد: أرقام في حدود معقولة', () => {
    expect(readSticker({ w: 200, h: 5, dx: -30, dy: 2.345, copies: 0 })).toEqual({ w: 120, h: 10, frame: false, dx: -10, dy: 2.3, copies: 1 });
    expect(readSticker({ w: '40' })).toMatchObject({ w: 40 });
    expect(pageSize('sticker', readSticker({ w: 38, h: 25 }))).toBe('38mm 25mm');
  });
  it('الباقي = التكلفة − المقدم، بأعداد صحيحة ومش أقل من صفر', () => {
    expect(remaining(50_000, 20_000)).toBe(30_000);
    expect(remaining(50_000, 60_000)).toBe(0);
    expect(remaining(null, 100)).toBeNull();
  });
  it('الخط بيتظبط عشان السطور كلها تدخل في الارتفاع، في المقاسات السبعة', () => {
    for (const [w, h] of STICKER_PRESETS) {
      const f = stickerFont({ w, h });
      const used = STICKER_LINES.reduce((a, l) => a + f[l.key] * LINE_HEIGHT, 0);
      expect(used, `${w}x${h}`).toBeLessThanOrEqual(h - STICKER_PAD_MM * 2 + 0.05);
      expect(f.order).toBeGreaterThan(f.name);
      expect(f.date).toBeGreaterThan(0.9);
    }
  });
  it('رابط الطباعة جوه الإطار المخفي', () => {
    expect(printUrl('sticker', 'd1', { embed: true, no: '77' })).toBe('/print/sticker/d1?embed=1&no=77');
    expect(printUrl('receipt-a4', 'd1')).toBe('/print/receipt-a4/d1');
  });
});

describe('قالب الستيكر الافتراضي (50.10أ)', () => {
  const SIZES: [number, number][] = [[30, 20], [38, 25], [40, 30], [50, 25], [50, 30], [58, 40], [60, 40], [37.5, 24.6], [100, 70], [20, 10]];
  it('كل مقاس بيطلع قالب سليم: سطر لكل حاجة، والفلوس تحت، وكله جوه الستيكر', async () => {
    const { stickerLayout } = await import('./printPlan');
    const { templateError } = await import('./printLayout');
    for (const [w, h] of SIZES) {
      const l = stickerLayout({ w, h });
      expect(templateError('sticker', 'free', [], l), `${w}x${h}`).toBeNull();
      expect(l.fields!.map((f) => f.key)).toEqual(['orderNo', 'customer', 'phone', 'device', 'issue', 'price', 'paid', 'remaining']);
      const f = Object.fromEntries(l.fields!.map((x) => [x.key, x]));
      // السطور بعرض الستيكر كله ومش فوق بعض
      for (const k of ['orderNo', 'customer', 'phone', 'device', 'issue']) expect(f[k].w, `${w}x${h} ${k}`).toBe(f.orderNo.w);
      const ys = ['orderNo', 'customer', 'phone', 'device', 'issue', 'price'].map((k) => [f[k].y, f[k].h]);
      for (let j = 1; j < ys.length; j++) expect(ys[j][0] + 0.001, `${w}x${h} line ${j}`).toBeGreaterThanOrEqual(ys[j - 1][0] + ys[j - 1][1] - 0.001);
      expect([f.price.y, f.paid.y]).toEqual([f.remaining.y, f.remaining.y]);
    }
  });
  it('40×30: رقم الطلب 11pt (مش مسيطر)، والفلوس 8pt باسمها فوقها، ومسافة نص مللي على الأقل بين السطور', async () => {
    const { stickerLayout } = await import('./printPlan');
    const { multiLine } = await import('./printEngine');
    const l = stickerLayout({ w: 40, h: 30 });
    const f = Object.fromEntries(l.fields!.map((x) => [x.key, x]));
    expect([f.orderNo.pt, f.customer.pt, f.device.pt, f.price.pt]).toEqual([11, 9, 8, 8]);
    const rows = ['orderNo', 'customer', 'phone', 'device', 'issue', 'price'].map((k) => f[k]);
    for (let j = 1; j < rows.length; j++) expect(rows[j].y - (rows[j - 1].y + rows[j - 1].h), `gap ${j}`).toBeGreaterThanOrEqual(0.45);
    expect([f.price.cap, f.paid.cap, f.remaining.cap, f.customer.cap]).toEqual([true, true, true, undefined]);
    expect(multiLine(f.price)).toBe(true);
    // آخر الفلوس قريب من آخر الستيكر (أقل من 1.5 مللي فاضي تحت)
    expect(30 - 1.2 - (f.price.y + f.price.h)).toBeLessThan(1.5);
  });
  it('60×40 بنفس الشكل بس أكبر (مش متزنق في الركن)', async () => {
    const { stickerLayout } = await import('./printPlan');
    const a = Object.fromEntries(stickerLayout({ w: 40, h: 30 }).fields!.map((x) => [x.key, x]));
    const b = Object.fromEntries(stickerLayout({ w: 60, h: 40 }).fields!.map((x) => [x.key, x]));
    expect(b.customer.pt).toBeGreaterThan(a.customer.pt);
    expect(b.customer.w).toBeCloseTo(60 - 2.4, 1);
    expect(b.price.y + b.price.h).toBeGreaterThan(40 - 1.2 - 2);
  });
});

describe('الأشكال الجاهزة للستيكر (50.10د)', () => {
  const SIZES: [number, number][] = [[30, 20], [40, 30], [50, 25], [58, 40], [60, 40], [100, 70], [20, 10]];
  it('كل شكل بكل مقاس قالب سليم، ومفيش حقل فوق التاني', async () => {
    const { stickerPreset, STICKER_PRESET_KINDS } = await import('./printPlan');
    const { templateError } = await import('./printLayout');
    for (const kind of STICKER_PRESET_KINDS)
      for (const [w, h] of SIZES) {
        const l = stickerPreset(kind, { w, h });
        expect(templateError('sticker', 'free', [], l), `${kind} ${w}x${h}`).toBeNull();
        const fs = l.fields!;
        for (let i = 0; i < fs.length; i++)
          for (let j = i + 1; j < fs.length; j++) {
            const a = fs[i], b = fs[j];
            const overlap = a.x + 0.001 < b.x + b.w && b.x + 0.001 < a.x + a.w && a.y + 0.001 < b.y + b.h && b.y + 0.001 < a.y + a.h;
            expect(overlap, `${kind} ${w}x${h} ${a.key}/${b.key}`).toBe(false);
          }
      }
  });
  it('40×30: "رقم كبير" رقمه أكبر بكتير من الافتراضي، و"مع QR" فيه كود مربع', async () => {
    const { stickerPreset } = await import('./printPlan');
    const big = Object.fromEntries(stickerPreset('big', { w: 40, h: 30 }).fields!.map((x) => [x.key, x]));
    const def = Object.fromEntries(stickerPreset('default', { w: 40, h: 30 }).fields!.map((x) => [x.key, x]));
    expect(Object.keys(big)).toEqual(['orderNo', 'customer', 'phone']);
    expect(big.orderNo.pt).toBeGreaterThan(def.orderNo.pt * 1.5);
    const qr = stickerPreset('qr', { w: 40, h: 30 }).fields!;
    const code = qr.find((x) => x.key === 'qr')!;
    expect(code.w).toBe(code.h);
    expect(qr.map((x) => x.key)).toEqual(['qr', 'orderNo', 'customer', 'phone', 'device']);
  });
});
