import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { LocalDB, type OutboxItem } from './outbox';
import { legacyCount, legacyFile, wipeLegacyCache } from './legacy';

const t = ((k: string) => k) as never;
const item = (id: string, kind: OutboxItem['kind'], payload: Record<string, unknown>, status: OutboxItem['status'] = 'pending'): OutboxItem => ({ id, seq: 1, kind, payload, createdAt: 0, tries: 0, status });

describe('طابور النسخة القديمة', () => {
  it('جهاز جديد: مفيش قاعدة قديمة، وما بتتعملش واحدة', async () => {
    expect(await legacyCount()).toBe(0);
    expect(await legacyFile(t)).toBeNull();
    await wipeLegacyCache();
    expect(await Dexie.exists('warsha')).toBe(false);
  });

  it('المستنية والمرفوضة والصور في الملف، وبعد التنزيل كلهم لسه على الجهاز. والنسخ المحفوظة بس هي اللي بتتمسح', async () => {
    const db = new LocalDB('warsha');
    await db.outbox.bulkAdd([
      item('i1', 'intake', { customer: { name: 'عميل قديم', phone: '01000000001' }, device: { id: 'd1', brand: 'Oppo', model: 'A5', issue: 'شاشة' }, cost: { estimated_cost: 12345 }, check: null, lock: { p_value: '2580' } }),
      item('p1', 'payment', { p_amount: 5000 }, 'failed'),
      item('ph1', 'photo', { device: 'd1' }),
      item('l1', 'list', { op: 'remove', value: 'لون' }),
    ]);
    await db.blobs.add({ id: 'ph1', deviceId: 'd1', shopId: 's', blob: new Blob(['JPEGDATA'], { type: 'image/jpeg' }), createdAt: 0 });
    await db.cache.put({ key: 'devices', value: [1], updatedAt: 0 });
    await wipeLegacyCache();
    const f = (await legacyFile(t))!;
    const raw = new TextDecoder().decode(f.data);
    expect(f.n).toBe(4);
    for (const s of ['operations.xlsx', 'operations.json', 'photos/d1/ph1.jpg', 'JPEGDATA', 'عميل قديم', '123.45', 'sync.legacy.failed', '"p1"']) expect(raw, s).toContain(s);
    expect(raw).not.toContain('2580');
    expect(await db.cache.count()).toBe(0);
    expect(await db.outbox.count()).toBe(4);
    expect(await db.blobs.count()).toBe(1);
    expect(await legacyCount()).toBe(4);
    db.close();
  });
});
