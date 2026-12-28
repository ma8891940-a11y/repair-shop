// 0093: رصيد العميل متقسّم (قرار صاحب المشروع 22 ديسمبر، بند 4 من الخطوة 2): دين فعلي + عربون على أجهزة لسه ما اتسلمتش + رصيد ليه.
// كله من القيود: الجهاز "مفتوح" لو مالوش قيد تسليم مش ملغي، وأي حركة ذمم عليه (دفعة أو إلغاؤها) عربون مش رصيد.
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

type M = { debt: number; deposits: number; credit: number };
d('رصيد العميل متقسّم (0093)', () => {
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
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), $2, $3)`, [c, `عميل رصيد ${++n}`, `0107777${String(1000 + n)}`]);
    return c;
  };
  const device = async (c: string, final: number, b = main) => {
    const dv = id();
    await as(O, `insert into devices(id, customer_id, brand, model, issue) values ($1, $2, 'Samsung', 'A35', 'شاشة')`, [dv, c], b);
    await as(O, `insert into device_costs(shop_id, device_id, final_cost) values (gen_random_uuid(), $1, $2)`, [dv, final], b);
    for (const st of ['inspecting', 'in_repair', 'repaired', 'ready']) await as(O, `update devices set status = $2 where id = $1`, [dv, st], b);
    return dv;
  };
  const deliver = (dv: string, b = main) => as(O, `update devices set status = 'delivered' where id = $1`, [dv], b);
  const pay = async (c: string, amount: number, dv: string | null = null) => {
    const p = id();
    await as(O, `select record_payment($1, $2, $3, $4, $5, p_allow_overpay => true)`, [p, c, cash, amount, dv], main);
    return (await admin(`select entry_id from payments where id = $1`, [p])).rows[0].entry_id as string;
  };
  const sell = (c: string, amount: number, b = main) => as(O, `select record_sale($1, $2::jsonb, null, $3)`, [id(), JSON.stringify([{ item: srv, qty: 1, price: amount }]), c], b);
  const money = async (u: string, c: string, b?: string): Promise<M> => {
    const r = (await as(u, `select debt, deposits, credit from customer_money($1)`, [c], b)).rows[0];
    return r ? { debt: Number(r.debt), deposits: Number(r.deposits), credit: Number(r.credit) } : { debt: 0, deposits: 0, credit: 0 };
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`cm-o-${tag}@a.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الأرصدة')).shop_id s`)).rows[0].s;
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع تاني', 'M2', null, null)`, [B2]);
    cash = (await admin(`select id from accounts where shop_id = $1 and branch_id = $2 and method = 'cash'`, [shop, main])).rows[0].id;
    for (const role of ['reception', 'technician'] as const) {
      const em = `cm-${role}-${tag}@a.test`;
      await as(O, `insert into staff_invites(shop_id, email, full_name, role, branch_ids) values (gen_random_uuid(), $1, $2, $3, $4)`, [em, role, role, [main]]);
      const u = await user(em);
      await as(u, `select bootstrap_account($1)`, [role]);
      if (role === 'reception') R = u;
      else T = u;
    }
    X = await user(`cm-x-${tag}@a.test`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'service', 'خدمة')`, [srv]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('عربون 200 على جهاز لسه عندنا: عربون مش رصيد ليه، ومفيش دين', async () => {
    const c = await customer();
    const dv = await device(c, 50000);
    await pay(c, 20000, dv);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 20000, credit: 0 });
  });

  it('دفع زيادة 700 على 500 قبل التسليم: عربون 700، وبعد التسليم رصيد ليه 200 بالظبط (مرة واحدة)', async () => {
    const c = await customer();
    const dv = await device(c, 50000);
    await pay(c, 70000, dv);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 70000, credit: 0 });
    await deliver(dv);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 0, credit: 20000 });
  });

  it('دين على جهاز اتسلّم بالآجل + عربون على جهاز تاني: العربون ما بيطرحش من الدين', async () => {
    const c = await customer();
    const d1 = await device(c, 30000);
    await as(O, `select deliver_on_credit($1)`, [d1], main);
    const d2 = await device(c, 50000);
    await pay(c, 10000, d2);
    expect(await money(O, c)).toEqual({ debt: 30000, deposits: 10000, credit: 0 });
  });

  it('جهاز اتسلّم بتكلفة صفر (مالوش قيد تسليم) بعد عربون 100: الـ100 رصيد له، مش عربون على جهاز لسه عندنا', async () => {
    const c = await customer();
    const dv = await device(c, 0);
    await pay(c, 10000, dv);
    await deliver(dv);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 0, credit: 10000 });
  });

  it('عربون اتلغى بقيد عكسي: يرجع صفر', async () => {
    const c = await customer();
    const dv = await device(c, 50000);
    const e = await pay(c, 15000, dv);
    await as(O, `select reverse_entry($1, 'غلط')`, [e], main);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 0, credit: 0 });
  });

  it('من غير جهاز (بيع آجل ودفعة على الحساب): نفس party_balances، والزيادة رصيد ليه', async () => {
    const c = await customer();
    await sell(c, 12345);
    await pay(c, 345);
    const pb = (await as(O, `select balance::bigint b from party_balances('customers') where party_id = $1`, [c])).rows[0];
    expect((await money(O, c)).debt).toBe(Number(pb.b));
    await pay(c, 13000);
    expect(await money(O, c)).toEqual({ debt: 0, deposits: 0, credit: 1000 });
  });

  it('كل العملاء مرة واحدة: صف لكل عميل ليه رقم، والأرقام نفس الدالة لعميل واحد', async () => {
    const c = await customer();
    const dv = await device(c, 50000);
    await pay(c, 5000, dv);
    const all = (await as(O, `select customer_id, debt, deposits, credit from customer_money()`)).rows;
    const mine = all.find((r) => r.customer_id === c);
    expect(mine && { debt: Number(mine.debt), deposits: Number(mine.deposits), credit: Number(mine.credit) }).toEqual(await money(O, c));
    expect(all.every((r) => Number(r.debt) >= 0 && Number(r.deposits) >= 0 && Number(r.credit) >= 0)).toBe(true);
  });

  it('الاستقبال فرعه بس، والفني ممنوع، والزائر ملوش الدالة، ومحل تاني ما يشوفش حاجة', async () => {
    const c = await customer();
    await sell(c, 700, main);
    await sell(c, 50, B2);
    expect((await money(O, c)).debt).toBe(750);
    expect((await money(R, c, main)).debt).toBe(700);
    await expect(money(T, c, main)).rejects.toThrow(/E_FORBIDDEN/);
    // قايمة كل العملاء محتاجة صلاحية المالية كمان (زي party_balances)، وعميل واحد لأ
    await as(O, `select set_staff_override($1, 'finance', 'view', false)`, [R]);
    await expect(as(R, `select * from customer_money()`, [], main)).rejects.toThrow(/E_FORBIDDEN/);
    expect((await money(R, c, main)).debt).toBe(700);
    await as(O, `select set_staff_override($1, 'finance', 'view', null)`, [R]);
    await expect(as(null, `select * from customer_money($1)`, [c])).rejects.toThrow(/permission denied/);
    expect(await money(X, c)).toEqual({ debt: 0, deposits: 0, credit: 0 });
  });

  it('customers_owed (0106): نفس دين customer_money لكل عميل، والاستقبال من غير المالية يشوفه بفرعه، ومن غير صلاحية العملاء ممنوع', async () => {
    const owed = async (u: string | null, b?: string) => new Map((await as(u, 'select * from customers_owed()', [], b)).rows.map((r) => [r.customer_id as string, Number(r.debt)]));
    const [c, credit] = [await customer(), await customer()];
    await sell(c, 700, main);
    await sell(c, 50, B2);
    await pay(credit, 1000);
    const all = await owed(O);
    for (const m of (await as(O, 'select customer_id, debt from customer_money()')).rows) expect(all.get(m.customer_id) ?? 0).toBe(Number(m.debt));
    expect(all.get(c)).toBe(750);
    expect(all.has(credit)).toBe(false);
    // الأعمدة: الدين بس، من غير عربون ولا رصيد
    expect((await as(O, 'select * from customers_owed() limit 1')).fields.map((x) => x.name)).toEqual(['customer_id', 'debt']);
    await as(O, `select set_staff_override($1, 'finance', 'view', false)`, [R]);
    expect((await owed(R, main)).get(c)).toBe(700);
    await as(O, `select set_staff_override($1, 'customers', 'view', false)`, [R]);
    await expect(owed(R, main)).rejects.toThrow(/E_FORBIDDEN/);
    for (const m of ['finance', 'customers']) await as(O, `select set_staff_override($1, $2, 'view', null)`, [R, m]);
    await expect(owed(T, main)).rejects.toThrow(/E_FORBIDDEN/);
    await expect(owed(null)).rejects.toThrow(/permission denied/);
    expect((await owed(X)).size).toBe(0);
  });
});
