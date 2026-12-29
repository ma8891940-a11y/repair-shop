import { rpc, type Cashbox } from '../ledgerApi';

/** الوردية زي ما القاعدة بترجّعها (0104): الأسماء جاهزة، والمبالغ بالقروش */
export interface ShiftInfo {
  id: string;
  cashbox_id: string;
  opened_by: string | null;
  opened_at: string;
  opening_count: number;
  closed_by: string | null;
  closed_at: string | null;
  closing_count: number | null;
  expected: number | null;
  difference: number | null;
  status: 'open' | 'closed';
  notes: string | null;
  cash_in: number;
  cash_out: number;
  moves: number;
  /** 0110: دفعات اتحصّلت في الوردية دي واتسجلت بعد قفلها. من زيادة القفلة: late_from_overage، والباقي في درج بعدها */
  late_count: number;
  late_amount: number;
  late_from_overage: number;
}
export type ShiftReport = ShiftInfo & { cashbox: Pick<Cashbox, 'code' | 'name' | 'method' | 'branch_id'> };
export interface DrawerRow extends Pick<Cashbox, 'id' | 'code' | 'name' | 'method' | 'branch_id'> {
  expected: number;
  allow_negative?: boolean;
  cash_limit?: number | null;
  over_limit?: boolean;
  /** null = مفيش وردية مفتوحة. undefined = القاعدة لسه من غير 0104 */
  shift?: ShiftInfo | null;
}

/** الخزن اللي المستخدم مسؤول عنها. الموقع بيتنشر قبل ما ملف SQL يتشغّل، فلحد وقتها الشاشة القديمة تفضل شغالة */
export const loadDrawers = () =>
  rpc<DrawerRow[]>('drawer_shifts').catch((e: { code?: string }) => {
    if (e?.code === 'PGRST202') return rpc<DrawerRow[]>('my_drawers');
    throw e;
  });
