// C2: قوالب الفحص لكل ماركة، وتوقيع العميل وقت التسليم
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;

async function as<T extends pg.QueryResultRow = pg.QueryResultRow>(uid: string | null, sql: string, params: unknown[] = [], headers: Record<string, string> = {}) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-forwarded-for': '10.9.9.9', ...headers })]);
    if (uid) {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      await db.query('set local role authenticated');
    } else {
      await db.query(`select set_config('request.jwt.claims', '', true)`);
      await db.query('set local role anon');
    }
    const r = await db.query<T>(sql, params);
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
async function user(email: string) {
  const id = randomUUID();
  await db.query('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [id, email]);
  return id;
}
async function device(uid: string) {
  const c = randomUUID();
  const id = randomUUID();
  await as(uid, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'سارة علي', $2)`, [c, `0101${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`]);
  const r = await as<{ tracking_token: string; shop_id: string }>(uid, `insert into devices(id, customer_id, brand, model, issue) values ($1, $2, 'Samsung', 'A52', 'شاشة') returning tracking_token, shop_id`, [id, c]);
  return { id, ...r.rows[0] };
}
const SIG = 'data:image/png;base64,iVBORw0KGgo=';
const tag = randomUUID().slice(0, 8);
let owner = '';
let rec = '';
let tech = '';
let other = '';

async function staff(email: string, role: string) {
  await as(owner, `insert into staff_invites(shop_id, email, full_name, role) values (gen_random_uuid(), $1, 'موظف', $2)`, [email, role]);
  const u = await user(email);
  await as(u, `select bootstrap_account('موظف')`);
  return u;
}

d('C2: قوالب الفحص والتوقيع', () => {
  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    owner = await user(`ok-${tag}@t.test`);
    other = await user(`xk-${tag}@t.test`);
    await as(owner, `select bootstrap_account('صاحب', 'محل الفحص')`);
    await as(other, `select bootstrap_account('تاني', 'محل تاني')`);
    rec = await staff(`rk-${tag}@t.test`, 'reception');
    tech = await staff(`tk-${tag}@t.test`, 'technician');
  });
  afterAll(async () => db?.end());

  it('صاحب المحل بس يعدّل القالب، وقالب واحد لكل ماركة، والمحل التاني ما يشوفوش، والماركة لازم تكون معروفة', async () => {
    const items = JSON.stringify([{ key: 'wifi' }, { key: 'c_1', label: 'فتحة الكارت' }]);
    await as(owner, `insert into check_templates(shop_id, brand, items) values (gen_random_uuid(), 'samsung', $1)`, [items]);
    await expect(as(owner, `insert into check_templates(shop_id, brand, items) values (gen_random_uuid(), 'samsung', $1)`, [items])).rejects.toThrow(/duplicate|unique/);
    await expect(as(owner, `insert into check_templates(shop_id, brand, items) values (gen_random_uuid(), 'nokia', $1)`, [items])).rejects.toThrow(/check/);
    await expect(as(owner, `insert into check_templates(shop_id, brand, items) values (gen_random_uuid(), 'apple', '[]')`)).rejects.toThrow(/check/);
    await expect(as(rec, `insert into check_templates(shop_id, brand, items) values (gen_random_uuid(), 'apple', $1)`, [items])).rejects.toThrow();
    // الكل بيقرا (اللي بيفحص محتاجه)، والتعديل لصاحب المحل بس
    expect((await as(tech, `select brand from check_templates`)).rows).toEqual([{ brand: 'samsung' }]);
    expect((await as(rec, `update check_templates set items = '[{"key":"mic"}]' returning id`)).rows).toHaveLength(0);
    expect((await as(other, `select * from check_templates`)).rows).toHaveLength(0);
    // الحذف الفعلي ممنوع
    await expect(db.query(`delete from check_templates where brand = 'samsung'`)).rejects.toThrow(/E_HARD_DELETE/);
  });

  it('الفحص بيتحفظ بأسماء البنود اللي كتبها صاحب المحل', async () => {
    const dev = await device(owner);
    await as(rec, `insert into device_checks(shop_id, device_id, stage, items, labels) values (gen_random_uuid(), $1, 'intake', '{"wifi":"ok","c_1":"fail"}', '{"c_1":"فتحة الكارت"}')`, [dev.id]);
    expect((await as(owner, `select labels from device_checks where device_id = $1`, [dev.id])).rows[0].labels).toEqual({ c_1: 'فتحة الكارت' });
    await expect(as(rec, `insert into device_checks(shop_id, device_id, stage, items, labels) values (gen_random_uuid(), $1, 'delivery', '{}', '[]')`, [dev.id])).rejects.toThrow(/check/);
  });

  it('توقيع التسليم: بعد التسليم بس، ومن الاستقبال أو صاحب المحل، ومرة واحدة', async () => {
    const dev = await device(owner);
    await expect(as(rec, `update devices set delivery_signature = $2 where id = $1`, [dev.id, SIG])).rejects.toThrow(/E_NOT_DELIVERED/);
    for (const st of ['inspecting', 'in_repair', 'repaired', 'ready']) await as(owner, `update devices set status = $2 where id = $1`, [dev.id, st]);
    await as(owner, `insert into device_costs(shop_id, device_id, estimated_cost, final_cost) values (gen_random_uuid(), $1, 50000, 50000)`, [dev.id]);
    await as(owner, `select deliver_on_credit($1)`, [dev.id]);
    await expect(as(tech, `update devices set delivery_signature = $2 where id = $1`, [dev.id, SIG])).rejects.toThrow();
    await expect(as(rec, `update devices set delivery_signature = 'javascript:alert(1)' where id = $1`, [dev.id])).rejects.toThrow(/check/);
    await as(rec, `update devices set delivery_signature = $2 where id = $1`, [dev.id, SIG]);
    await expect(as(owner, `update devices set delivery_signature = $2 where id = $1`, [dev.id, SIG.replace('=', 'A=')])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
    await expect(as(owner, `update devices set delivery_signature = null where id = $1`, [dev.id])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
    expect((await as(owner, `select delivery_signature s from devices where id = $1`, [dev.id])).rows[0].s).toBe(SIG);
  });
});

// 0106 و0107: إثبات واحد بالظبط لكل تسليم، ومع التسليم نفسه في عملية واحدة. الإلزام شغال هنا (globalSetup قافله لباقي الملفات)
d('إثبات العميل في التسليم', () => {
  const PATH = ['inspecting', 'in_repair', 'repaired', 'ready'];
  const state = async (x: string) => (await db.query('select status::text, delivery_signature sig, delivery_attestation route, delivery_attestation_name raw from devices where id = $1', [x])).rows[0];
  const names = async (u: string, x: string) => (await as(u, 'select kind, name from device_proof_names where device_id = $1 order by kind', [x])).rows;
  const deliver = (u: string, x: string, sig: string | null, route: string | null, name: string | null = null) => as(u, 'select deliver_device($1, $2, $3, $4)', [x, sig, route, name]);
  /** جهاز جاهز بتكلفة صفر (مفيش متبقي)، أو بدين */
  async function ready(cost = 0) {
    const c = randomUUID();
    const x = randomUUID();
    await as(owner, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'سارة علي', $2)`, [c, `0102${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`]);
    await as(owner, `insert into devices(id, customer_id, brand, model, issue, intake_signature) values ($1, $2, 'Samsung', 'A52', 'شاشة', $3)`, [x, c, SIG]);
    await as(owner, `insert into device_costs(shop_id, device_id, estimated_cost, final_cost) values (gen_random_uuid(), $1, $2, $2)`, [x, cost]);
    for (const st of PATH) await as(owner, `update devices set status = $2 where id = $1`, [x, st]);
    return x;
  }
  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query(`set app.no_proof = ''`);
  });
  afterAll(async () => db?.end());

  it('التلات طرق: الحالة والإثبات بيتسجلوا سوا، والاسم في الجدول المقفول مش على الجهاز', async () => {
    const [a, b, c, e] = [await ready(), await ready(), await ready(), await ready()];
    await deliver(rec, a, null, 'typed', '  سارة علي  ');
    expect(await state(a)).toEqual({ status: 'delivered', sig: null, route: 'typed', raw: null });
    expect(await names(rec, a)).toEqual([{ kind: 'delivery', name: 'سارة علي' }]);
    expect(await names(owner, a)).toHaveLength(1);
    // الفني بيقرا الجهاز نفسه، بس اسم العميل لأ. ولا محل تاني
    expect((await as(tech, 'select delivery_attestation from devices where id = $1', [a])).rows).toHaveLength(1);
    expect(await names(tech, a)).toEqual([]);
    expect(await names(other, a)).toEqual([]);
    await expect(as(rec, `insert into device_proof_names(shop_id, device_id, kind, name) values (gen_random_uuid(), $1, 'intake', 'مزور')`, [a])).rejects.toThrow(/permission denied/);
    await expect(as(owner, `update device_proof_names set name = 'مزور' where device_id = $1`, [a])).rejects.toThrow(/permission denied/);
    // ولا بيظهر في سجل النشاط
    expect(JSON.stringify((await db.query('select before, after from audit_log where entity_id = $1', [a])).rows)).not.toContain('سارة علي');
    await deliver(rec, b, SIG, 'drawn');
    expect(await state(b)).toEqual({ status: 'delivered', sig: SIG, route: 'drawn', raw: null });
    await deliver(rec, c, SIG, 'remote');
    expect(await state(c)).toEqual({ status: 'delivered', sig: SIG, route: 'remote', raw: null });
    // صورة من غير طريقة (نسخة أقدم): الطريقة بتتسجل لوحدها
    await deliver(rec, e, SIG, null);
    expect(await state(e)).toEqual({ status: 'delivered', sig: SIG, route: 'drawn', raw: null });
  });

  it('من غير إثبات أو باتنين أو بإثبات ناقص: مرفوض، والحالة ما بتتغيّرش (العادي والآجل والتعديل المباشر)', async () => {
    const x = await ready(50000);
    const bad: [string | null, string | null, string | null, RegExp][] = [
      [null, null, null, /E_SIGNATURE_REQUIRED/],
      [null, 'typed', null, /E_SIGNATURE_REQUIRED/],
      [null, 'typed', ' س ', /E_SIGNATURE_REQUIRED/],
      [null, 'typed', 'س'.repeat(121), /E_SIGNATURE_REQUIRED/],
      [null, 'drawn', null, /E_SIGNATURE_REQUIRED/],
      [null, 'remote', 'سارة علي', /E_SIGNATURE_REQUIRED/],
      [SIG, 'typed', 'سارة علي', /E_PROOF_CONFLICT/],
      [SIG, 'typed', null, /E_PROOF_CONFLICT/],
      [SIG, 'drawn', 'سارة علي', /E_PROOF_CONFLICT/],
      [SIG, 'fax', null, /check/],
      ['javascript:alert(1)', 'drawn', null, /check/],
    ];
    for (const [sig, route, name, why] of bad) {
      await expect(as(owner, 'select deliver_on_credit($1, $2, $3, $4)', [x, sig, route, name]), `credit ${route}/${name}`).rejects.toThrow(why);
      expect(await state(x)).toEqual({ status: 'ready', sig: null, route: null, raw: null });
    }
    expect((await db.query(`select 1 from audit_log where action = 'deliver_on_credit' and entity_id = $1`, [x])).rowCount).toBe(0);
    await as(owner, 'update device_costs set final_cost = 0 where device_id = $1', [x]);
    for (const [sig, route, name, why] of bad) await expect(deliver(rec, x, sig, route, name), `${route}/${name}`).rejects.toThrow(why);
    await expect(as(rec, `update devices set status = 'delivered' where id = $1`, [x])).rejects.toThrow(/E_SIGNATURE_REQUIRED/);
    expect(await state(x)).toEqual({ status: 'ready', sig: null, route: null, raw: null });
    expect(await names(owner, x)).toEqual([]);
  });

  it('الآجل: الإثبات مع التسليم، والطريقة في السجل. والعادي لسه بيرفض اللي عليه فلوس', async () => {
    const x = await ready(50000);
    await expect(deliver(rec, x, SIG, 'drawn')).rejects.toThrow(/E_UNPAID/);
    expect(await state(x)).toEqual({ status: 'ready', sig: null, route: null, raw: null });
    await expect(as(rec, 'select deliver_on_credit($1, $2, $3)', [x, SIG, 'drawn'])).rejects.toThrow(/E_FORBIDDEN/);
    await as(owner, 'select deliver_on_credit($1, null, $2, $3)', [x, 'typed', 'سارة علي']);
    expect(await state(x)).toEqual({ status: 'delivered', sig: null, route: 'typed', raw: null });
    expect((await db.query(`select after from audit_log where action = 'deliver_on_credit' and entity_id = $1`, [x])).rows).toEqual([{ after: { due: 50000, route: 'typed' } }]);
  });

  it('deliver_device: الفني ومحل تاني والزائر ممنوعين', async () => {
    const x = await ready();
    await expect(deliver(tech, x, SIG, 'drawn')).rejects.toThrow(/E_TECH_STATUS_ONLY|E_TECH_NO_DELIVER|E_FORBIDDEN/);
    await expect(deliver(other, x, SIG, 'drawn')).rejects.toThrow(/E_NOT_FOUND/);
    await expect(as(null, 'select deliver_device($1)', [x])).rejects.toThrow(/permission denied/);
    expect((await state(x)).status).toBe('ready');
  });

  it('مرتجع ضمان: إثبات أول تسليم (توقيع أو اسم) بيفضل زي ما هو، والتسليم التاني ما بيستبدلوش', async () => {
    const NEW = SIG.replace('=', 'A=');
    for (const [sig, route, name] of [[SIG, 'remote', null], [null, 'typed', 'سارة علي']] as const) {
      const x = await ready();
      await deliver(rec, x, sig, route, name);
      const first = await state(x);
      for (const st of ['warranty_return', ...PATH]) await as(owner, `update devices set status = $2 where id = $1`, [x, st]);
      // حتى لو اتبعت إثبات جديد بيتجاهل كله: ما ينفعش صورة قديمة مع اسم جديد
      await deliver(rec, x, NEW, 'drawn', null);
      expect(await state(x)).toEqual(first);
      for (const st of ['warranty_return', ...PATH]) await as(owner, `update devices set status = $2 where id = $1`, [x, st]);
      await as(owner, 'select deliver_on_credit($1, null, $2, $3)', [x, 'typed', 'حد تاني']);
      expect(await state(x)).toEqual(first);
      expect(await names(owner, x)).toEqual(name ? [{ kind: 'delivery', name }] : []);
      // ومن غير إثبات خالص (اللي البرنامج بيعمله)
      for (const st of ['warranty_return', ...PATH]) await as(owner, `update devices set status = $2 where id = $1`, [x, st]);
      await as(rec, 'select deliver_device($1)', [x]);
      expect(await state(x)).toEqual(first);
      await expect(as(owner, `update devices set delivery_attestation = 'drawn' where id = $1`, [x])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
      await expect(as(owner, `update devices set delivery_attestation = 'typed', delivery_attestation_name = 'حد تاني' where id = $1`, [x])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
      await expect(as(owner, `update devices set delivery_signature = $2 where id = $1`, [x, NEW])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
    }
  });

  it('بين 0106 و0107 (القاعدة لسه مش بترفض): الحالة الأول وبعدها الإثبات، وبيتسجل زي ما هو', async () => {
    const [a, b] = [await ready(), await ready()];
    await db.query('begin');
    try {
      await db.query('alter table devices disable trigger zz_proof_required');
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: rec, role: 'authenticated' })]);
      await db.query('set local role authenticated');
      for (const x of [a, b]) await db.query(`update devices set status = 'delivered' where id = $1`, [x]);
      await db.query(`update devices set delivery_signature = null, delivery_attestation = 'typed', delivery_attestation_name = 'سارة علي' where id = $1`, [a]);
      await db.query(`update devices set delivery_signature = $2, delivery_attestation = 'drawn', delivery_attestation_name = null where id = $1`, [b, SIG]);
      expect(await state(a)).toEqual({ status: 'delivered', sig: null, route: 'typed', raw: null });
      expect(await state(b)).toEqual({ status: 'delivered', sig: SIG, route: 'drawn', raw: null });
      expect((await db.query('select name from device_proof_names where device_id = $1', [a])).rows).toEqual([{ name: 'سارة علي' }]);
    } finally {
      await db.query('rollback');
    }
  });

  it('proof_caps للموظفين بس', async () => {
    expect((await as(rec, 'select proof_caps() c')).rows[0].c).toEqual({ schema: true, rpc: true, remote: true });
    await expect(as(null, 'select proof_caps()')).rejects.toThrow(/permission denied/);
  });
});
