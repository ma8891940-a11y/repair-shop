import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDB, approveOverpay, cacheEpoch, cacheGet, cacheSet, cacheSetSince, cacheWipe, enqueue, failedItems, flush, isDuplicate, isNetworkError, pendingCount, retryFailed, heldWork, type OutboxItem, type Owner, type RunResult } from './outbox';

const ME: Owner = { ref: 'p1', shopId: 'shop-a', userId: 'u1', name: 'منى' };
let db: LocalDB;
let n = 0;
beforeEach(async () => {
  db = new LocalDB(`test-${++n}`);
  await db.open();
});

describe('طابور العمليات بدون نت (outbox)', () => {
  it('نفس العملية لو اتضافت مرتين بتتسجل مرة واحدة', async () => {
    expect(await enqueue(db, ME, 'payment', 'p1', { amount: 100 })).toBe(true);
    expect(await enqueue(db, ME, 'payment', 'p1', { amount: 100 })).toBe(false);
    expect(await pendingCount(db, ME)).toBe(1);
  });

  it('B: كل عملية بتفتكر فرعها، فبتتسجل فيه حتى لو المستخدم بدّل الفرع قبل ما النت يرجع', async () => {
    await enqueue(db, ME, 'sale', 's-a', { p_id: 's-a' }, 1000, 'branch-a');
    await enqueue(db, ME, 'sale', 's-b', { p_id: 's-b' }, 1001, 'branch-b');
    await enqueue(db, ME, 'note', 'n-0', {}, 1002);
    const seen: [string, string | null | undefined][] = [];
    await flush(db, ME, async (i) => {
      seen.push([i.id, i.branch]);
      return { ok: true };
    });
    expect(seen).toEqual([['s-a', 'branch-a'], ['s-b', 'branch-b'], ['n-0', undefined]]);
  });

  it('بيتبعت بنفس ترتيب الإضافة، وبيتشال من الطابور بعد ما يوصل', async () => {
    await enqueue(db, ME, 'intake', 'd1', {}, 1000);
    await enqueue(db, ME, 'status', 's1', {}, 1000);
    await enqueue(db, ME, 'payment', 'p1', {}, 999); // اتعملت قبلهم بالوقت
    const order: string[] = [];
    const r = await flush(db, ME, async (i) => {
      order.push(i.id);
      return { ok: true };
    });
    expect(order).toEqual(['p1', 'd1', 's1']);
    expect(r).toEqual({ sent: 3, failed: 0, stopped: false });
    expect(await pendingCount(db, ME)).toBe(0);
  });

  it('النت قطع في النص: بيقف ويحافظ على الترتيب، ويكمّل من نفس النقطة بعدين', async () => {
    for (const id of ['a', 'b', 'c']) await enqueue(db, ME, 'status', id, {});
    let online = true;
    const sent: string[] = [];
    const run = async (i: OutboxItem): Promise<RunResult> => {
      if (i.id === 'b' && online) {
        online = false;
        return { ok: false, network: true, error: 'Failed to fetch' };
      }
      sent.push(i.id);
      return { ok: true };
    };
    expect(await flush(db, ME, run)).toEqual({ sent: 1, failed: 0, stopped: true });
    expect(await pendingCount(db, ME)).toBe(2);
    expect((await db.outbox.get('b'))?.tries).toBe(1);
    expect(await flush(db, ME, run)).toEqual({ sent: 2, failed: 0, stopped: false });
    expect(sent).toEqual(['a', 'b', 'c']);
  });

  it('رفض نهائي من السيرفر: العملية بتتعلّم "فشل" والباقي بيكمّل، وتقدر تتعاد', async () => {
    await enqueue(db, ME, 'payment', 'x', {});
    await enqueue(db, ME, 'payment', 'y', {});
    const r = await flush(db, ME, async (i) => (i.id === 'x' ? { ok: false, network: false, error: 'E_BAD_AMOUNT' } : { ok: true }));
    expect(r).toEqual({ sent: 1, failed: 1, stopped: false });
    const f = await failedItems(db, ME);
    expect(f.map((x) => [x.id, x.lastError])).toEqual([['x', 'E_BAD_AMOUNT']]);
    expect(await retryFailed(db, ME)).toBe(1);
    expect(await pendingCount(db, ME)).toBe(1);
  });

  it('دفعة اترفضت عشان أكبر من المستحق: الموافقة بترجّعها بنفس الرقم والبيانات + p_allow_overpay، ومرة واحدة بس', async () => {
    const pay = { p_id: 'x', p_customer: 'c', p_cashbox: 'b', p_device: null, p_amount: 5000, p_note: null };
    await enqueue(db, ME, 'payment', 'x', pay, 1000, 'branch-a');
    await enqueue(db, ME, 'payment', 'y', { ...pay, p_id: 'y' });
    const posted = new Set<string>();
    const calls: OutboxItem[] = [];
    const run = async (i: OutboxItem): Promise<RunResult> => {
      calls.push(i);
      if (i.payload.p_allow_overpay !== true) return { ok: false, network: false, error: 'E_OVERPAY:2000' };
      posted.add(i.payload.p_id as string);
      return { ok: true };
    };
    await flush(db, ME, run);
    // الإعادة العادية من غير موافقة بتترفض تاني، وما بتضيفش الموافقة لوحدها
    await retryFailed(db, ME);
    expect(await flush(db, ME, run)).toMatchObject({ sent: 0, failed: 2 });
    calls.length = 0;
    expect(await Promise.all([approveOverpay(db, ME, 'x'), approveOverpay(db, ME, 'x')])).toEqual([true, false]);
    expect(await flush(db, ME, run)).toEqual({ sent: 1, failed: 0, stopped: false });
    expect(calls.map((i) => [i.id, i.branch, i.payload])).toEqual([['x', 'branch-a', { ...pay, p_allow_overpay: true }]]);
    expect([...posted]).toEqual(['x']);
    // التانية لسه مستنية قرار لوحدها
    expect((await failedItems(db, ME)).map((i) => i.id)).toEqual(['y']);
    expect(await approveOverpay(db, ME, 'x')).toBe(false);
  });

  it('الموافقة على الزيادة للدفعة المرفوضة بسبب E_OVERPAY بس', async () => {
    await enqueue(db, ME, 'payment', 'p', { p_id: 'p' });
    expect(await approveOverpay(db, ME, 'p')).toBe(false); // لسه مستنية
    await flush(db, ME, async () => ({ ok: false, network: false, error: 'E_FORBIDDEN' }));
    expect(await approveOverpay(db, ME, 'p')).toBe(false);
    expect((await db.outbox.get('p'))?.payload).toEqual({ p_id: 'p' });
    expect(await approveOverpay(db, ME, 'missing')).toBe(false);
  });

  it('أي خطأ غير متوقع بيتعامل كمشكلة شبكة (مفيش عملية بتضيع)', async () => {
    await enqueue(db, ME, 'intake', 'z', {});
    const r = await flush(db, ME, async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(r.stopped).toBe(true);
    expect(await pendingCount(db, ME)).toBe(1);
  });

  it('رد اتطلب قبل الخروج ووصل بعده ما بيتحفظش على الجهاز', async () => {
    const since = cacheEpoch();
    await cacheSetSince(db, since, 'dash-profit:u:all', { revenue: 1 });
    expect(await cacheGet(db, 'dash-profit:u:all')).not.toBeNull();
    await cacheWipe(db);
    await cacheSetSince(db, since, 'dash-profit:u:all', { revenue: 1 });
    expect(await cacheGet(db, 'dash-profit:u:all')).toBeNull();
    await cacheSetSince(db, cacheEpoch(), 'dash-profit:u:all', { revenue: 2 });
    expect((await cacheGet(db, 'dash-profit:u:all'))?.value).toEqual({ revenue: 2 });
  });
  it('الكاش بيحفظ آخر نسخة ووقتها', async () => {
    await cacheSet(db, 'devices', [{ id: 1 }], 5);
    expect(await cacheGet(db, 'devices')).toEqual({ value: [{ id: 1 }], updatedAt: 5 });
    expect(await cacheGet(db, 'none')).toBeNull();
  });

  it('تمييز أخطاء الشبكة والتكرار', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError({ message: 'E_UNPAID' })).toBe(false);
    expect(isDuplicate({ code: '23505', message: 'duplicate key value' })).toBe(true);
    expect(isDuplicate({ code: '42501' })).toBe(false);
  });

  it('شغل كل واحد بيتبعت بحسابه بس: زميله، ومحل تاني، ومشروع تاني، ومن غير ختم، كلهم بيفضلوا زي ما هم', async () => {
    const other = { mate: { ...ME, userId: 'u2', name: 'سامي' }, shop: { ...ME, shopId: 'shop-b' }, project: { ...ME, ref: 'p0' } };
    await enqueue(db, ME, 'payment', 'mine', {});
    for (const [id, o] of Object.entries(other)) {
      await enqueue(db, o, 'payment', id, { a: id });
      await enqueue(db, o, 'payment', `${id}-failed`, {});
      await db.outbox.update(`${id}-failed`, { status: 'failed', lastError: 'E_OVERPAY:2000' });
    }
    await enqueue(db, ME, 'payment', 'bare', {});
    await db.outbox.update('bare', { owner: undefined });
    const before = (await db.outbox.toArray()).filter((x) => x.id !== 'mine');
    const sent: string[] = [];
    const run = async (i: OutboxItem): Promise<RunResult> => (sent.push(i.id), { ok: true });
    expect(await pendingCount(db, ME)).toBe(1);
    expect(await failedItems(db, ME)).toEqual([]);
    // «ابعت تاني» و«سجّل الدفعة» ما بيلمسوش شغل غيره
    expect(await retryFailed(db, ME)).toBe(0);
    expect(await approveOverpay(db, ME, 'mate-failed')).toBe(false);
    expect(await flush(db, ME, run)).toEqual({ sent: 1, failed: 0, stopped: false });
    expect(sent).toEqual(['mine']);
    expect(await db.outbox.toArray()).toEqual(before);
    // اللي على الجهاز لغيره: زميله بالاسم، والباقي عدد بس
    expect(await heldWork(db, ME)).toEqual({ staff: [{ userId: 'u2', name: 'سامي', n: 2, failed: 1 }], others: 5 });
    // ولما صاحبه يدخل: بيتبعت مرة واحدة
    expect(await flush(db, other.mate, run)).toMatchObject({ sent: 1 });
    expect(await flush(db, other.mate, run)).toMatchObject({ sent: 0 });
    expect(sent).toEqual(['mine', 'mate']);
  });
});
