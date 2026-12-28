// 0092: العميل عليه كام (تنبيه الاستلام وملف العميل): رقم واحد من القيود (نفس party_balances وكشف الحساب)،
// للاستقبال وصاحب المحل بس (الفني لأ)، والموظف فرعه بس (قرار 2026-11-24)، ومن غير ما يكشف أي محل تاني
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
async function as(uid: string | null, sql: string, params: unknown[] = [], branch?: string) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(branch ? { 'x-branch-id': branch } : {})]);
    if (uid) {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      await db.query('set local role authenticated');
    } else await db.query('set local role anon');
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
async function user(email: string) {
  const u = randomUUID();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}
const id = () => randomUUID();
const tag = randomUUID().slice(0, 6);

d('العميل عليه كام (0092)', () => {
  let O = '';
  let R = '';
  let T = '';
  let X = '';
  let shop = '';
  let main = '';
  let cash = '';
  const B2 = id();
  const srv = id();
  let n = 0;
  const customer = async () => {
    const c = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), $2, $3)`, [c, `عميل دين ${++n}`, `0106666${String(1000 + n)}`]);
    return c;
  };
  const sell = (c: string, amount: number, b = main) => as(O, `select record_sale($1, $2::jsonb, null, $3)`, [id(), JSON.stringify([{ item: srv, qty: 1, price: amount }]), c], b);
  const pay = (c: string, amount: number) => as(O, `select record_payment($1, $2, $3, $4, p_allow_overpay => true)`, [id(), c, cash, amount], main);
  const debt = async (u: string, c: string, b?: string) => Number((await as(u, `select customer_debt($1) v`, [c], b)).rows[0].v);

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`cd-o-${tag}@a.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الديون')).shop_id s`)).rows[0].s;
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع تاني', 'D2', null, null)`, [B2]);
    cash = (await admin(`select id from accounts where shop_id = $1 and branch_id = $2 and method = 'cash'`, [shop, main])).rows[0].id;
    for (const role of ['reception', 'technician'] as const) {
      const em = `cd-${role}-${tag}@a.test`;
      await as(O, `insert into staff_invites(shop_id, email, full_name, role, branch_ids) values (gen_random_uuid(), $1, $2, $3, $4)`, [em, role, role, [main]]);
      const u = await user(em);
      await as(u, `select bootstrap_account($1)`, [role]);
      if (role === 'reception') R = u;
      else T = u;
    }
    X = await user(`cd-x-${tag}@a.test`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'service', 'خدمة')`, [srv]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('آجل 500 ← عليه 500، ودفع 200 ← 300، ودفع زيادة ← صفر (مش بالسالب)، وعميل جديد صفر', async () => {
    const c = await customer();
    expect(await debt(O, c)).toBe(0);
    await sell(c, 500);
    expect(await debt(O, c)).toBe(500);
    await pay(c, 200);
    expect(await debt(O, c)).toBe(300);
    await pay(c, 1000);
    expect(await debt(O, c)).toBe(0);
  });

  it('نفس رقم party_balances (مكان واحد للحساب)', async () => {
    const c = await customer();
    await sell(c, 12345);
    await pay(c, 345);
    const pb = (await as(O, `select balance::bigint b from party_balances('customers') where party_id = $1`, [c])).rows[0];
    expect(await debt(O, c)).toBe(Number(pb.b));
    expect(await debt(O, c)).toBe(12000);
  });

  it('الاستقبال بيشوف (فرعه بس)، وصاحب المحل المحل كله', async () => {
    const c = await customer();
    await sell(c, 700, main);
    await sell(c, 50, B2);
    expect(await debt(O, c)).toBe(750);
    expect(await debt(R, c, main)).toBe(700);
  });

  it('الفني ممنوع، والزائر ملوش الدالة، ومحل تاني ما يشوفش رصيد عميل مش بتاعه', async () => {
    const c = await customer();
    await sell(c, 900);
    await expect(debt(T, c, main)).rejects.toThrow(/E_FORBIDDEN/);
    await expect(as(null, `select customer_debt($1)`, [c])).rejects.toThrow(/permission denied/);
    expect(await debt(X, c)).toBe(0);
  });
});
