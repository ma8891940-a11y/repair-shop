import { describe, expect, it } from 'vitest';
import { intakeHints, purchaseSuggestions, suggestQty } from './localHints';

describe('الاستلام', () => {
  const past = [
    { brand: 'Samsung', model: 'A54', issue: 'شاشة مكسورة', final_cost: 150_000 },
    { brand: 'samsung', model: ' a54 ', issue: 'شاشة  مكسورة', final_cost: 170_050 },
    { brand: 'Samsung', model: 'A54', issue: 'مش بيشحن', final_cost: null },
    { brand: 'Apple', model: 'A54', issue: 'شاشة مكسورة', final_cost: 999_900 },
  ];
  it('أكتر عطل للموديل ده في المحل، ومتوسط تكلفته بالقروش (مقرّب لجنيه، عدد صحيح)', () => {
    const h = intakeHints(past, 'Samsung', 'A54');
    expect(h[0]).toEqual({ issue: 'شاشة مكسورة', count: 2, cost: 160_000 });
    expect(h[1]).toEqual({ issue: 'مش بيشحن', count: 1, cost: null });
    expect(h.every((x) => x.cost == null || Number.isSafeInteger(x.cost))).toBe(true);
    expect(intakeHints(past, 'Samsung', '')).toEqual([]);
  });
});

describe('الشراء', () => {
  const items = [
    { id: '1', name: 'بطارية A54', qty: 1, min_qty: 3, sold30: 2 },
    { id: '2', name: 'شاشة A54', qty: 5, min_qty: 2, sold30: 9 },
    { id: '3', name: 'جراب', qty: 10, min_qty: 2, sold30: 1 },
  ];
  it('الكمية: تكفّي الحد الأدنى مرتين أو بيع شهر', () => {
    expect(suggestQty(items[0])).toBe(5);
    expect(suggestQty(items[1])).toBe(4);
    expect(suggestQty(items[2])).toBe(0);
    expect(purchaseSuggestions(items).map((x) => [x.item.id, x.qty])).toEqual([
      ['1', 5],
      ['2', 4],
    ]);
  });
});
