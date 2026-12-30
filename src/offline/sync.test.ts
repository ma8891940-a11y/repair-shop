import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpKind } from './outbox';

// إثبات العميل مع الاستلام اللي اتسجل من غير نت: بيوصل زي ما هو، وبيتشال بس لو القاعدة لسه ما تعرفش أعمدته (قبل 0106)
type Err = { code?: string; message: string } | null;
const inserts: { table: string; row: Record<string, unknown> }[] = [];
let answer: (table: string, row: Record<string, unknown>) => Err = () => null;
let existing: { id: string } | null = null;
const updates: { table: string; row: Record<string, unknown> }[] = [];
/** جداول التعديل فيها ما بيلاقيش صف (الصلاحية أو الحالة ما تسمحش) */
let locked: string[] = [];
const rpcs: Record<string, unknown>[] = [];
let rpcAnswer: (args: Record<string, unknown>) => Err = () => null;
const tokens: (string | undefined)[] = [];
/** طلب PostgREST: بيسجّل الـ Authorization بتاعه وقت التنفيذ */
function request<T extends object>(value: () => T) {
  let auth: string | undefined;
  const q: Record<string, unknown> = {
    setHeader: (k: string, v: string) => ((auth = k === 'Authorization' ? v : auth), q),
    then: (ok: (v: T) => unknown, no: (e: unknown) => unknown) => (tokens.push(auth), Promise.resolve(value()).then(ok, no)),
  };
  for (const k of ['eq', 'is', 'select', 'maybeSingle']) q[k] = () => q;
  return q;
}
vi.mock('../lib/supabase', () => ({
  PHOTO_BUCKET: 'photos',
  supabase: {
    rpc: (_name: string, args: Record<string, unknown>) =>
      request(() => {
        rpcs.push(args);
        return { error: rpcAnswer(args) };
      }),
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) =>
        request(() => {
          inserts.push({ table, row });
          return { error: answer(table, row) };
        }),
      update: (row: Record<string, unknown>) =>
        request(() => {
          updates.push({ table, row });
          return { data: locked.includes(table) ? [] : [{ id: 'x' }], error: null };
        }),
      upsert: () => request(() => ({ error: null })),
      select: () => request(() => ({ data: table === 'devices' ? existing : null, count: 0, error: null })),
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
  updates.length = 0;
  locked = [];
  answer = () => null;
  existing = null;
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

describe('الجهاز اتسجل خلاص والباقي في الطابور (K6)', () => {
  it('ما بيتضافش تاني (حد الباقة كان هيرفضه)، والتكلفة وكلمة السر بيوصلوا حتى لو المسار اترفض', async () => {
    existing = { id: 'd1' };
    answer = (table) => (table === 'devices' || table === 'customers' ? { message: 'E_PLAN_LIMIT' } : null);
    rpcAnswer = (a) => ('p_route' in a ? { message: 'E_FORBIDDEN' } : null);
    const payload = { customer: { id: 'c', phone: '010' }, device: { id: 'd1' }, cost: { id: 'k' }, check: null, route: 'r', lock: { p_kind: 'pin', p_value: '1' } };
    expect(await runItem({ id: 'd1', seq: 1, kind: 'intake', payload, createdAt: 0, tries: 0, status: 'pending', owner: ME })).toMatchObject({ ok: false, network: false, error: 'E_FORBIDDEN' });
    expect(inserts.map((x) => x.table)).toEqual(['device_costs']);
    expect(rpcs[0]).toMatchObject({ p_device_id: 'd1', p_kind: 'pin' });
  });

  // المراجعة التانية لـ K6: الموظف صلّح الموديل والتكلفة بعد محاولة وقعت، والحفظ التاني راح للطابور
  const edited = { customer: { id: 'c', phone: '010', name: 'منى', area: null }, device: { id: 'd1', customer_id: 'c', model: 'S24' }, cost: { id: 'k', estimated_cost: 90000 }, check: null, route: null, lock: null, edited: true };
  const send = () => runItem({ id: 'd1', seq: 1, kind: 'intake', payload: edited, createdAt: 0, tries: 0, status: 'pending', owner: ME });
  it('التعديل بين المحاولتين بيوصل، والجهاز ما بيتنقلش لعميل تاني', async () => {
    existing = { id: 'd1' };
    expect(await send()).toEqual({ ok: true });
    expect(updates).toEqual([
      { table: 'devices', row: { model: 'S24' } },
      { table: 'device_costs', row: { estimated_cost: 90000 } },
      { table: 'customers', row: { name: 'منى', area: null } },
    ]);
  });
  it('لو التعديل ما ينفعش (الجهاز اتحرك أو مفيش صلاحية) الموظف بيعرف', async () => {
    existing = { id: 'd1' };
    locked = ['devices'];
    expect(await send()).toMatchObject({ ok: false, network: false, error: 'E_INTAKE_KEPT' });
  });
});

describe('دخول صاحب العملية على كل خطوة', () => {
  const D = 'dev';
  it.each<[OpKind, Record<string, unknown>, number]>([
    ['intake', { customer: { id: 'c', phone: '010' }, device: { id: D }, cost: { id: 'k' }, check: { id: 'h' }, route: 'r', lock: { p_kind: 'pin', p_value: '1' } }, 8],
    ['status', { device: D, status: 'ready' }, 1],
    ['payment', { p_id: 'p' }, 1],
    ['cost', { id: 'k', device_id: D }, 2],
    ['note', { id: 'n' }, 1],
    ['check', { id: 'h' }, 1],
    ['sale', { p_id: 's' }, 1],
    ['list', { op: 'add', row: { id: 'l', list: 'brands' }, seed: [{ id: 'x' }] }, 3],
    ['list', { op: 'remove', list: 'brands', value: 'v', seed: [{ id: 'x' }] }, 3],
  ])('%s', async (kind, payload, n) => {
    tokens.length = 0;
    expect(await runItem({ id: 'i', seq: 1, kind, payload, createdAt: 0, tries: 0, status: 'pending', owner: ME }, 'TOK')).toEqual({ ok: true });
    expect(tokens).toEqual(Array(n).fill('Bearer TOK'));
  });

  it('الدخول خلص وقته في النص: مستنية مش مرفوضة، والمحاولة الجاية بتكمّل', async () => {
    await enqueue(db, ME, 'payment', 'p', { p_id: 'p' });
    rpcAnswer = () => ({ code: 'PGRST303', message: 'JWT expired' });
    expect(await flush(db, ME, (i) => runItem(i, 'OLD'))).toEqual({ sent: 0, failed: 0, stopped: true });
    rpcAnswer = () => null;
    expect(await flush(db, ME, (i) => runItem(i, 'NEW'))).toMatchObject({ sent: 1 });
  });
});
