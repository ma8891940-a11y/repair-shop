import { describe, expect, it } from 'vitest';
import { change, derive, insights, rank, total, type KpiRaw } from './analytics';

const raw = (p: Partial<KpiRaw>): KpiRaw => ({
  branch_id: 'x', revenue: 0, cogs: 0, opex: 0, invoices: 0, devices_in: 0, devices_out: 0, repair_minutes: 0, returns: 0,
  stock_value: 0, stale_value: 0, stale_items: 0, receivables: 0, receivables_60: 0, goal_revenue: null, goal_profit: null, ...p,
});

describe('مؤشرات أداء الفروع (حساب يدوي)', () => {
  // فرع أ: إيراد 10,000 ج، تكلفة 6,000، مصروفات 1,000 ← ربح 3,000 = 30%
  const a = raw({ branch_id: 'a', revenue: 1_000_000, cogs: 600_000, opex: 100_000, invoices: 40, devices_out: 10, repair_minutes: 10 * 1440, returns: 1, stock_value: 500_000, stale_value: 50_000, stale_items: 2 });
  // فرع ب: إيراد 5,000، تكلفة 4,000، مصروفات 500 ← ربح 500 = 10%
  const b = raw({ branch_id: 'b', revenue: 500_000, cogs: 400_000, opex: 50_000, invoices: 25, devices_out: 5, repair_minutes: 5 * 2880, returns: 1, stock_value: 200_000, stale_value: 100_000, stale_items: 5, receivables_60: 30_000 });
  it('المشتقات بالظبط', () => {
    const k = derive(a);
    expect(k.profit).toBe(300_000);
    expect(k.margin).toBe(3000); // 30%
    expect(k.avgInvoice).toBe(25_000); // 250 ج
    expect(k.avgRepair).toBe(1440); // يوم
    expect(k.returnRate).toBe(1000); // 10%
    expect(k.expenseRatio).toBe(1000);
    expect(k.turnover).toBe(120); // 1.2 مرة
    expect(k.staleShare).toBe(1000);
    expect(derive(raw({})).margin).toBeNull();
  });
  it('المجموع من الأرقام الخام (مش متوسط النسب)', () => {
    const t = total([a, b]);
    expect(t.revenue).toBe(1_500_000);
    expect(t.profit).toBe(350_000);
    expect(t.margin).toBe(2333); // 350/1500
    expect(t.avgRepair).toBe(Math.round((10 * 1440 + 5 * 2880) / 15));
  });
  it('نقاط القوة والضعف من الأرقام', () => {
    const t = total([a, b]);
    const ib = insights(derive(b), t);
    expect(ib.find((i) => i.key === 'marginLowCogs')?.params.pct).toBe(13); // 10% قصاد 23.33%
    expect(ib.some((i) => i.key === 'repairSlow')).toBe(true);
    expect(ib.find((i) => i.key === 'staleStock')?.params).toEqual({ pct: 50, n: 5 });
    expect(ib.find((i) => i.key === 'oldDebts')?.params.amount).toBe(30_000);
    const ia = insights(derive(a), t, derive(raw({ revenue: 800_000 })), { top: true });
    expect(ia.map((i) => i.key)).toEqual(expect.arrayContaining(['topRevenue', 'marginHigh', 'repairFast', 'growth']));
    expect(ia.every((i) => i.kind === 'strength')).toBe(true);
    expect(insights(derive(raw({})), t)).toEqual([{ kind: 'weakness', key: 'noActivity', params: {} }]);
  });
  const margins = (l: { key: string }[]) => l.map((i) => i.key).filter((x) => x.startsWith('margin'));
  it('فترة فيها عكس قيود من قبلها: كل اللي محسوب من الإيراد ما بيتحسبش، والباقي زي ما هو', () => {
    const t = total([a, b]);
    expect(margins(insights(derive(a), t))).toEqual(['marginHigh']);
    for (const x of [a, b]) {
      const rest = insights(derive(x), t).filter((i) => !/^margin|^expensesHigh$/.test(i.key));
      expect(insights(derive(x), t, null, { skipRevenue: true })).toEqual(rest);
    }
    // فرعين زي بعض: إيراد 10,000 ومصروفات 1,000. واحد منهم اتعكس عنده 8,000 من شهر فات، فالإيراد المتبقي 2,000
    const clean = raw({ branch_id: 'x', revenue: 1_000_000, opex: 100_000, devices_in: 1 });
    const cut = raw({ branch_id: 'y', revenue: 200_000, opex: 100_000, devices_in: 1 });
    const big = raw({ branch_id: 'y', revenue: 600_000, opex: 400_000, devices_in: 1 });
    const keys = (k: typeof cut, skipRevenue: boolean) => insights(derive(k), total([clean, k]), derive(clean), { skipRevenue }).map((i) => i.key);
    expect(keys(big, false)).toEqual(['marginLowOpex', 'expensesHigh', 'decline']);
    expect(keys(big, true)).toEqual([]);
    expect(keys(cut, false)).toEqual(['decline']); // تحت حد الـ 5,000: النسب ما بتتحسبش أصلًا
    expect(keys(cut, true)).toEqual([]);
    // الأول في الربح، و«مفيش شغل»: الإيراد نزل بالسالب من العكس بس فيه فواتير
    expect(insights(derive(clean), total([clean, cut]), null, { top: true, skipRevenue: true })).toEqual([]);
    const busy = derive(raw({ branch_id: 'z', revenue: -200_000, invoices: 5 }));
    expect(insights(busy, total([clean]), null, { skipRevenue: true })).toEqual([]);
    expect(insights(busy, total([clean]))).toEqual([{ kind: 'weakness', key: 'noActivity', params: {} }]);
  });
  it('إيراد أقل من الحد: الهامش ما بيتحسبش، سواء إيراد الفرع أو المحل كله', () => {
    const t = total([a, b]);
    // هامش 80% على إيراد 4,999.99 ج، وعلى 5,000 ج بالظبط
    const small = (revenue: number) => derive(raw({ revenue, cogs: Math.round(revenue / 5), devices_in: 1 }));
    expect(margins(insights(small(499_999), t))).toEqual([]);
    expect(margins(insights(small(500_000), t))).toEqual(['marginHigh']);
    // فرع كبير، بس متوسط المحل نفسه من إيراد صغير (فرع تاني إيراده بالسالب)
    expect(margins(insights(derive(a), total([a, raw({ revenue: -900_000 })])))).toEqual([]);
  });
  it('الترتيب والتغيّر عن الفترة اللي فاتت', () => {
    expect(rank([derive(b), derive(a)]).map((k) => k.branch_id)).toEqual(['a', 'b']);
    expect(change(1_200, 1_000)).toBe(2000);
    expect(change(500, 0)).toBeNull();
  });
});
