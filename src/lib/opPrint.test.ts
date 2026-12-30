import { describe, expect, it } from 'vitest';
import { mayBeRecorded, opPrint } from './opPrint';

describe('بصمة العملية', () => {
  const a = { p_id: 'x', p_amount: 1000, p_note: null };
  it('نفس البيانات نفس البصمة، وأي تغيير بصمة تانية', () => {
    expect(opPrint('record_expense', { ...a })).toBe(opPrint('record_expense', { ...a }));
    const all = [opPrint('record_expense', a), opPrint('record_expense', { ...a, p_amount: 2000 }), opPrint('record_expense', { ...a, p_note: 'إيجار' }), opPrint('owner_drawing', a)];
    expect(new Set(all).size).toBe(4);
    for (const p of all) expect(p).toMatch(/^[a-z0-9]{1,12}-[a-z0-9]{1,12}$/);
  });
  it('الموافقة على الزيادة مش بتغيّر البصمة', () => {
    expect(opPrint('record_payment', { ...a, p_allow_overpay: true })).toBe(opPrint('record_payment', a));
  });
  it('القراءة بـ p_id مش «ممكن تكون اتسجلت»', () => {
    expect(mayBeRecorded('statement', a)).toBe(false);
    expect(mayBeRecorded('use_part', a)).toBe(true);
    expect(mayBeRecorded('items_stock', {})).toBe(false);
  });
  it('تعديل قيد وعملية الشيك ليهم بصمة، والقراءة من غيرها', () => {
    expect(opPrint('edit_entry', { p_entry: 'e', p_new: { id: 'n', amount: 1 } })).not.toBeNull();
    expect(opPrint('cheque_clear', { p_op: 'o' })).not.toBeNull();
    expect(opPrint('items_stock', {})).toBeNull();
  });
});
