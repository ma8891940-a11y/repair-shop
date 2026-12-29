// 0109: الدفعة الزيادة بتترفض من القاعدة نفسها، والتجاوز بموافقة صريحة بس وبيتسجل في سجل النشاط
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
async function as(uid: string, sql: string, params: unknown[] = [], branch?: string) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(branch ? { 'x-branch-id': branch } : {})]);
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
async function user(email: string) {
  const u = randomUUID();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}
const id = () => randomUUID();
const tag = randomUUID().slice(0, 6);

d('سقف الدفعة (0109)', () => {
  let O = '';
  let R = '';
  let shop = '';
  let main = '';
  let cash = '';
  let cash2 = '';
  const B2 = id();
  const srv = id();
  let n = 0;

  const customer = async () => {
    const c = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', $2)`, [c, `0107777${String(1000 + ++n)}`]);
    return c;
  };
  const sell = (c: string, price: number, b = main) => as(O, `select record_sale($1, $2::jsonb, null, $3)`, [id(), JSON.stringify([{ item: srv, qty: 1, price }]), c], b);
  const device = async (c: string, final: number | null, b = main) => {
    const v = id();
    await as(O, `insert into devices(id, customer_id, brand, model, issue) values ($1, $2, 'Samsung', 'A54', 'شاشة')`, [v, c], b);
    await as(O, `insert into device_costs(shop_id, device_id, estimated_cost, final_cost) values (gen_random_uuid(), $1, 1000, $2)`, [v, final], b);
    return v;
  };
  const pay = async (c: string, amount: number, dv: string | null = null, over?: boolean, p = id()) =>
    (await as(O, `select record_payment($1, $2, $3, $4, $5${over === undefined ? '' : `, p_allow_overpay => ${over}`}) e`, [p, c, cash, amount, dv], main)).rows[0].e as string;
  const ar = async (c: string) =>
    Number((await admin(`select coalesce(sum(l.debit - l.credit), 0)::bigint b from journal_lines l join accounts a on a.id = l.account_id where a.kind = 'receivable' and l.party_id = $1`, [c])).rows[0].b);
  const written = async () =>
    (await admin(`select (select count(*) from journal_entries where shop_id = $1)::int e, (select count(*) from payments where shop_id = $1)::int p, (select count(*) from audit_log where shop_id = $1 and action = 'payment_overpay')::int a`, [shop])).rows[0];

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`ovp-o-${tag}@c.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل السقف')).shop_id s`)).rows[0].s;
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع تاني', 'V2', null, null)`, [B2]);
    [cash, cash2] = await Promise.all([main, B2].map(async (b) => (await admin(`select id from accounts where shop_id = $1 and branch_id = $2 and method = 'cash'`, [shop, b])).rows[0].id));
    const em = `ovp-r-${tag}@c.test`;
    await as(O, `insert into staff_invites(shop_id, email, full_name, role, branch_ids) values (gen_random_uuid(), $1, 'استقبال', 'reception', $2)`, [em, [B2]]);
    R = await user(em);
    await as(R, `select bootstrap_account('استقبال')`);
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'service', 'خدمة')`, [srv]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('على الحساب: قد الدين بالظبط بيعدّي، وقرش زيادة مرفوض برقم السقف ومن غير أي أثر', async () => {
    const c = await customer();
    await sell(c, 5000);
    const before = await written();
    await expect(pay(c, 5001)).rejects.toThrow(/E_OVERPAY:5000\b/);
    await expect(as(O, `select record_payment($1, $2, $3, 5001, p_allow_overpay => null)`, [id(), c, cash], main)).rejects.toThrow(/E_OVERPAY:5000\b/);
    await expect(pay(c, 5001, null, false)).rejects.toThrow(/E_OVERPAY:5000\b/);
    expect(await written()).toEqual(before);
    await pay(c, 5000);
    expect(await ar(c)).toBe(0);
    expect(await written()).toEqual({ e: before.e + 1, p: before.p + 1, a: before.a });
  });

  it('بالموافقة: بتتسجل، والزيادة رصيد للعميل، وسطر واحد في السجل بالسقف. ونفس العملية مرتين = مرة', async () => {
    const c = await customer();
    await sell(c, 5000);
    const p = id();
    const e = await pay(c, 5001, null, true, p);
    expect(await pay(c, 5001, null, true, p)).toBe(e);
    expect(await ar(c)).toBe(-1);
    const log = (await admin(`select actor_id, before, after from audit_log where action = 'payment_overpay' and entity_id = $1`, [p])).rows;
    expect(log).toEqual([{ actor_id: O, before: { owed: 5000 }, after: { amount: 5001, device: null } }]);
  });

  it('جهاز من غير تكلفة نهائية: عربون بأي مبلغ (حتى فوق المتوقعة)، ومن غير موافقة ولا سطر في السجل', async () => {
    const c = await customer();
    const a = (await written()).a;
    await pay(c, 900000, await device(c, null));
    expect((await written()).a).toBe(a);
  });

  it('جهاز بتكلفة نهائية: السقف = الباقي عليه، والدفعة الملغية بترجّع السقف', async () => {
    const c = await customer();
    const v = await device(c, 10000);
    const e = await pay(c, 4000, v);
    await expect(pay(c, 6001, v)).rejects.toThrow(/E_OVERPAY:6000\b/);
    await as(O, `select reverse_entry($1, 'غلط')`, [e]);
    await expect(pay(c, 10001, v)).rejects.toThrow(/E_OVERPAY:10000\b/);
    await pay(c, 10000, v);
    await expect(pay(c, 1, v)).rejects.toThrow(/E_OVERPAY:0\b/);
    await pay(c, 1, v, true);
    expect(await ar(c)).toBe(-10001);
  });

  it('على الحساب لعميل ما عليهوش حاجة: محتاجة موافقة. والعربون على جهاز مفتوح ما بيقللش سقف الدين', async () => {
    const c = await customer();
    await expect(pay(c, 100)).rejects.toThrow(/E_OVERPAY:0\b/);
    await pay(c, 300, await device(c, null));
    await sell(c, 5000);
    await expect(pay(c, 5001)).rejects.toThrow(/E_OVERPAY:5000\b/);
    await pay(c, 5000);
  });

  it('خزنتين في نفس اللحظة: التانية بتستنى الأولى وتترفض، ونفس العملية مرتين مع بعض = قيد واحد', async () => {
    const c = await customer();
    await sell(c, 5000);
    const [one, two] = [id(), id()];
    const other = new pg.Client({ connectionString: url });
    await other.connect();
    const start = async (k: pg.Client) => {
      await k.query('begin');
      await k.query(`select set_config('request.headers', $1, true), set_config('request.jwt.claims', $2, true)`, [JSON.stringify({ 'x-branch-id': main }), JSON.stringify({ sub: O, role: 'authenticated' })]);
      await k.query('set local role authenticated');
    };
    const sql = `select record_payment($1, $2, $3, 5000) e`;
    try {
      const pid = (await other.query(`select pg_backend_pid() p`)).rows[0].p;
      /** الأولى فتحت العملية وما خلصتش، والتانية اتبعتت: لازم تكون مستنية القفل قبل ما الأولى تخلص */
      const race = async (first: string, second: string) => {
        await start(db);
        const e = (await db.query(sql, [first, c, cash])).rows[0].e as string;
        await start(other);
        const late = other.query(sql, [second, c, cash]).then((r) => r.rows[0].e as string, (x: Error) => x.message);
        await db.query('reset role');
        await expect.poll(async () => (await db.query(`select cardinality(pg_blocking_pids($1)) n`, [pid])).rows[0].n, { timeout: 10_000 }).toBeGreaterThan(0);
        await db.query('commit');
        const r = await late;
        await other.query('rollback');
        return { e, r };
      };
      expect((await race(one, two)).r).toMatch(/E_OVERPAY:0\b/);
      expect(await ar(c)).toBe(0);
      await sell(c, 5000);
      const p = id();
      const same = await race(p, p);
      expect(same.r).toBe(same.e);
      expect(await ar(c)).toBe(0);
    } finally {
      await other.end();
    }
  });

  it('السقف على المحل كله: دين من فرع تاني بيتدفع هنا من غير موافقة', async () => {
    const c = await customer();
    await sell(c, 2000, B2);
    await pay(c, 2000);
    expect(await ar(c)).toBe(0);
  });

  it('تعديل دفعة موجودة لمبلغ أكبر ما بيقفش على السقف', async () => {
    const c = await customer();
    await sell(c, 5000);
    const e = await pay(c, 5000);
    await as(O, `select edit_entry($1, 'المبلغ غلط', $2::jsonb)`, [e, JSON.stringify({ id: id(), customer: c, cashbox: cash, amount: 6000 })], main);
    expect(await ar(c)).toBe(-1000);
  });

  it('الحماية القديمة زي ما هي: محل تاني، وجهاز عميل تاني، وفرع تاني، والموافقة ما بتفتحش أي باب', async () => {
    const c = await customer();
    const v = await device(c, 1000);
    const X = await user(`ovp-x-${tag}@c.test`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
    const sql = `select record_payment($1, $2, $3, 100, $4, p_allow_overpay => true)`;
    await expect(as(X, sql, [id(), c, cash, v])).rejects.toThrow(/E_BAD_ACCOUNT/);
    await expect(as(O, sql, [id(), await customer(), cash, v], main)).rejects.toThrow(/E_CROSS_SHOP/);
    await expect(as(R, sql, [id(), c, cash2, v], B2)).rejects.toThrow(/E_FORBIDDEN/);
    await expect(as(R, sql, [id(), c, cash, null], B2)).rejects.toThrow(/E_BRANCH|E_FORBIDDEN|E_BAD_ACCOUNT/);
  });

  it('نسخة واحدة بس من الدالة، والدالة الداخلية مقفولة على الكل', async () => {
    expect((await admin(`select count(*)::int c from pg_proc where proname = 'record_payment' and pronamespace = 'public'::regnamespace`)).rows[0].c).toBe(1);
    await expect(as(O, `select customer_owed($1)`, [id()])).rejects.toThrow(/permission denied/);
  });
});
