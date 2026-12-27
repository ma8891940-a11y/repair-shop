// 0107: التوقيع من موبايل العميل: رابط واحد لجهاز وحدث واحد، 5 دقايق، والعميل يوقّع مرة، والمحل ياخد التوقيع مرة
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
let ip = 0;
async function as(uid: string | null, sql: string, params: unknown[] = []) {
  await db.query('begin');
  try {
    // عنوان جديد كل مرة: حد المحاولات ليه اختباره في security.test.ts
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-forwarded-for': `10.61.${++ip >> 8}.${ip & 255}` })]);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '']);
    await db.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
const id = () => randomUUID();
const tag = randomUUID().slice(0, 8);
const SIG = 'data:image/png;base64,iVBORw0KGgo=';
async function user(email: string) {
  const u = id();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}

d('طلبات التوقيع من موبايل العميل', () => {
  let O = '';
  let R = '';
  let T = '';
  let X = '';
  let cust = '';
  const start = async (u: string, dev: string, kind = 'intake') => (await as(u, 'select * from signature_request_start($1, $2)', [dev, kind])).rows[0] as { id: string; token: string; expires_at: Date };
  const state = async (u: string, r: string) => (await as(u, 'select state from signature_request_state($1)', [r])).rows[0].state as string;
  const take = async (u: string, r: string) => (await as(u, 'select signature_request_take($1) s', [r])).rows[0].s as string;
  const page = async (tok: string) => (await as(null, 'select * from sign_page($1)', [tok])).rows;
  const sign = async (tok: string, img = SIG) => (await as(null, 'select sign_submit($1, $2) ok', [tok, img])).rows[0].ok as boolean;
  const expire = (r: string) => admin(`update signature_requests set expires_at = now() - interval '1 second' where id = $1`, [r]);
  const device = async () => {
    const x = id();
    await as(O, `insert into devices(id, customer_id, brand, model, issue, intake_signature) values ($1, $2, 'Samsung', 'A52', 'شاشة', $3)`, [x, cust, SIG]);
    return x;
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query(`set app.no_proof = ''`);
    O = await user(`sr-o-${tag}@a.test`);
    X = await user(`sr-x-${tag}@a.test`);
    await as(O, `select bootstrap_account('صاحب', 'محل التوقيع')`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
    for (const role of ['reception', 'technician']) {
      const em = `sr-${role}-${tag}@a.test`;
      await as(O, `insert into staff_invites(shop_id, email, full_name, role) values (gen_random_uuid(), $1, 'موظف', $2)`, [em, role]);
      const u = await user(em);
      await as(u, `select bootstrap_account('موظف')`);
      if (role === 'reception') R = u;
      else T = u;
    }
    cust = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', '01012340000')`, [cust]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('المسار كله: طلب ← العميل يفتح ويوقّع مرة ← المحل ياخد مرة ← الجهاز يتسجّل بالطريقة remote', async () => {
    const dev = id();
    const r = await start(R, dev);
    expect(r.token).toMatch(/^[0-9a-f]{32}$/);
    const life = r.expires_at.getTime() - Date.now();
    expect(life).toBeGreaterThan(4 * 60_000);
    expect(life).toBeLessThan(6 * 60_000);
    expect(await state(R, r.id)).toBe('pending');
    await expect(take(R, r.id)).rejects.toThrow(/E_SIGN_PENDING/);
    expect(await page(r.token)).toEqual([{ shop_name: 'محل التوقيع', kind: 'intake', expires_at: r.expires_at, signed: false }]);
    expect(await sign(r.token)).toBe(true);
    expect((await page(r.token))[0].signed).toBe(true);
    await expect(sign(r.token)).rejects.toThrow(/E_SIGN_USED/);
    expect(await state(O, r.id)).toBe('signed');
    expect(await take(R, r.id)).toBe(SIG);
    expect(await state(R, r.id)).toBe('used');
    await expect(take(R, r.id)).rejects.toThrow(/E_SIGN_USED/);
    await expect(sign(r.token)).rejects.toThrow(/E_SIGN_USED/);
    // الصورة ما بتفضلش في الطلب
    expect((await admin('select signature from signature_requests where id = $1', [r.id])).rows[0].signature).toBeNull();
    await as(R, `insert into devices(id, customer_id, brand, model, issue, intake_signature, intake_attestation) values ($1, $2, 'a', 'b', 'c', $3, 'remote')`, [dev, cust, SIG]);
    await expect(start(R, dev)).rejects.toThrow(/E_DEVICE_EXISTS/);
  });

  it('مين يطلب: صاحب المحل والاستقبال، ولجهاز في المحل ولسه ما اتسلّمش', async () => {
    const dev = await device();
    await expect(start(T, dev, 'delivery')).rejects.toThrow(/E_FORBIDDEN/);
    await expect(start(T, id())).rejects.toThrow(/E_FORBIDDEN/);
    await expect(start(X, dev, 'delivery')).rejects.toThrow(/E_NOT_FOUND/);
    await expect(start(R, id(), 'delivery')).rejects.toThrow(/E_NOT_FOUND/);
    await expect(start(R, dev, 'quote')).rejects.toThrow(/E_BAD_INPUT/);
    await start(R, dev, 'delivery');
    await as(O, `insert into device_costs(shop_id, device_id, final_cost) values (gen_random_uuid(), $1, 0)`, [dev]);
    for (const s of ['inspecting', 'in_repair', 'repaired', 'ready']) await as(O, 'update devices set status = $2 where id = $1', [dev, s]);
    await as(R, 'select deliver_device($1, $2, $3)', [dev, SIG, 'drawn']);
    await expect(start(R, dev, 'delivery')).rejects.toThrow(/E_DELIVERED/);
  });

  it('رابط واحد شغال لكل جهاز وحدث: الطلب الجديد بيقفل اللي قبله، والحدث التاني ما بيتأثرش', async () => {
    const dev = await device();
    const a = await start(R, dev, 'delivery');
    const other = await start(R, id());
    const b = await start(R, dev, 'delivery');
    expect(await page(a.token)).toEqual([]);
    expect(await sign(a.token)).toBe(false);
    expect(await state(R, a.id)).toBe('expired');
    expect(await page(b.token)).toHaveLength(1);
    expect(await page(other.token)).toHaveLength(1);
    // توقيع ما حدش أخده بيتمسح مع قفل طلبه
    await sign(b.token);
    await start(R, dev, 'delivery');
    expect((await admin('select signature from signature_requests where id = $1', [b.id])).rows[0].signature).toBeNull();
  });

  it('بعد الخمس دقايق: الصفحة فاضية، والتوقيع والاستلام مرفوضين', async () => {
    const a = await start(R, id());
    await expire(a.id);
    expect(await page(a.token)).toEqual([]);
    await expect(sign(a.token)).rejects.toThrow(/E_SIGN_EXPIRED/);
    expect(await state(R, a.id)).toBe('expired');
    const b = await start(R, id());
    await sign(b.token);
    // وقّع قبل الآخر بلحظة: المحل ياخده في الدقيقة اللي بعدها، وبعد كده لأ
    await expire(b.id);
    expect(await state(R, b.id)).toBe('signed');
    await admin(`update signature_requests set expires_at = now() - interval '61 seconds' where id = $1`, [b.id]);
    expect(await state(R, b.id)).toBe('expired');
    await expect(take(R, b.id)).rejects.toThrow(/E_SIGN_EXPIRED/);
  });

  it('صورة غلط أو كبيرة مرفوضة والرابط بيفضل شغال، ورمز مش معروف ما بيقولش حاجة', async () => {
    const a = await start(R, id());
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,"><script>', 'data:image/png;base64,' + 'A'.repeat(300000)]) await expect(sign(a.token, bad), bad.slice(0, 30)).rejects.toThrow(/E_BAD_INPUT/);
    expect(await state(R, a.id)).toBe('pending');
    expect(await sign(a.token)).toBe(true);
    for (const tok of ['0'.repeat(32), 'x', '']) {
      expect(await page(tok)).toEqual([]);
      expect(await sign(tok)).toBe(false);
    }
  });

  it('محل تاني والفني ما يشوفوش الطلب، والجدول مقفول على الكل، والزائر ليه الدالتين العامتين بس', async () => {
    const a = await start(R, id());
    await sign(a.token);
    for (const f of ['signature_request_state', 'signature_request_take']) {
      await expect(as(X, `select * from ${f}($1)`, [a.id]), f).rejects.toThrow(/E_NOT_FOUND/);
      await expect(as(T, `select * from ${f}($1)`, [a.id]), f).rejects.toThrow(/E_FORBIDDEN/);
      await expect(as(null, `select * from ${f}($1)`, [a.id]), f).rejects.toThrow(/permission denied/);
    }
    await expect(as(null, `select * from signature_request_start($1, 'intake')`, [id()])).rejects.toThrow(/permission denied/);
    for (const u of [O, R, T, null]) await expect(as(u, 'select * from signature_requests')).rejects.toThrow(/permission denied/);
    expect(await take(R, a.id)).toBe(SIG);
  });

  it('محل موقوف: رابطه ما بيفتحش', async () => {
    const dev = id();
    const a = await start(X, dev);
    await admin('set session_replication_role = replica');
    await admin('update shops set suspended_at = now() where id = (select shop_id from profiles where id = $1)', [X]);
    await admin('set session_replication_role = origin');
    expect(await page(a.token)).toEqual([]);
    expect(await sign(a.token)).toBe(false);
  });
});
