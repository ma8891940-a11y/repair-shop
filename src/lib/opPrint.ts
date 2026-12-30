/** هيدر بصمة العملية: ledger_idem (0111) بتقارنه، فنفس رقم العملية ببيانات تانية بيترفض (E_OP_CHANGED) بدل ما يرجّع القديم كأنه الجديد */
export const OP_PRINT_HEADER = 'x-op-print';

/** بصمة قصيرة ثابتة للدالة وبياناتها (مش سر ولا توقيع: للمقارنة بس). null = الدالة من غير رقم عملية */
export function opPrint(fn: string, args: Record<string, unknown>): string | null {
  if (!isOp(args)) return null;
  // الموافقة على الزيادة مش من بيانات العملية: نفس الدفعة بعد الموافقة هي هي
  const s = JSON.stringify([fn, { ...args, p_allow_overpay: undefined }]);
  return [1, 2].map((seed) => cyrb53(s, seed)).join('-');
}

/** عملية ليها رقم ثابت (p_id أو p_op، أو رقم القيد الجديد في التعديل) */
export const isOp = (args: Record<string, unknown>) => Boolean(args.p_id || args.p_op || (args.p_new as { id?: unknown } | undefined)?.id);

/** قراءات بتاخد p_id بتاع سجل موجود: مفيش حاجة بتتسجل، فقطع النت فيها رسالته العادية */
const READS = new Set(['statement', 'party_link_info', 'get_backup', 'signature_request_state']);
/** كتابة ليها رقم: لو الرد ضاع ممكن تكون اتسجلت */
export const mayBeRecorded = (fn: string, args: Record<string, unknown>) => isOp(args) && !READS.has(fn);

function cyrb53(str: string, seed: number): string {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
