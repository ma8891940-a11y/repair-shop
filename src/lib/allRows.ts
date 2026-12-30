/**
 * السيرفر بيرجّع عدد صفوف محدود في الرد (1000 افتراضيًا) من غير ما يقول إن فيه باقي، فأي رقم أو قايمة من رد واحد بيغلط لما المحل يكبر.
 * هنا أول رد بيقول العدد كله، والباقي بيتجاب على دفعات. الطلب لازم يكون بـ `count: 'exact'` وترتيب ثابت آخره `id`.
 */
type Page<T> = PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>;

export async function allRows<T>(page: (from: number, to: number) => Page<T>, key: (r: T) => unknown, max = Infinity): Promise<{ rows: T[]; total: number }> {
  const get = async (from: number, size: number) => {
    const r = await page(from, Math.min(from + size, max) - 1);
    if (r.error) throw r.error;
    return { rows: r.data ?? [], count: r.count };
  };
  const first = await get(0, 1000);
  const step = first.rows.length; // الحد الفعلي للسيرفر، حتى لو أقل من اللي طلبناه
  const total = first.count ?? step;
  const want = Math.min(total, max);
  // صف جديد اتسجل وإحنا بنجيب الباقي بيزحّح الترتيب، فممكن صف يرجع مرتين
  const out = new Map(first.rows.map((r) => [key(r), r]));
  const starts: number[] = [];
  if (step) for (let i = step; i < want; i += step) starts.push(i);
  for (let i = 0; i < starts.length; i += 6) {
    for (const p of await Promise.all(starts.slice(i, i + 6).map((s) => get(s, step)))) for (const r of p.rows) out.set(key(r), r);
  }
  return { rows: [...out.values()], total };
}

/** `in (...)` بأرقام كتير بيطوّل العنوان لحد ما السيرفر يرفضه: 100 رقم في المرة */
export async function byIds<T>(ids: string[], fn: (part: string[]) => PromiseLike<T[]>): Promise<T[]> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  const out: T[] = [];
  for (let i = 0; i < parts.length; i += 6) for (const r of await Promise.all(parts.slice(i, i + 6).map(fn))) out.push(...r);
  return out;
}
