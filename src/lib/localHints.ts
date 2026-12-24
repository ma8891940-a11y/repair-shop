/** اقتراحات محلية محسوبة من بيانات المحل نفسه (من غير أي خدمة بره) */

// ---------- الاستلام: اقتراحات من تاريخ المحل ----------
export interface PastDevice {
  brand: string;
  model: string;
  issue: string | null;
  final_cost: number | null;
}
export interface IssueHint {
  issue: string;
  count: number;
  /** متوسط التكلفة النهائية بالقروش (عدد صحيح، مقرّب لأقرب جنيه) */
  cost: number | null;
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** أكتر الأعطال لنفس الماركة والموديل في المحل، ومتوسط تكلفتها (أعداد صحيحة بس) */
export function intakeHints(past: PastDevice[], brand: string, model: string, max = 5): IssueHint[] {
  const b = norm(brand);
  const m = norm(model);
  if (!m) return [];
  const groups = new Map<string, { issue: string; count: number; sum: number; n: number }>();
  for (const d of past) {
    if (norm(d.brand) !== b || norm(d.model) !== m || !d.issue?.trim()) continue;
    const k = norm(d.issue);
    const g = groups.get(k) ?? { issue: d.issue.trim(), count: 0, sum: 0, n: 0 };
    g.count++;
    if (d.final_cost != null && Number.isSafeInteger(Number(d.final_cost))) {
      g.sum += Number(d.final_cost);
      g.n++;
    }
    groups.set(k, g);
  }
  return [...groups.values()]
    .sort((x, y) => y.count - x.count || x.issue.localeCompare(y.issue))
    .slice(0, max)
    .map((g) => ({ issue: g.issue, count: g.count, cost: g.n ? Math.round(g.sum / g.n / 100) * 100 : null }));
}

// ---------- المخزون: اقتراحات الشراء ----------
export interface StockItem {
  id: string;
  name: string;
  qty: number;
  min_qty: number | null;
  /** اللي اتباع/اتركب آخر 30 يوم */
  sold30?: number;
  supplier_id?: string | null;
}

/** الكمية المقترحة: تكفّي الحد الأدنى مرتين أو بيع شهر، أيهم أكتر (أعداد صحيحة) */
export function suggestQty(i: StockItem): number {
  const min = Math.max(0, i.min_qty ?? 0);
  const need = Math.max(min * 2, i.sold30 ?? 0) - Math.max(0, Math.floor(i.qty));
  return need > 0 ? need : 0;
}

export function purchaseSuggestions(items: StockItem[]): { item: StockItem; qty: number }[] {
  return items
    .map((item) => ({ item, qty: suggestQty(item) }))
    .filter((x) => x.qty > 0 && (x.item.qty <= (x.item.min_qty ?? 0) || (x.item.sold30 ?? 0) > x.item.qty))
    .sort((a, b) => b.qty - a.qty);
}
