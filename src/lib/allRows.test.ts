import { describe, expect, it } from 'vitest';
import { allRows, byIds } from './allRows';

const server = (n: number, cap: number) => {
  const rows = Array.from({ length: n }, (_, i) => i);
  const asked: [number, number][] = [];
  return { asked, page: async (from: number, to: number) => (asked.push([from, to]), { data: rows.slice(from, Math.min(to + 1, from + cap)), error: null, count: n }) };
};

describe('كل الصفوف مهما كان حد السيرفر (K11)', () => {
  it.each([
    [0, 1000],
    [1, 1000],
    [1000, 1000],
    [1300, 1000],
    [8450, 1000],
    [1300, 500], // حد السيرفر أقل من اللي طلبناه
  ])('%i صف وحد السيرفر %i', async (n, cap) => {
    const r = await allRows(server(n, cap).page, (x) => x);
    expect(r.total).toBe(n);
    expect(r.rows).toEqual(Array.from({ length: n }, (_, i) => i));
  });
  it('max: أول دفعة بس، والعدد كله معروف', async () => {
    const s = server(1300, 1000);
    const r = await allRows(s.page, (x) => x, 200);
    expect([r.rows.length, r.total, s.asked]).toEqual([200, 1300, [[0, 199]]]);
    expect((await allRows(server(1300, 500).page, (x) => x, 1200)).rows).toHaveLength(1200);
  });
  it('خطأ في أي دفعة = خطأ، مش رقم ناقص', async () => {
    const s = server(1300, 1000);
    await expect(allRows(async (f, t) => (f ? { data: null, error: new Error('boom'), count: null } : s.page(f, t)), (x) => x)).rejects.toThrow('boom');
  });
  it('byIds: 100 في المرة وبالترتيب', async () => {
    const sizes: number[] = [];
    const ids = Array.from({ length: 1250 }, (_, i) => String(i));
    expect(await byIds(ids, async (p) => (sizes.push(p.length), p))).toEqual(ids);
    expect(Math.max(...sizes)).toBe(100);
  });
});
