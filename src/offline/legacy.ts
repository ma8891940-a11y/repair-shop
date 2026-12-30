import Dexie from 'dexie';
import type { TFunction } from 'i18next';
import { buildXlsx, type Cell } from '../lib/xlsx';
import { zip, type ZipEntry } from '../lib/zip';
import { LocalDB, type OutboxItem } from './outbox';

/**
 * طابور النسخة القديمة ('warsha'، من غير ختم): مش معروف تبع أنهي محل، فما بيتبعتش أبدًا وما بيتمسحش.
 * صاحب المحل بينزّله ملف. وبيتفتح بنفس رقم النسخة القديم، عشان تاب قديم لسه مفتوح ما يتقفلش عليه.
 */
const LEGACY = 'warsha';

async function withLegacy<T>(none: T, f: (db: LocalDB) => Promise<T>): Promise<T> {
  if (!(await Dexie.exists(LEGACY))) return none;
  const db = new LocalDB(LEGACY);
  try {
    return await f(db);
  } finally {
    db.close();
  }
}

export const legacyCount = () => withLegacy(0, (db) => db.outbox.count());
/** النسخ المحفوظة من المشروع القديم (مش الشغل ولا الصور) */
export const wipeLegacyCache = () => withLegacy(undefined, (db) => db.cache.clear());

const money = (v: unknown): Cell => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const text = (...v: unknown[]) => v.filter((x) => typeof x === 'string' && x).join(' ');

function row(x: OutboxItem, t: TFunction): Cell[] {
  const p = x.payload as Record<string, unknown>;
  const dev = (p.device && typeof p.device === 'object' ? p.device : {}) as Record<string, unknown>;
  const cust = (p.customer ?? {}) as Record<string, unknown>;
  const cost = (p.cost ?? {}) as Record<string, unknown>;
  const listRow = (p.row ?? {}) as Record<string, unknown>;
  const amount = x.kind === 'payment' ? p.p_amount : x.kind === 'cost' ? (p.final_cost ?? p.estimated_cost) : x.kind === 'intake' ? cost.estimated_cost : null;
  const details = x.kind === 'intake' ? text(dev.brand, dev.model, dev.issue) : x.kind === 'status' ? t(`status.${String(p.status)}`) : x.kind === 'note' ? text(p.body) : x.kind === 'list' ? text(listRow.value, p.value) : '';
  const device = text(dev.id, p.device_id, p.p_device, typeof p.device === 'string' ? p.device : '');
  return [new Date(x.createdAt).toISOString(), t(`sync.kinds.${x.kind}`), t(`sync.legacy.${x.status === 'failed' ? 'failed' : 'pending'}`), text(cust.name), text(cust.phone), details, money(amount), device];
}

/** ملف zip: جدول Excel يتقري، وكل البيانات (json، من غير كلمات سر الأجهزة)، والصور اللي ما اترفعتش. القراءة بس: مفيش حاجة بتتشال من الجهاز */
export const legacyFile = (t: TFunction): Promise<{ n: number; data: Uint8Array } | null> =>
  withLegacy(null, async (db) => {
    // كلمة سر جهاز العميل ما بتطلعش في ملف مكشوف (بتفضل على الجهاز)
    const items = (await db.outbox.orderBy('seq').toArray()).map((x) => (x.payload.lock ? { ...x, payload: { ...x.payload, lock: { ...(x.payload.lock as object), p_value: '***' } } } : x));
    const blobs = await db.blobs.toArray();
    const cols = ['at', 'kind', 'state', 'customer', 'phone', 'details', 'amount', 'device'] as const;
    const table = {
      title: t('sync.legacy.sheet'),
      columns: cols.map((c) => ({ header: t(`sync.legacy.cols.${c}`), type: c === 'at' ? ('datetime' as const) : c === 'amount' ? ('money' as const) : ('text' as const) })),
      rows: items.map((x) => row(x, t)),
    };
    const files: ZipEntry[] = [
      { name: 'operations.xlsx', data: buildXlsx(table) },
      { name: 'operations.json', data: JSON.stringify({ format: 'gawalak-old-queue', v: 1, items }, null, 1) },
    ];
    for (const b of blobs) files.push({ name: `photos/${b.deviceId}/${b.id}.${b.blob.type === 'image/png' ? 'png' : 'jpg'}`, data: new Uint8Array(await b.blob.arrayBuffer()) });
    return { n: items.length, data: zip(files) };
  });
