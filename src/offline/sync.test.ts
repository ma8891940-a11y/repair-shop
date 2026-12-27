import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// إثبات العميل مع الاستلام اللي اتسجل من غير نت: بيوصل زي ما هو، وبيتشال بس لو القاعدة لسه ما تعرفش أعمدته (قبل 0106)
type Err = { code?: string; message: string } | null;
const inserts: { table: string; row: Record<string, unknown> }[] = [];
let answer: (table: string, row: Record<string, unknown>) => Err = () => null;
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        inserts.push({ table, row });
        return Promise.resolve({ error: answer(table, row) });
      },
    }),
  },
}));
const { runItem } = await import('./sync');
const { LocalDB, enqueue, failedItems, flush, retryFailed } = await import('./outbox');
const { EMPTY_PROOF, queuedProof } = await import('../app/proof');

const typed = { ...EMPTY_PROOF, kind: 'typed' as const, name: ' منى ', agreed: true };
const drawn = { ...EMPTY_PROOF, signature: 'png' };
const TYPED = { intake_signature: null, intake_attestation: 'typed', intake_attestation_name: 'منى' };
const unknownColumn = { code: 'PGRST204', message: "Could not find the 'intake_attestation' column of 'devices' in the schema cache" };
const devices = () => inserts.filter((x) => x.table === 'devices').map((x) => x.row);

let n = 0;
let db: InstanceType<typeof LocalDB>;
beforeEach(async () => {
  inserts.length = 0;
  answer = () => null;
  db = new LocalDB(`sync-${++n}`);
  await db.open();
});
const queue = (proof: typeof typed | typeof drawn) => enqueue(db, 'intake', 'd1', { customer: null, device: { id: 'd1', model: 'A35', ...queuedProof('intake', proof) }, cost: { id: 'c1' }, check: null, route: null, lock: null });

describe('استلام من غير نت: الإثبات في الطابور', () => {
  it('الطريقة والاسم في الطابور دايمًا، حتى لو proof_caps عمره ما اتحفظ على الجهاز', async () => {
    await queue(typed);
    expect((await db.outbox.get('d1'))?.payload.device).toMatchObject(TYPED);
    expect(queuedProof('intake', drawn)).toEqual({ intake_signature: 'png', intake_attestation: 'drawn', intake_attestation_name: null });
  });

  it('القاعدة تعرف الإثبات: بيوصل كله من أول مرة والطابور بيفضى', async () => {
    await queue(typed);
    expect(await flush(db, runItem)).toEqual({ sent: 1, failed: 0, stopped: false });
    expect(devices()).toEqual([{ id: 'd1', model: 'A35', ...TYPED }]);
  });

  it('القاعدة لسه ما تعرفش العمود (PGRST204): محاولة واحدة كمان من غير العمودين، والصورة بتفضل', async () => {
    answer = (_t, row) => ('intake_attestation' in row ? unknownColumn : null);
    await queue(drawn);
    expect(await flush(db, runItem)).toMatchObject({ sent: 1, failed: 0 });
    expect(devices()).toHaveLength(2);
    expect(devices()[1]).toEqual({ id: 'd1', model: 'A35', intake_signature: 'png' });
  });

  it.each([
    ['رفض من القاعدة', { code: 'P0001', message: 'E_SIGNATURE_REQUIRED' }],
    ['عمود تاني مش معروف', { code: 'PGRST204', message: "Could not find the 'pickup_on' column of 'devices' in the schema cache" }],
  ])('%s: الإثبات ما بيتشالش، والعملية بتفضل "فشل" وفيها الإثبات للمحاولة الجاية', async (_n, err) => {
    answer = (t) => (t === 'devices' ? err : null);
    await queue(typed);
    expect(await flush(db, runItem)).toMatchObject({ sent: 0, failed: 1 });
    expect(devices()).toEqual([{ id: 'd1', model: 'A35', ...TYPED }]);
    expect((await failedItems(db))[0].payload.device).toMatchObject(TYPED);
    answer = () => null;
    await retryFailed(db);
    expect(await flush(db, runItem)).toMatchObject({ sent: 1, failed: 0 });
    expect(devices()[1]).toMatchObject(TYPED);
  });
});
