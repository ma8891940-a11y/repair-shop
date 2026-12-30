// 0111: رد السيرفر ضاع. نفس رقم العملية بنفس البيانات = مرة واحدة، وببيانات تانية = E_OP_CHANGED ومفيش أي تسجيل.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID as id } from 'node:crypto';
import { cleanupAfterFile } from './purge';
import { opPrint } from '../../src/lib/opPrint';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
async function as(uid: string, sql: string, params: unknown[] = [], print?: string | null) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.headers', $1, true), set_config('request.jwt.claims', $2, true)`, [JSON.stringify(print ? { 'x-op-print': print } : {}), JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    const r = await db.query(sql, params);
    await db.query('commit');
    return r.rows;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}

d('0111: بصمة العملية', () => {
  const O = id();
  const O2 = id();
  let shop = '';
  let cash = '';
  let exp = '';
  let device = '';
  const part = id();
  const call = (fn: string, args: Record<string, unknown>, uid = O, print = opPrint(fn, args)) =>
    as(uid, `select ${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, Object.values(args), print);
  const expense = (p_id: string, p_amount: number) => ({ p_id, p_amount, p_account: exp, p_cashbox: cash, p_note: null });
  const spent = async () => Number((await admin(`select coalesce(sum(debit), 0) v from journal_lines where account_id = $1`, [exp]))[0].v);
  const stock = async () => Number((await admin(`select sum(qty) v from stock_moves where item_id = $1`, [part]))[0].v);
  const unbalanced = async () => Number((await admin(`select count(*) v from (select entry_id from journal_lines where shop_id = $1 group by 1 having sum(debit) <> sum(credit)) x`, [shop]))[0].v);

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    for (const u of [O, O2]) await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, `op-${u}@f.test`]);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل البصمة')).shop_id s`))[0].s;
    await as(O2, `select bootstrap_account('تاني', 'محل تاني')`);
    cash = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash'`, [shop]))[0].id;
    exp = (await admin(`select id from accounts where shop_id = $1 and kind = 'expense' order by code limit 1`, [shop]))[0].id;
    await call('owner_capital', { p_id: id(), p_amount: 1_000_000, p_cashbox: cash, p_note: 'بداية' });
    await call('create_item', { p_id: part, p_kind: 'part', p_name: 'شاشة', p_sale_price: 5000, p_qty: 5, p_unit_cost: 2000, p_stock_id: id() });
    const c = id();
    device = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', '01066667788')`, [c]);
    await as(O, `insert into devices(id, shop_id, customer_id, brand, model, issue, intake_attestation, intake_attestation_name) values ($1, gen_random_uuid(), $2, 'Samsung', 'A54', 'شاشة', 'typed', 'عميل')`, [device, c]);
  }, 60_000);
  afterAll(() => db?.end());

  it('المصروف: نفس الرقم ونفس البيانات مرة واحدة، ومبلغ تاني بيترفض والمتسجل ما بيتغيرش', async () => {
    const p = id();
    const before = await spent();
    const [a] = await call('record_expense', expense(p, 1000));
    const [b] = await call('record_expense', expense(p, 1000));
    expect(b.r).toBe(a.r);
    await expect(call('record_expense', expense(p, 2000))).rejects.toThrow('E_OP_CHANGED');
    // ونفس الرقم مع عملية تانية خالص
    await expect(call('owner_drawing', { p_id: p, p_amount: 1000, p_cashbox: cash, p_note: 'سحب' })).rejects.toThrow('E_OP_CHANGED');
    expect(await spent()).toBe(before + 1000);
    expect(await unbalanced()).toBe(0);
  });

  it('القطعة: الضغطة التانية بنفس الرقم ما بتخصمش تاني، وكمية تانية بتترفض', async () => {
    const use = { p_id: id(), p_device: device, p_item: part, p_qty: 1 };
    await call('use_part', use);
    await call('use_part', use);
    await expect(call('use_part', { ...use, p_qty: 2 })).rejects.toThrow('E_OP_CHANGED');
    expect(await stock()).toBe(4);
  });

  it('الدوال اللي بترجع بدري (صنف، وردية، تقفيل، خزنة وبند جديد): نفس البيانات مرة واحدة، وبيانات تانية بتترفض', async () => {
    const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
      ['create_item', { p_id: id(), p_kind: 'part', p_name: 'بطارية', p_sale_price: 1000, p_qty: 1, p_unit_cost: 500, p_stock_id: id() }, { p_qty: 9 }],
      ['add_account', { p_id: id(), p_kind: 'cash', p_name: 'خزنة جديدة', p_method: 'cash' }, { p_name: 'خزنة تانية' }],
      ['add_expense_type', { p_id: id(), p_name: 'نضافة' }, { p_name: 'كهربا' }],
      ['close_drawer', { p_id: id(), p_cashbox: cash, p_counted: 500_000 }, { p_counted: 400_000 }],
      ['open_shift', { p_id: id(), p_cashbox: cash, p_opening_count: 500_000 }, { p_opening_count: 400_000 }],
    ];
    for (const [fn, a, other] of cases) {
      const [x] = await call(fn, a);
      const [y] = await call(fn, a);
      expect(y.r, fn).toEqual(x.r);
      await expect(call(fn, { ...a, ...other }), fn).rejects.toThrow('E_OP_CHANGED');
    }
    const [n] = await admin(`select (select count(*)::int from accounts where shop_id = $1 and name like 'خزنة %') boxes, (select sum(qty)::int from stock_moves where item_id = $2) qty, (select opening_count::int from shifts where shop_id = $1) opened`, [shop, cases[0][1].p_id]);
    expect(n).toEqual({ boxes: 1, qty: 1, opened: 500_000 });
    await call('close_shift', { p_shift: cases[4][1].p_id, p_closing_count: 500_000, p_notes: null });
    expect(await unbalanced()).toBe(0);
  });

  it('العملية اللي اترفضت ما بتسيبش بصمة: التصليح بنفس الرقم بيتسجل', async () => {
    const p = id();
    const before = await spent();
    await expect(call('record_expense', expense(p, 999_999_999))).rejects.toThrow();
    await call('record_expense', expense(p, 3000));
    expect(await spent()).toBe(before + 3000);
  });

  it('من غير هيدر (نسخة أقدم وطابور الأوفلاين) زي الأول، والهيدر الغلط ما بيوقفش الشغل', async () => {
    const p = id();
    const before = await spent();
    await call('record_expense', expense(p, 1000), O, null);
    await call('record_expense', expense(p, 1000), O, null);
    await call('record_expense', expense(p, 1000));
    await call('record_expense', expense(id(), 1000), O, 'x'.repeat(500));
    expect(await spent()).toBe(before + 2000);
  });

  it('محل تاني بنفس الرقم ما بيتأثرش ولا يعرف، والجدول مقفول على الكل', async () => {
    const p = id();
    await call('record_expense', expense(p, 1000));
    const [x] = await admin(`select (select id from accounts where shop_id = s.shop_id and kind = 'cash' and method = 'cash') cash from profiles s where id = $1`, [O2]);
    await call('owner_capital', { p_id: p, p_amount: 700, p_cashbox: x.cash, p_note: 'رأس مال' }, O2).catch((e: Error) => expect(e.message).not.toContain('E_OP_CHANGED'));
    for (const sql of ['select * from op_prints', `insert into op_prints(id, shop_id, print) values (gen_random_uuid(), '${shop}', 'x')`, `update op_prints set print = 'x'`, 'delete from op_prints'])
      await expect(as(O, sql)).rejects.toThrow('permission denied');
    await expect(as(O, `select ledger_idem(gen_random_uuid())`)).rejects.toThrow('permission denied');
  });
});
