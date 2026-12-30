import { useTranslation } from 'react-i18next';
import { cacheGet, cacheSet, isNetworkError, localDb } from '../offline/outbox';
import { supabase } from '../lib/supabase';
import { allRows } from '../lib/allRows';
import { BRANCH_HEADER, branchOfOp, getBranchHeader, rememberCashboxes } from '../lib/branchHeader';
import { mayBeRecorded, OP_PRINT_HEADER, opPrint } from '../lib/opPrint';
import type { SourceType } from '../lib/ledger';
import { useBranch } from './branch';
import { withMaster } from './masterAsk';

export interface Cashbox {
  id: string;
  code: string | null;
  name: string | null;
  method: string;
  holder_id?: string | null;
  active?: boolean;
  balance?: number;
  /** B: الفرع اللي الخزنة فيه */
  branch_id?: string | null;
}
export interface Account {
  id: string;
  code: string | null;
  name: string | null;
  type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  kind: string;
  method: string | null;
  holder_id: string | null;
  active: boolean;
  /** 0097: الخزنة تقدر تبقى بالسالب (بنك أو سحب على المكشوف) */
  allow_negative?: boolean;
}
export interface Position {
  cash: number;
  receivables: number;
  payables: number;
  inventory: number;
  /** أصول ثابتة (معدات) */
  fixed_assets?: number;
  /** أرباح اتوزعت على الشركاء ولسه ما اتسحبتش (حقوق ملكية) */
  partners_due?: number | null;
  /** R5: ضريبة القيمة المضافة المستحقة للمصلحة (من ضمن "عليّا") */
  vat_due?: number;
  equity_parts?: null | { owner_capital: number; drawings: number; retained: number; partners: { id: string; name: string; share_bp: number; capital: number; current: number }[] };
  revenue: number;
  expenses: number;
  profit: number;
  /** صاحب المحل بس (0086) */
  net_worth: number | null;
  /** المحل كله: لصاحب المحل بس (0085) */
  equation: { assets: number; liabilities: number; equity: number; earnings: number } | null;
  debits: number;
  credits: number;
  unbalanced_entries: number;
  balanced: boolean;
  cashboxes: (Cashbox & { balance: number })[];
  top_customers: { id: string; name: string; balance: number }[];
  top_suppliers: { id: string; name: string; balance: number }[];
  daily: { day: string; revenue: number; expenses: number; profit: number }[];
  by_method: Record<string, number>;
  delivered: number;
  closings: { cashbox: string; expected: number; counted: number; diff: number; at: string; by: string | null }[];
}
// 0064: التقرير اليومي: التحصيل كله (صيانة + بيع) وتسوية كل خزنة
export interface DayCash {
  collections: { method: string; payments: number; sales: number; cheques: number; refunds: number; total: number }[];
  cashboxes: (Cashbox & { opening: number; in: number; out: number; closing: number;
    entries: { entry_id: string; entry_no: number; source_type: SourceType; memo: string | null; at: string; in: number; out: number; cancelled: boolean }[] })[];
}
export interface Move {
  entry_id: string;
  entry_no: number;
  at: string;
  source_type: SourceType;
  source_id: string | null;
  device_id: string | null;
  order_no: string | null;
  memo: string | null;
  by: string | null;
  account: string | null;
  amount: number;
  balance: number;
  reversed: boolean;
  reverses: string | null;
}
export interface Statement {
  opening: number;
  moves: Move[];
}
export interface StockRow {
  id: string;
  kind: 'part' | 'accessory' | 'used' | 'service';
  name: string;
  sku: string | null;
  sale_price: number | null;
  qty: number;
  avg_cost: number | null;
  value: number | null;
  min_qty?: number;
  supplier_id?: string | null;
  short?: boolean;
  category?: string | null;
  barcode?: string | null;
  brand?: string | null;
  image_path?: string | null;
  /** S6: تفاصيل الصنف */
  item_type?: string | null;
  model?: string | null;
  quality?: string | null;
  color?: string | null;
  /** S6: كمية اتباعت من غير رصيد ولسه محتاجة تسوية */
  unsettled?: number;
}
/** رصيد العميل متقسّم (customer_money، 0093): دين فعلي، وعربون على أجهزة لسه ما اتسلمتش، ورصيد ليه. مفيش رقم بالسالب */
export interface CustomerMoney {
  customer_id: string;
  debt: number;
  deposits: number;
  credit: number;
}

