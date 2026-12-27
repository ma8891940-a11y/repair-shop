/**
 * 50.7د: بيانات تجريبية ثابتة لمعاينة المصمم والطباعة التجريبية في محل لسه ما سجّلش أي جهاز أو بيع أو سند أو صنف.
 * `/print/<نوع>/sample`: من غير أي قراية أو كتابة في قاعدة البيانات (القالب والطابعة بس من المحل). المبالغ بالقروش.
 */
import type { Customer, Device, DeviceCost } from '../../lib/types';
import type { Statement } from '../ledgerApi';

export const SAMPLE_ID = 'sample';
type T = (k: string) => string;
const AT = '2026-01-15T10:30:00Z';

export function sampleDevice(t: T, branchId: string | null | undefined) {
  const s = (k: string) => t(`printTest.sample.${k}`);
  const d: Device = {
    id: SAMPLE_ID, shop_id: SAMPLE_ID, branch_id: branchId ?? undefined, customer_id: SAMPLE_ID,
    order_no: s('orderNo'), brand: 'Samsung', model: 'A54', imei: s('imei'), color: null, accessories: [],
    issue: s('issue'), cosmetic_condition: null, status: 'received', received_by: null, received_at: AT,
    delivered_at: null, tracking_token: SAMPLE_ID, warranty_days: null, warranty_until: null, intake_signature: null,
    intake_attestation: 'typed', delivery_attestation: 'typed',
  };
  const c = { id: SAMPLE_ID, name: s('customer'), phone: s('phone') } as Customer;
  const k = { id: SAMPLE_ID, device_id: SAMPLE_ID, estimated_cost: 150000, final_cost: 150000 } as DeviceCost;
  return { d, c, k, names: { intake: c.name, delivery: c.name }, parts: [{ item_id: SAMPLE_ID, name: s('parts').replace(/ × \d+$/, ''), qty: 1 }], money: { final: 150000, paid: 50000, due: 100000 } };
}

export function sampleStatement(): Statement {
  const move = (n: number, amount: number, balance: number, source_type: 'payment' | 'sale' | 'expense') => ({
    entry_id: `${SAMPLE_ID}-${n}`, entry_no: n, at: AT, source_type, source_id: null, device_id: null, order_no: null,
    memo: null, by: null, account: null, amount, balance, reversed: false, reverses: null,
  });
  return { opening: 100000, moves: [move(1, 50000, 150000, 'payment'), move(2, 25000, 175000, 'sale'), move(3, -30000, 145000, 'expense')] } as Statement;
}

export function sampleVoucher(t: T) {
  return {
    e: { id: SAMPLE_ID, entry_no: 1024, occurred_at: AT, source_type: 'payment', memo: t('printTest.sample.memo'), branch_id: null },
    receipt: true, amount: 25050, party: t('printTest.sample.party'), cashbox: t('printTest.sample.cashbox'), method: 'cash', cancelledBy: null as number | null,
  };
}

export function sampleSale(t: T) {
  return {
    entry_no: 1024, at: AT, memo: null, branch_id: null, legacy: false,
    lines: [
      { name: t('printTest.sample.itemName'), qty: 1, price: 30000, amount: 30000 },
      { name: t('printTest.sample.lines').replace(/ × \d+$/, ''), qty: 2, price: 7500, amount: 15000 },
    ],
    total: 45000, paid: 45000, due: 0, customer: t('printTest.sample.customer'), phone: t('printTest.sample.phone'), cancelled_by: null,
  };
}

export const sampleItem = (t: T) => ({ id: SAMPLE_ID, name: t('printTest.sample.itemName'), barcode: '6221234567891', sale_price: 30000 });
