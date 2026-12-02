import { describe, expect, it } from 'vitest';
import { dragBox, overlaps, sizeWarnings, snapTo } from './StickerCanvas';
import { STICKER_PRESET_KINDS, stickerPreset } from '../../lib/printPlan';

const paper = { w: 40, h: 30 };
const f = { x: 10, y: 10, w: 10, h: 4 };

describe('السحب والتكبير على المعاينة (50.10ج)', () => {
  it('تحريك بالمللي وبعلامة عشرية واحدة', () => {
    expect(dragBox(f, 'move', 5.04, -2.96, paper, [])).toEqual({ x: 15, y: 7, w: 10, h: 4 });
  });
  it('بيفضل جوه الستيكر', () => {
    expect(dragBox(f, 'move', 100, 100, paper, [])).toEqual({ x: 30, y: 26, w: 10, h: 4 });
    expect(dragBox(f, 'move', -100, -100, paper, [])).toEqual({ x: 0, y: 0, w: 10, h: 4 });
  });
  it('بيلزق في حافة الستيكر وفي حافة حقل تاني (أقل من 0.8 مللي)', () => {
    // يمين الحقل قرّب من يمين الستيكر
    expect(dragBox(f, 'move', 19.5, 0, paper, []).x).toBe(30);
    // شمال الحقل قرّب من شمال حقل تاني (1.2)
    expect(dragBox(f, 'move', -8.5, 0, paper, [{ x: 1.2, y: 20, w: 5, h: 3 }]).x).toBe(1.2);
    // بعيد = من غير لزق
    expect(dragBox(f, 'move', -5, 0, paper, [{ x: 1.2, y: 20, w: 5, h: 3 }]).x).toBe(5);
    expect(snapTo(3, [0, 40])).toBe(3);
  });
  it('رقم فاضي أو غلط: الحقل زي ما هو (الغلط ما يتنقلش للأرقام السليمة)', () => {
    const bad = { ...f, w: NaN };
    expect(dragBox(bad, 'move', 5, 5, paper, [])).toBe(bad);
    expect(dragBox(f, 'move', 5, 5, { w: NaN, h: 30 }, [])).toBe(f);
  });
  it('التكبير من الركن: الحافة التانية ثابتة، ومش أصغر من 1 مللي، ومش بره الستيكر', () => {
    expect(dragBox(f, 'se', 5, 2, paper, [])).toEqual({ x: 10, y: 10, w: 15, h: 6 });
    expect(dragBox(f, 'nw', -3, -1, paper, [])).toEqual({ x: 7, y: 9, w: 13, h: 5 });
    expect(dragBox(f, 'se', -50, -50, paper, [])).toEqual({ x: 10, y: 10, w: 1, h: 1 });
    expect(dragBox(f, 'se', 100, 100, paper, [])).toEqual({ x: 10, y: 10, w: 30, h: 20 });
  });
});

describe('تحذير الحقول اللي فوق بعض', () => {
  it('فوق بعض = تحذير، وحافة على حافة (اللزق) أو بعيد = لأ', () => {
    const a = { x: 0, y: 0, w: 10, h: 4 };
    expect(overlaps([a, { x: 5, y: 2, w: 10, h: 4 }])).toEqual([[0, 1]]);
    expect(overlaps([a, { x: 10, y: 0, w: 10, h: 4 }])).toEqual([]);
    expect(overlaps([a, { x: 0, y: 4, w: 10, h: 4 }])).toEqual([]);
    expect(overlaps([a, { x: 20, y: 20, w: 5, h: 5 }])).toEqual([]);
  });
  it('أكتر من زوج، ورقم غلط ما بيتحسبش', () => {
    const f = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 2, w: 2, h: 2 }, { x: 5, y: 5, w: 10, h: 10 }, { x: 0, y: 0, w: NaN, h: 5 }];
    expect(overlaps(f)).toEqual([[0, 1], [0, 2]]);
  });
});

describe('الأشكال الجاهزة من غير تحذير', () => {
  it('كل شكل جاهز وكل مقاس: مفيش حقلين فوق بعض', () => {
    for (const k of STICKER_PRESET_KINDS)
      for (const [w, h] of [[30, 20], [40, 30], [50, 25], [58, 40], [60, 40], [100, 70]])
        expect(overlaps(stickerPreset(k, { w, h }).fields ?? []), `${k} ${w}x${h}`).toEqual([]);
  });
});

describe('الحقول الصغيرة على 40×30', () => {
  it('خط أقل من 6pt = تحذير خط، وخانة أقصر من سطر بخطها = تحذير طول، والسليم من غير تحذير', () => {
    expect(sizeWarnings([{ h: 4, pt: 5 }, { h: 2, pt: 10 }, { h: 4.2, pt: 10 }, { h: NaN, pt: 8 }])).toEqual([
      { i: 0, kind: 'font' },
      { i: 1, kind: 'short' },
    ]);
  });
  it('الشكل الافتراضي والأشكال الجاهزة على 40×30 من غير تحذير', () => {
    for (const k of STICKER_PRESET_KINDS) expect(sizeWarnings(stickerPreset(k, { w: 40, h: 30 }).fields ?? []), k).toEqual([]);
  });
});