export interface DeviceMoney {
  final: number | null;
  paid: number;
  due: number;
  parts_cost: number | null;
  payments: { id: string; amount: number; method: string; created_at: string; entry_id: string; by: string | null; reversed: boolean }[];
}
export type StatementKind = 'cashbox' | 'customer' | 'supplier' | 'employee' | 'partner' | 'linked';

/** دوال قراءة بتكبر مع المحل، والترتيب اللي بيثبّت الدفعات (آخره مفتاح مش بيتكرر، و- في الأول = تنازلي، والفاضي الأول) */
const LISTS: Record<string, string[] | undefined> = {
  items_stock: ['kind', 'name', 'id'],
  customers_owed: ['customer_id'],
  customer_money: ['customer_id'],
  party_balances: ['-balance', 'party_type', 'account', 'party_id'],
  cheques_list: ['-settled_at', 'due_date', 'created_at', 'id'], // المنتظر الأول (مالوش تاريخ صرف)
  plans_overview: ['next_due', 'created_at', 'plan_id'],
  used_devices_list: ['-bought_at', 'id'],
  attendance_report: ['-clock_in', 'id'],
  cashbox_daily: ['day', 'cashbox'],
  items_sold30: ['item_id'],
  items_usage30: ['item_id'],
};

/**
 * بينادي دالة في قاعدة البيانات وبيرمي الخطأ لو فشلت.
 * B: لو العملية على خزنة، بتتسجل في فرع الخزنة دي (مش لازم يكون الفرع المعروض)، و branch بيحدد الفرع صراحة.
 */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}, o: { branch?: string | null } = {}): Promise<T> {
  // خزنة فاضية (القايمة لسه ما وصلتش): رسالة واضحة بدل خطأ 400 من السيرفر
  if (args.p_cashbox === '') throw { message: 'E_BAD_ACCOUNT', code: 'P0001' };
  const b = o.branch ?? branchOfOp(args);
  // C3: لو العملية محتاجة كلمة السر الرئيسية، بتتسأل وبتتعاد مرة واحدة
  return withMaster(async () => {
    const keys = LISTS[fn];
    const send = () => {
      const q = supabase.rpc(fn, args, keys && { count: 'exact' });
      return b && getBranchHeader() ? q.setHeader(BRANCH_HEADER, b) : q;
    };
    let q = send();
    const print = opPrint(fn, args);
    if (print) q = q.setHeader(OP_PRINT_HEADER, print);
    const { data, error, count } = await q;
    // القايمة أطول من حد السيرفر: كلها على دفعات بترتيب ثابت
    if (keys && !error && Array.isArray(data) && (count ?? 0) > data.length) {
      const all = await allRows<Record<string, unknown>>((from, to) => keys.reduce((s, k) => (k[0] === '-' ? s.order(k.slice(1), { ascending: false, nullsFirst: true }) : s.order(k)), send()).range(from, to), (r) => keys.map((k) => r[k.replace('-', '')]).join('|'));
      return all.rows as T;
    }
    // الرد ضاع: العملية ممكن تكون اتسجلت، والرسالة بتقول كده (نفس الرقم ما بيتكررش)
    if (error) throw mayBeRecorded(fn, args) && isNetworkError(error) ? Object.assign(error, { unsure: true }) : error;
    return data as T;
  });
}

/** id جديد لكل عملية من التطبيق (نفس العملية لو اتبعتت مرتين ما تتسجلش مرتين) */
export const opId = () => crypto.randomUUID();

