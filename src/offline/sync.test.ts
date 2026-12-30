import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// إثبات العميل مع الاستلام اللي اتسجل من غير نت: بيوصل زي ما هو، وبيتشال بس لو القاعدة لسه ما تعرفش أعمدته (قبل 0106)
type Err = { code?: string; message: string } | null;
const inserts: { table: string; row: Record<string, unknown> }[] = [];
let answer: (table: string, row: Record<string, unknown>) => Err = () => null;
const rpcs: Record<string, unknown>[] = [];
let rpcAnswer: (args: Record<string, unknown>) => Err = () => null;
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (_name: string, args: Record<string, unknown>) => {
      rpcs.push(args);
      return Promise.resolve({ error: rpcAnswer(args) });
    },
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        inserts.push({ table, row });
        return Promise.resolve({ error: answer(table, row) });
      },
    }),
  },
}));
const { runItem, sendAs } = await import('./sync');
const { LocalDB, approveOverpay, enqueue, failedItems, flush, retryFailed } = await import('./outbox');
const { EMPTY_PROOF, queuedProof } = await import('../app/proof');

const typed = { ...EMPTY_PROOF, kind: 'typed' as const, name: ' منى ', agreed: true };
const drawn = { ...EMPTY_PROOF, signature: 'png' };
const TYPED = { intake_signature: null, intake_attestation: 'typed', intake_attestation_name: 'منى' };
const unknownColumn = { code: 'PGRST204', message: "Could not find the 'intake_attestation' column of 'devices' in the schema cache" };
const devices = () => inserts.filter((x) => x.table === 'devices').map((x) => x.row);

const ME = { ref: 'p', shopId: 's', userId: 'u1' };
let n = 0;
let db: InstanceType<typeof LocalDB>;
beforeEach(async () => {
  inserts.length = 0;
  answer = () => null;
  rpcs.length = 0;
  rpcAnswer = () => null;
  db = new LocalDB(`sync-${++n}`);
  await db.open();
});
const queue = (proof: typeof typed | typeof drawn) => enqueue(db, ME, 'intake', 'd1', { customer: null, device: { id: 'd1', model: 'A35', ...queuedProof('intake', proof) }, cost: { id: 'c1' }, check: null, route: null, lock: null });

describe('استلام من غير نت: الإثبات في الطابور', () => {
  it('الطريقة والاسم في الطابور دايمًا، حتى لو proof_caps عمره ما اتحفظ على الجهاز', async () => {
    await queue(typed);
    expect((await db.outbox.get('d1'))?.payload.device).toMatchObject(TYPED);
    expect(queuedProof('intake', drawn)).toEqual({ intake_signature: 'png', intake_attestation: 'drawn', intake_attestation_name: null });
  });

  it('القاعدة تعرف الإثبات: بيوصل كله من أول مرة والطابور بيفضى', async () => {
    await queue(typed);
    expect(await flush(db, ME, (i) => runItem(i))).toEqual({ sent: 1, failed: 0, stopped: false });
    expect(devices()).toEqual([{ id: 'd1', model: 'A35', ...TYPED }]);
  });

  it('القاعدة لسه ما تعرفش العمود (PGRST204): محاولة واحدة كمان من غير العمودين، والصورة بتفضل', async () => {
    answer = (_t, row) => ('intake_attestation' in row ? unknownColumn : null);
    await queue(drawn);
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 1, failed: 0 });
    expect(devices()).toHaveLength(2);
    expect(devices()[1]).toEqual({ id: 'd1', model: 'A35', intake_signature: 'png' });
  });

  it.each([
    ['رفض من القاعدة', { code: 'P0001', message: 'E_SIGNATURE_REQUIRED' }],
    ['عمود تاني مش معروف', { code: 'PGRST204', message: "Could not find the 'pickup_on' column of 'devices' in the schema cache" }],
  ])('%s: الإثبات ما بيتشالش، والعملية بتفضل "فشل" وفيها الإثبات للمحاولة الجاية', async (_n, err) => {
    answer = (t) => (t === 'devices' ? err : null);
    await queue(typed);
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 0, failed: 1 });
    expect(devices()).toEqual([{ id: 'd1', model: 'A35', ...TYPED }]);
    expect((await failedItems(db, ME))[0].payload.device).toMatchObject(TYPED);
    answer = () => null;
    await retryFailed(db, ME);
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 1, failed: 0 });
    expect(devices()[1]).toMatchObject(TYPED);
  });
});

describe('0110: دفعة من غير نت بتتبعت بوقت تحصيلها', () => {
  const AT = Date.UTC(2026, 11, 27, 8);
  const pay = { p_id: 'p', p_amount: 5000 };
  const sent = { ...pay, p_collected_at: '2026-12-27T08:00:00.000Z' };

  it('الوقت = لحظة التسجيل على الجهاز، وبيفضل هو بعد الرفض والموافقة على الزيادة', async () => {
    rpcAnswer = (a) => (a.p_allow_overpay ? null : { code: 'P0001', message: 'E_OVERPAY:2000' });
    await enqueue(db, ME, 'payment', 'p', pay, AT);
    await flush(db, ME, (i) => runItem(i));
    await approveOverpay(db, ME, 'p');
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 1, failed: 0 });
    expect(rpcs).toEqual([sent, { ...sent, p_allow_overpay: true }]);
  });

  it('القاعدة أقدم من 0110 (PGRST202): محاولة واحدة من غير الوقت. وأي رفض تاني ما بيتعادش', async () => {
    rpcAnswer = (a) => ('p_collected_at' in a ? { code: 'PGRST202', message: 'Could not find the function' } : null);
    await enqueue(db, ME, 'payment', 'p', pay, AT);
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 1, failed: 0 });
    expect(rpcs).toEqual([sent, pay]);
    rpcs.length = 0;
    rpcAnswer = () => ({ code: 'P0001', message: 'E_SHIFT_REQUIRED:0:cash_cash:cash:' });
    await enqueue(db, ME, 'payment', 'q', pay, AT);
    expect(await flush(db, ME, (i) => runItem(i))).toMatchObject({ sent: 0, failed: 1 });
    expect(rpcs).toEqual([sent]);
  });
});

describe('كل عملية بدخول صاحبها', () => {
  it('حد تاني دخل من تبويب تاني في نص الإرسال: الباقي بيقف وبيفضل مستني، وما بيتعلّمش فشل', async () => {
    for (const id of ['a', 'b']) await enqueue(db, ME, 'note', id, { id });
    let user = 'u1';
    const sent: [string, string][] = [];
    const run = sendAs(ME, async () => ({ userId: user, token: `t-${user}` }), async (i, token) => {
      sent.push([i.id, token]);
      user = 'u2';
      return { ok: true };
    });
    expect(await flush(db, ME, run)).toEqual({ sent: 1, failed: 0, stopped: true });
    expect(sent).toEqual([['a', 't-u1']]);
    expect(await db.outbox.get('b')).toMatchObject({ status: 'pending', lastError: 'E_SESSION_CHANGED' });
    // خرج خالص
    expect(await flush(db, ME, sendAs(ME, async () => null, async () => ({ ok: true })))).toMatchObject({ sent: 0, stopped: true });
  });
});
