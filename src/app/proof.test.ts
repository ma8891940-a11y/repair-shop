import { beforeEach, describe, expect, it, vi } from 'vitest';

// الطرق التلاتة حسب اللي القاعدة تعرفه (القسم 3d): من غير ملفات SQL، وبعد 0106 بس، وبعد 0107
type Res = { data?: unknown; error: { code?: string; message: string } | null };
const calls: unknown[][] = [];
let answer: (kind: 'rpc' | 'update', name: string, body: Record<string, unknown>) => Res = () => ({ error: null });
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (name: string, body: Record<string, unknown> = {}) => {
      calls.push([name, body]);
      return Promise.resolve(answer('rpc', name, body));
    },
    from: () => ({
      update: (body: Record<string, unknown>) => ({
        eq: () => {
          calls.push(['update', body]);
          return Promise.resolve(answer('update', '', body));
        },
      }),
    }),
  },
}));
vi.mock('./ledgerApi', () => ({
  rpc: async (name: string, body: Record<string, unknown>) => {
    calls.push([name, body]);
    const r = answer('rpc', name, body);
    if (r.error) throw r.error;
    return r.data;
  },
}));
const { deliverDevice, deliverOnCredit, proofColumns, proofReady, EMPTY_PROOF } = await import('./proof');

const OFF = { schema: false, rpc: false, remote: false };
const HALF = { schema: true, rpc: false, remote: false };
const ON = { schema: true, rpc: true, remote: true };
const drawn = { ...EMPTY_PROOF, signature: 'png' };
const typed = { ...EMPTY_PROOF, kind: 'typed' as const, name: ' منى ', agreed: true };
const gone = { error: { code: 'PGRST202', message: 'Could not find the function' } };
const named = (n: string) => calls.filter((c) => c[0] === n);

beforeEach(() => {
  calls.length = 0;
  answer = () => ({ error: null });
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
});

describe('إثبات العميل', () => {
  it('الاسم: من حرفين لـ 120 وعلامة الموافقة. والتوقيع: صورة', () => {
    expect(proofReady(EMPTY_PROOF)).toBe(false);
    expect(proofReady(drawn)).toBe(true);
    expect(proofReady(typed)).toBe(true);
    expect(proofReady({ ...typed, agreed: false })).toBe(false);
    expect(proofReady({ ...typed, name: ' م ' })).toBe(false);
    expect(proofReady({ ...typed, name: 'م'.repeat(121) })).toBe(false);
  });

  it('قبل 0106 مفيش أي عمود جديد بيتبعت، وبعده إثبات واحد بس', () => {
    expect(proofColumns('intake', drawn, OFF)).toEqual({ intake_signature: 'png' });
    expect(proofColumns('intake', drawn, HALF)).toEqual({ intake_signature: 'png', intake_attestation: 'drawn', intake_attestation_name: null });
    expect(proofColumns('delivery', typed, ON)).toEqual({ delivery_signature: null, delivery_attestation: 'typed', delivery_attestation_name: 'منى' });
  });

  it('التسليم قبل 0107: الحالة وبعدها الإثبات. لو الإثبات فشل: رسالة صريحة مش نجاح', async () => {
    await deliverDevice('d', drawn, OFF);
    expect(calls).toEqual([['update', { status: 'delivered' }], ['update', { delivery_signature: 'png' }]]);
    answer = (k, _n, b) => (k === 'rpc' || 'status' in b ? { error: null } : { error: { message: 'boom' } });
    await expect(deliverDevice('d', drawn, HALF)).rejects.toEqual({ message: 'E_PROOF_UNSAVED' });
    await expect(deliverOnCredit('d', drawn, HALF, false)).rejects.toEqual({ message: 'E_PROOF_UNSAVED' });
    // المحاولة التانية بتحفظ الإثبات بس، من غير تسليم تاني
    calls.length = 0;
    answer = () => ({ error: null });
    await deliverOnCredit('d', drawn, HALF, true);
    expect(calls.map((c) => c[0])).toEqual(['update']);
  });

  it('التسليم بعد 0107: طلب واحد فيه الإثبات، ومرتجع الضمان من غير إثبات', async () => {
    await deliverDevice('d', typed, ON);
    await deliverDevice('d', null, ON);
    await deliverOnCredit('d', drawn, ON, false);
    expect(calls).toEqual([
      ['deliver_device', { p_device: 'd', p_signature: null, p_attestation: 'typed', p_name: 'منى' }],
      ['deliver_device', { p_device: 'd' }],
      ['deliver_on_credit', { p_device: 'd', p_signature: 'png', p_attestation: 'drawn', p_name: null }],
    ]);
  });

  it('الدالة لسه ما ظهرتش: محاولة تانية، وبعدها الحالة والإثبات في جملة واحدة. والآجل: حدّث الصفحة', async () => {
    answer = (k) => (k === 'rpc' ? gone : { error: null });
    await deliverDevice('d', drawn, ON);
    expect(named('deliver_device')).toHaveLength(2);
    expect(named('update')).toEqual([['update', { status: 'delivered', delivery_signature: 'png', delivery_attestation: 'drawn', delivery_attestation_name: null }]]);
    calls.length = 0;
    await expect(deliverOnCredit('d', drawn, ON, false)).rejects.toEqual({ message: 'E_RELOAD_PAGE' });
    expect(named('deliver_on_credit')).toHaveLength(2);
    expect(named('update')).toHaveLength(0);
  });

  it('0107 اتشغّل والبرنامج مفتوح: الرفض بيخليه يسأل تاني ويكمّل بالدالة الجديدة، وأي رفض تاني بيطلع زي ما هو', async () => {
    answer = (_k, n) => (n === 'proof_caps' ? { data: ON, error: null } : n === 'deliver_device' ? { error: null } : { error: { message: 'E_SIGNATURE_REQUIRED' } });
    await deliverDevice('d', drawn, OFF);
    expect(named('deliver_device')).toHaveLength(1);
    answer = () => ({ error: { message: 'E_UNPAID' } });
    await expect(deliverDevice('d', drawn, OFF)).rejects.toMatchObject({ message: 'E_UNPAID' });
    await expect(deliverDevice('d', drawn, ON)).rejects.toMatchObject({ message: 'E_UNPAID' });
  });
});