/** اسم الحساب: المضاف بالاسم اللي اتكتب، والأساسي مترجم. ولو المحل فيه فروع: الخزنة باسم فرعها */
export function useAccountName() {
  const { t } = useTranslation();
  const br = useBranch();
  return (a: { code: string | null; name: string | null; method?: string | null; branch_id?: string | null } | null | undefined) => {
    if (!a) return '';
    const bn = br.multi && a.branch_id ? br.name(a.branch_id) : '';
    // خزنة اتعملت مع فرع جديد: اسمها اسم الفرع، فبتتعرض بطريقة الدفع + الفرع
    if (bn && a.name === bn && a.method) return `${t(`payments.${a.method}`, { defaultValue: a.method })} · ${bn}`;
    const base = a.name || t(`ledger.acc.${a.code}`, { defaultValue: a.code ?? '' });
    return bn ? `${base} · ${bn}` : base;
  };
}

/** خزن فرع معيّن (null = كل الخزن: محل بفرع واحد، أو تحويل بين الفروع) */
export function cashboxesFor<T extends { branch_id?: string | null }>(list: T[], branch: string | null | undefined): T[] {
  if (!branch) return list;
  return list.filter((c) => !c.branch_id || c.branch_id === branch);
}

/**
 * الخزن اللي ينفع تستقبل فلوس: خزن الفرع الشغال بس، فأول خزنة بتتختار لوحدها عمرها ما تبقى بتاعة فرع تاني.
 * branch: فرع معيّن بدل الشغال (فرع الجهاز أو الشيك). null = كل الخزن.
 */
export async function loadCashboxes(branch?: string | null): Promise<Cashbox[]> {
  const list = await loadAllCashboxes();
  return cashboxesFor(list, branch === undefined ? getBranchHeader() : branch);
}

/** الخزنة المختارة لو لسه في القايمة المعروضة، وإلا أول واحدة: اختيار من فتحة فاتت على فرع تاني ما بيتبعتش أبدًا */
export const pickBox = (list: { id: string }[] | null | undefined, chosen: string): string => (list?.some((c) => c.id === chosen) ? chosen : (list?.[0]?.id ?? ''));

/** كل الخزن من كل الفروع (التحويل بين الخزن، أو لما الفرع بيتحدد بعدين) */
export async function loadAllCashboxes(): Promise<Cashbox[]> {
  // البند 14: آخر قايمة خزن بتتحفظ على الجهاز، فالبيع والدفعة من غير نت بيتسجلوا على خزنة صح
  try {
    const { data, error } = await supabase.from('accounts').select('id, code, name, method, holder_id, active, branch_id').eq('kind', 'cash').eq('active', true).is('deleted_at', null).order('created_at');
    if (error) throw error;
    const list = sortCashboxes((data ?? []) as Cashbox[]);
    rememberCashboxes(list);
    void cacheSet(localDb(), 'cashboxes', list).catch(() => undefined);
    return list;
  } catch (e) {
    const c = await cacheGet<Cashbox[]>(localDb(), 'cashboxes').catch(() => null);
    if (c) {
      rememberCashboxes(c.value);
      return c.value;
    }
    throw e;
  }
}

/** ترتيب ثابت للخزن: كاش الدرج الأول، وبعدين باقي الأساسية بالترتيب ده، وبعدين المضافة. خزن الفروع التانية من غير كود، فبتترتب بطريقة الدفع (الكاش الأول برضه) */
const CASH_ORDER = ['cash_cash', 'cash_wallet', 'cash_instapay', 'cash_bank_transfer', 'cash_card', 'cash_installments'];
export function sortCashboxes<T extends { code: string | null; method?: string | null }>(list: T[]): T[] {
  const n = CASH_ORDER.length;
  const at = (code: string) => (CASH_ORDER.includes(code) ? CASH_ORDER.indexOf(code) : n);
  const rank = (c: T) => (c.code && at(c.code) < n ? at(c.code) : n + at(`cash_${c.method}`));
  return [...list].sort((a, b) => rank(a) - rank(b));
}
