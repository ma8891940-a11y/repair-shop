// الدعوة بأدوار جاهزة (مدير فرع، كاشير، محاسب): نفس الصف اللي شاشة الفريق بتبعته ← الموظف بياخد الدور ده بس
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
async function as(uid: string, sql: string, params: unknown[] = []) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
const tag = randomUUID().slice(0, 6);
async function user(email: string) {
  const u = randomUUID();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}

d('الدعوة بالأدوار الجاهزة', () => {
  let O = '';
  let shop = '';
  const role: Record<string, string> = {};
  const join = async (preset: string, base: string) => {
    const em = `ir-${preset}-${tag}@r.test`;
    await as(O, `insert into staff_invites(shop_id, email, full_name, role, role_ids) values (gen_random_uuid(), $1, $2, $3, $4)`, [em, preset, base, [role[preset]]]);
    const u = await user(em);
    await as(u, `select bootstrap_account($1)`, [preset]);
    return u;
  };
  const got = async (u: string) => ({
    presets: (await admin(`select r.preset from staff_roles sr join roles r on r.id = sr.role_id where sr.profile_id = $1 and sr.deleted_at is null`, [u])).rows.map((x) => x.preset),
    base: (await admin(`select role from profiles where id = $1`, [u])).rows[0].role,
  });
  const devices = async (u: string) => (await as(u, `select id from devices`)).rows.length;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`ir-o-${tag}@r.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الدعوات')).shop_id s`)).rows[0].s;
    for (const r of (await admin(`select id, preset from roles where shop_id = $1`, [shop])).rows) role[r.preset] = r.id;
    const cust = randomUUID();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', $2)`, [cust, `0109${String(Date.now()).slice(-7)}`]);
    await as(O, `insert into devices(id, customer_id, brand, model, issue) values ($1, $2, 'A', 'B', 'C')`, [randomUUID(), cust]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('كاشير مبيعات: الدور ده بس، وأساسه استقبال، وما يقراش الأجهزة', async () => {
    const u = await join('cashier', 'reception');
    expect(await got(u)).toEqual({ presets: ['cashier'], base: 'reception' });
    expect(await devices(O)).toBe(1);
    expect(await devices(u)).toBe(0);
  });

  // تلاتة بس مع الكاشير: الخطة المجانية آخرها 5 في الفريق (صاحب المحل منهم)
  it.each([
    ['branch_manager', 'reception'],
    ['accountant', 'reception'],
    ['technician', 'technician'],
  ])('%s: الدور ده بس، وأساسه %s', async (preset, base) => {
    expect(await got(await join(preset, base))).toEqual({ presets: [preset], base });
  });
});
