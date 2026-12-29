// 0104: وردية الخزنة (المرحلة 1): فتح، وحركات مربوطة بيها، ومنع الكاش من غير وردية، وقفل بفرق متسجل، وحد الخزنة.
// باقي ملفات tests/db بتشتغل من غير إلزام الوردية (globalSetup). هنا الجلسة بترجّعه، فده السلوك الافتراضي الحقيقي للمحل.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
let db2: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
/** branch = الفرع الشغال اللي التطبيق بيبعته في الهيدر */
async function begin(c: pg.Client, uid: string, branch?: string) {
  await c.query('begin');
  await c.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(branch ? { 'x-branch-id': branch } : {})]);
  await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await c.query('set local role authenticated');
}
async function as(uid: string, sql: string, params: unknown[] = [], c = db, branch?: string) {
  await begin(c, uid, branch);
  try {
    const r = await c.query(sql, params);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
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

d('وردية الخزنة (0104)', () => {
  let O = '';
  let R = '';
  let other = '';
  let shop = '';
  let cash = '';
  let wallet = '';
  let rent = '';
  let cust = '';
  let nb = 0;
  const bal = async (a: string) => Number((await admin(`select coalesce(sum(debit - credit), 0) b from journal_lines where account_id = $1`, [a])).rows[0].b);
  const open = async (box: string, count: number, u = O) => {
    const s = id();
    await as(u, `select open_shift($1, $2, $3)`, [s, box, count]);
    return s;
  };
  const close = async (s: string, count: number, u = O, note: string | null = null) => (await as(u, `select close_shift($1, $2, $3) r`, [s, count, note])).rows[0].r;
  const capital = async (box: string, n: number) => (await as(O, `select owner_capital($1, $2, $3, 'سبب اختبار') e`, [id(), box, n])).rows[0].e as string;
  const expense = async (box: string, n: number) => (await as(O, `select record_expense($1, $2, $3, $4) e`, [id(), rent, box, n])).rows[0].e as string;
  const pay = async (box: string, n: number, u = O) => (await as(u, `select record_payment($1, $2, $3, $4, p_allow_overpay => true) e`, [id(), cust, box, n])).rows[0].e as string;
  const shiftOf = async (e: string) => (await admin(`select shift_id from journal_entries where id = $1`, [e])).rows[0].shift_id as string | null;
  const info = async (box: string, u = O) => ((await as(u, `select drawer_shifts() r`)).rows[0].r as Record<string, never>[]).find((x) => x.id === box) as unknown as {
    expected: number; over_limit: boolean; cash_limit: number | null; shift: null | { id: string; opened_by: string; opening_count: number; cash_in: number; cash_out: number; moves: number };
  };
  const setting = (patch: object) => as(O, `select set_shop_extras($1, true)`, [JSON.stringify({ shift: patch })]);
  /** خزنة كاش جديدة فاضية (فرع جديد) */
  const box = async () => {
    const b = id();
    await as(O, `select save_branch($1, $2, $3, null, null)`, [b, `فرع ${++nb}`, `S${nb}`]);
    return (await admin(`select id from accounts where branch_id = $1 and method = 'cash'`, [b])).rows[0].id as string;
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    db2 = new pg.Client({ connectionString: url });
    await db.connect();
    await db2.connect();
    for (const c of [db, db2]) await c.query(`set app.no_shift = ''`);
    O = await user(`sh-o-${tag}@a.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الورديات')).shop_id s`)).rows[0].s;
    // ورديات كتير في فروع كتير: من غير حد الخطة المجانية
    await admin(`set session_replication_role = replica`);
    await admin(`update shops set plan_code = (select code from plans where max_staff is null limit 1) where id = $1`, [shop]);
    await admin(`set session_replication_role = origin`);
    const main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    const acc = async (m: string) => (await admin(`select id from accounts where shop_id = $1 and branch_id = $2 and method = $3`, [shop, main, m])).rows[0].id as string;
    cash = await acc('cash');
    wallet = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method <> 'cash' and branch_id = $2 limit 1`, [shop, main])).rows[0].id;
    rent = (await admin(`select id from accounts where shop_id = $1 and code = 'exp_rent'`, [shop])).rows[0].id;
    cust = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل', '01012345678')`, [cust, shop]);
    const mail = `sh-r-${tag}@a.test`;
    await as(O, `insert into staff_invites(shop_id, email, full_name, role) values (gen_random_uuid(), $1, 'استقبال', 'reception')`, [mail]);
    R = await user(mail);
    await as(R, `select bootstrap_account('استقبال')`);
    other = await user(`sh-x-${tag}@a.test`);
    await as(other, `select bootstrap_account('غريب', 'محل تاني')`);
  }, 60_000);
  afterAll(async () => {
    await db?.end();
    await db2?.end();
  });

  it('الافتراضي: كاش من غير وردية مرفوض (قبض وصرف ورأس مال وتحويل)، ومفيش أي قيد اتسجل؛ والمحفظة مش محتاجة وردية', async () => {
    const n = async () => Number((await admin(`select count(*) n from journal_entries where shop_id = $1`, [shop])).rows[0].n);
    const before = await n();
    await expect(pay(cash, 5000)).rejects.toThrow(/E_SHIFT_REQUIRED:0:cash_cash:cash:/);
    await expect(expense(cash, 5000)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    await expect(capital(cash, 5000)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    expect(await n()).toBe(before);
    const e = await capital(wallet, 7000);
    expect(await shiftOf(e)).toBeNull();
    await expect(as(O, `select transfer_cash($1, $2, $3, 1000)`, [id(), wallet, cash])).rejects.toThrow(/E_SHIFT_REQUIRED/);
    expect(await bal(cash)).toBe(0);
  });

  it('الرصيد الافتتاحي (قبل بداية الشغل) مش محتاج وردية', async () => {
    const b = await box();
    await as(O, `select opening_balance($1, 'cash', $2, 12000)`, [id(), b]);
    expect(await bal(b)).toBe(12000);
  });

  it('فتح وردية، وحركات بتتربط بيها لوحدها، والمجاميع صح؛ وفتح تاني مرفوض، ونفس الطلب مرتين وردية واحدة', async () => {
    const b = await box();
    const s = id();
    await as(O, `select open_shift($1, $2, 0)`, [s, b]);
    await as(O, `select open_shift($1, $2, 0)`, [s, b]);
    await expect(open(b, 0)).rejects.toThrow(/E_SHIFT_OPEN/);
    expect(Number((await admin(`select count(*) n from shifts where cashbox_id = $1`, [b])).rows[0].n)).toBe(1);
    const e1 = await pay(b, 30000);
    const e2 = await expense(b, 4000);
    expect([await shiftOf(e1), await shiftOf(e2)]).toEqual([s, s]);
    expect((await info(b)).shift).toMatchObject({ id: s, opened_by: 'صاحب', opening_count: 0, cash_in: 30000, cash_out: 4000, moves: 2 });
    expect((await info(b)).expected).toBe(26000);
    // البيع: القيد بيتسجل قبل سطر الخزنة، ولازم يتربط برضه
    const it1 = id();
    await as(O, `insert into items(id, shop_id, kind, name, sale_price) values ($1, $2, 'service', 'خدمة', 1000)`, [it1, shop]);
    const br = (await admin(`select branch_id from accounts where id = $1`, [b])).rows[0].branch_id as string;
    const sale = (await as(O, `select record_sale($1, $2, $3) e`, [id(), JSON.stringify([{ item: it1, qty: 1, price: 1000 }]), b], db, br)).rows[0].e;
    expect(await shiftOf(sale)).toBe(s);
    // القيد العكسي كمان حركة في الوردية
    const rev = (await as(O, `select reverse_entry($1, 'غلط') e`, [e2])).rows[0].e;
    expect(await shiftOf(rev)).toBe(s);
    expect((await info(b)).shift).toMatchObject({ cash_in: 35000, cash_out: 4000, moves: 4 });
  });

  it('تحويل بين خزنتين كل واحدة بورديتها: بيتحسب خارج هنا وداخل هناك', async () => {
    const [a, b] = [await box(), await box()];
    await open(a, 0);
    const sb = await open(b, 0);
    await capital(a, 10000);
    const tr = (await as(O, `select transfer_cash($1, $2, $3, 3000) e`, [id(), a, b])).rows[0].e;
    // القيد واحد، فبياخد وردية المستلمة (أول سطر)؛ والمجاميع من السطور فمظبوطة في الاتنين
    expect(await shiftOf(tr)).toBe(sb);
    expect((await info(a)).shift).toMatchObject({ cash_in: 10000, cash_out: 3000 });
    expect((await info(b)).shift).toMatchObject({ cash_in: 3000, cash_out: 0, moves: 1 });
  });

  it('القفل بعجز: المتوقع من الدفتر، والفرق قيد متوازن زي تقفيل الدرج، والرصيد بيبقى المعدود؛ والقفل مرتين مرفوض', async () => {
    const b = await box();
    const s = await open(b, 0);
    await pay(b, 50000);
    await expense(b, 10000);
    expect(await close(s, 39000, O, 'ناقص عشرة')).toEqual({ expected: 40000, counted: 39000, diff: -1000 });
    expect(await bal(b)).toBe(39000);
    const row = (await admin(`select * from shifts where id = $1`, [s])).rows[0];
    expect({ st: row.status, c: Number(row.closing_count), e: Number(row.expected), f: Number(row.difference), n: row.notes, by: row.closed_by }).toEqual({ st: 'closed', c: 39000, e: 40000, f: -1000, n: 'ناقص عشرة', by: O });
    const dc = (await admin(`select dc.diff, e.source_type, e.shift_id, (select count(*) from journal_lines l where l.entry_id = e.id) n,
        (select a.code from journal_lines l join accounts a on a.id = l.account_id where l.entry_id = e.id and l.debit > 0) debit
      from drawer_closings dc join journal_entries e on e.id = dc.entry_id where dc.id = (select closing_id from shifts where id = $1)`, [s])).rows[0];
    expect({ ...dc, n: Number(dc.n), diff: Number(dc.diff) }).toEqual({ diff: -1000, source_type: 'drawer_close', shift_id: s, n: 2, debit: 'shortage' });
    await expect(close(s, 39000)).rejects.toThrow(/E_SHIFT_CLOSED/);
    expect(Number((await admin(`select count(*) n from drawer_closings where cashbox_id = $1`, [b])).rows[0].n)).toBe(1);
    // بعد القفل: مفيش كاش لحد ما وردية جديدة تتفتح
    await expect(pay(b, 100)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    // قيد الفرق مش "حركة": الداخل والخارج بتوع الشغل بس
    const rep = (await as(O, `select shift_report($1) r`, [s])).rows[0].r;
    expect(rep).toMatchObject({ opening_count: 0, cash_in: 50000, cash_out: 10000, moves: 2, expected: 40000, closing_count: 39000, difference: -1000, status: 'closed' });
  });

  it('القفل بزيادة، ومن غير فرق (من غير قيد)', async () => {
    const b = await box();
    const s = await open(b, 0);
    await capital(b, 1000);
    expect((await close(s, 1500)).diff).toBe(500);
    const s2 = await open(b, 1500);
    expect((await close(s2, 1500)).diff).toBe(0);
    expect((await admin(`select entry_id from drawer_closings where id = (select closing_id from shifts where id = $1)`, [s2])).rows[0].entry_id).toBeNull();
  });

  it('عدّ البداية غير الدفتر: الفرق بيتسجل قبل الوردية، فما يتحسبش على اللي فتح', async () => {
    const b = await box();
    await close(await open(b, 0), 0);
    await as(O, `select opening_balance($1, 'cash', $2, 10000)`, [id(), b]);
    const s = await open(b, 9000);
    expect(await bal(b)).toBe(9000);
    expect((await info(b)).shift).toMatchObject({ opening_count: 9000, cash_in: 0, cash_out: 0, moves: 0 });
    await capital(b, 500);
    expect(await close(s, 9500)).toEqual({ expected: 9500, counted: 9500, diff: 0 });
  });

  it('مبالغ غلط مرفوضة: سالب وفاضي في الفتح والقفل', async () => {
    const b = await box();
    await expect(open(b, -1)).rejects.toThrow(/E_BAD_AMOUNT/);
    await expect(as(O, `select open_shift($1, $2, null)`, [id(), b])).rejects.toThrow(/E_BAD_AMOUNT/);
    const s = await open(b, 0);
    await expect(close(s, -5)).rejects.toThrow(/E_BAD_AMOUNT/);
    await expect(as(O, `select close_shift($1, null, null)`, [s])).rejects.toThrow(/E_BAD_AMOUNT/);
  });

  it('وردية مفتوحة: تقفيل الدرج القديم وإيقاف الخزنة مرفوضين', async () => {
    const b = await box();
    const s = await open(b, 0);
    await expect(as(O, `select close_drawer($1, $2, 0)`, [id(), b])).rejects.toThrow(/E_SHIFT_OPEN/);
    await expect(as(O, `select update_account(p_id => $1, p_active => false)`, [b])).rejects.toThrow(/E_SHIFT_OPEN/);
    await close(s, 0);
    await as(O, `select close_drawer($1, $2, 0)`, [id(), b]);
    await as(O, `select update_account(p_id => $1, p_active => false)`, [b]);
  });

  it('مسؤول الدرج ما يقدرش يخبّي العجز بتقفيل قديم بنفس رقم الوردية (قبل الفتح أو بعده)', async () => {
    const [b, b2] = [await box(), await box()];
    const planted = id();
    await as(O, `select close_drawer($1, $2, 0)`, [planted, b2]);
    await as(O, `select open_shift($1, $2, 0)`, [planted, b]);
    await expect(as(O, `select close_drawer($1, $2, 0)`, [planted, b])).resolves.toBeTruthy(); // تكرار التقفيل القديم: من غير أي تسجيل
    const s2 = await open(b2, 0);
    await expect(as(O, `select close_drawer($1, $2, 0)`, [s2, b2])).rejects.toThrow(/E_SHIFT_OPEN/);
    await capital(b, 5000);
    expect(await close(planted, 4000)).toEqual({ expected: 5000, counted: 4000, diff: -1000 });
    expect(await bal(b)).toBe(4000);
  });

  it('خزنة بالسالب من قيود قديمة: الناقص بيتسجل من غير وردية، والصرف لأ، وبعدها الوردية بتتفتح', async () => {
    const b = await box();
    await setting({ required: false });
    await as(O, `select update_account(p_id => $1, p_allow_negative => true)`, [b]);
    await expense(b, 500);
    await as(O, `select update_account(p_id => $1, p_allow_negative => false)`, [b]);
    await setting({ required: true });
    await expect(open(b, 0)).rejects.toThrow(/E_DRAWER_CLOSE_NEGATIVE/);
    await expect(expense(b, 100)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    await capital(b, 300);
    await capital(b, 300);
    await expect(capital(b, 300)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    await open(b, 100);
  });

  it('حركة استنت القفل وعدّت من غير وردية: ما بتتحسبش على الوردية المقفولة', async () => {
    const b = await box();
    const s = await open(b, 0);
    await setting({ required: false });
    try {
      await begin(db2, O);
      await db2.query('select now()'); // العملية بدأت قبل القفل
      await close(s, 0);
      await db2.query(`select owner_capital($1, $2, 700, 'سبب اختبار')`, [id(), b]);
      await db2.query('commit');
      expect((await as(O, `select shift_report($1) r`, [s])).rows[0].r).toMatchObject({ cash_in: 0, moves: 0, expected: 0 });
    } finally {
      await setting({ required: true });
    }
  });

  it('الإلزام الافتراضي على باقي العمليات: بيع ومرتجعه وشرا ومسحوبات وتصحيح، من غير وردية مرفوضة وبيها بتتربط', async () => {
    const b = await box();
    const br = (await admin(`select branch_id from accounts where id = $1`, [b])).rows[0].branch_id as string;
    const [svc, part, sup] = [id(), id(), id()];
    await as(O, `insert into items(id, shop_id, kind, name, sale_price) values ($1, $3, 'accessory', 'جراب', 1000), ($2, $3, 'part', 'شاشة', 1000)`, [svc, part, shop]);
    await as(O, `insert into suppliers(id, shop_id, name) values ($1, $2, 'مورد')`, [sup, shop]);
    const run = async (sql: string, p: unknown[]) => (await as(O, sql, p, db, br)).rows[0].e as string;
    const buy = () => run(`select record_purchase($1, $2, $3, $4) e`, [id(), sup, JSON.stringify([{ item: svc, qty: 5, unit_cost: 100 }]), b]);
    const sell = () => run(`select record_sale($1, $2, $3) e`, [id(), JSON.stringify([{ item: svc, qty: 1, price: 1000 }]), b]);
    const back = () => run(`select sale_return($1, $2, 1, 1000, $3, p_reason => 'مرتجع') e`, [id(), svc, b]);
    const draw = () => run(`select owner_drawing($1, $2, 100, 'مسحوبات') e`, [id(), b]);
    const s = await open(b, 0);
    const cap = await capital(b, 10000);
    for (const op of [buy, sell, back, draw]) await op();
    const tagged = await admin(`select distinct e.source_type, e.shift_id from journal_entries e join journal_lines l on l.entry_id = e.id where l.account_id = $1`, [b]);
    expect(tagged.rows.length).toBeGreaterThanOrEqual(5);
    expect(tagged.rows.every((r) => r.shift_id === s)).toBe(true);
    await close(s, await bal(b));
    const before = await bal(b);
    for (const op of [buy, sell, back, draw, () => run(`select reverse_entry($1, 'غلط') e`, [cap])]) await expect(op()).rejects.toThrow(/E_SHIFT_REQUIRED/);
    expect(await bal(b)).toBe(before);
  });

  it('الإلزام مقفول من الإعدادات: الحركة بتتسجل من غير وردية، ولو فيه وردية بتتربط', async () => {
    const b = await box();
    await setting({ required: false });
    try {
      expect(await shiftOf(await capital(b, 1000))).toBeNull();
      const s = await open(b, 1000);
      expect(await shiftOf(await capital(b, 1000))).toBe(s);
    } finally {
      await setting({ required: true });
    }
  });

  it('حد الخزنة: بيعدّي مع تنبيه، ومبيمنعش غير لو المحل اختار؛ والصرف والإلغاء عمرهم ما يتمنعوا', async () => {
    const b = await box();
    await open(b, 0);
    expect((await info(b)).cash_limit).toBeNull();
    await as(O, `select set_cash_limit($1, 10000)`, [b]);
    await capital(b, 10000);
    expect((await info(b)).over_limit).toBe(false);
    const ex = await expense(b, 1000);
    await capital(b, 1500);
    expect((await info(b)).over_limit).toBe(true);
    await setting({ limit_block: true });
    try {
      await expect(capital(b, 1)).rejects.toThrow(/E_CASH_LIMIT:10000:/);
      await as(O, `select reverse_entry($1, 'غلط')`, [ex]);
      await expense(b, 100);
      expect(await bal(b)).toBe(11400);
    } finally {
      await setting({ limit_block: false });
    }
    await as(O, `select set_cash_limit($1, null)`, [b]);
    expect((await info(b)).over_limit).toBe(false);
    await expect(as(O, `select set_cash_limit($1, 0)`, [b])).rejects.toThrow(/E_BAD_AMOUNT/);
    await expect(as(R, `select set_cash_limit($1, 500)`, [cash])).rejects.toThrow(/E_FORBIDDEN/);
  });

  it('الصلاحيات: مسؤول الدرج بيفتح ويقفل درجه بس، والاستقبال من غير درج لأ، ومحل تاني لأ، ومحدش بيكتب في الجدول مباشرة', async () => {
    await expect(open(cash, 0, R)).rejects.toThrow(/E_FORBIDDEN/);
    await as(O, `select update_account(p_id => $1, p_holder => $2)`, [cash, R]);
    const s = await open(cash, 0, R);
    await pay(cash, 2000, R);
    expect((await info(cash, R)).shift).toMatchObject({ opened_by: 'استقبال', cash_in: 2000 });
    expect(((await as(R, `select drawer_shifts() r`)).rows[0].r as unknown[]).length).toBe(1);
    expect((await as(R, `select id from shifts`)).rows.map((x) => x.id)).toEqual([s]);
    await expect(close(s, 0, other)).rejects.toThrow(/E_NOT_FOUND/);
    await expect(as(other, `select shift_report($1)`, [s])).rejects.toThrow(/E_NOT_FOUND/);
    expect((await as(other, `select id from shifts`)).rows).toEqual([]);
    await expect(as(O, `update shifts set status = 'closed' where id = $1`, [s])).rejects.toThrow(/permission denied/);
    await expect(as(O, `insert into shifts(id, shop_id, branch_id, cashbox_id, opened_by, opening_count) select $1, shop_id, branch_id, cashbox_id, opened_by, 0 from shifts where id = $2`, [id(), s])).rejects.toThrow(/permission denied/);
    expect((await close(s, 2000, R)).diff).toBe(0);
  });

  it('الدفتر لسه ما بيتعدلش: ختم الوردية من جوه العملية بس، وسجل النشاط من غير سطر "تعديل قيد"', async () => {
    const b = await box();
    const s = await open(b, 0);
    const e = await capital(b, 100);
    const free = await capital(wallet, 100);
    await expect(admin(`update journal_entries set shift_id = null where id = $1`, [e])).rejects.toThrow(/E_LEDGER_IMMUTABLE/);
    await expect(admin(`update journal_entries set shift_id = $2 where id = $1`, [free, s])).rejects.toThrow(/E_LEDGER_IMMUTABLE/);
    await expect(admin(`update journal_entries set memo = 'x' where id = $1`, [e])).rejects.toThrow(/E_LEDGER_IMMUTABLE/);
    await expect(admin(`delete from journal_entries where id = $1`, [e])).rejects.toThrow(/E_LEDGER_IMMUTABLE/);
    expect((await admin(`select action from audit_log where entity = 'journal_entries' and entity_id = $1`, [e])).rows).toEqual([{ action: 'insert' }]);
    expect((await admin(`select action from audit_log where entity = 'shifts' and entity_id = $1`, [s])).rows).toEqual([{ action: 'insert' }]);
  });

  it('دفعة لسه بتتسجل والوردية بتتقفل: القفل بيستناها ويحسبها', async () => {
    const b = await box();
    const s = await open(b, 0);
    await begin(db2, O);
    await db2.query(`select owner_capital($1, $2, 7000, 'سبب اختبار')`, [id(), b]);
    const closing = close(s, 7000);
    let done = false;
    void closing.then(() => (done = true));
    await new Promise((r) => setTimeout(r, 400));
    expect(done).toBe(false);
    await db2.query('commit');
    expect(await closing).toEqual({ expected: 7000, counted: 7000, diff: 0 });
  });

  it('قفلين في نفس اللحظة: واحد بس بينجح، وفتحين في نفس اللحظة: وردية واحدة', async () => {
    const b = await box();
    const s = await open(b, 0);
    const c = await Promise.allSettled([as(O, `select close_shift($1, 0, null)`, [s]), as(O, `select close_shift($1, 0, null)`, [s], db2)]);
    expect(c.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    const o = await Promise.allSettled([as(O, `select open_shift($1, $2, 0)`, [id(), b]), as(O, `select open_shift($1, $2, 0)`, [id(), b], db2)]);
    expect(o.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(String((o.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/E_SHIFT_OPEN/);
  });

  it('في كل الورديات: البداية + الداخل - الخارج = رصيد الدفتر، ومفيش حركة كاش من غير وردية غير الافتتاحي وفرق البداية', async () => {
    const rows = (await as(O, `select drawer_shifts() r`)).rows[0].r as { expected: number; shift: null | { opening_count: number; cash_in: number; cash_out: number } }[];
    const live = rows.filter((r) => r.shift);
    expect(live.length).toBeGreaterThan(3);
    for (const r of live) expect(r.shift!.opening_count + r.shift!.cash_in - r.shift!.cash_out).toBe(r.expected);
    const loose = await admin(
      `select distinct e.source_type from journal_entries e join journal_lines l on l.entry_id = e.id join accounts a on a.id = l.account_id and a.method = 'cash'
       where e.shop_id = $1 and e.shift_id is null order by 1`,
      [shop],
    );
    // capital وexpense: من اختبارات "الإلزام مقفول" و"خزنة بالسالب"
    expect(loose.rows.map((r) => r.source_type)).toEqual(['capital', 'drawer_close', 'expense', 'opening']);
  });

  it('البيانات التجريبية بتتحمل وتتمسح في محل جديد من غير وردية', async () => {
    const u = await user(`sh-d-${tag}@a.test`);
    await as(u, `select bootstrap_account('تجربة', 'محل تجربة')`);
    await as(u, `select load_demo()`);
    await as(u, `select clear_demo()`);
    // والإعفاء ما بيسيبش أثر: الكاش العادي لسه محتاج وردية
    const c = (await as(u, `select id from accounts where code = 'cash_cash'`)).rows[0].id;
    await expect(as(u, `select owner_capital($1, $2, 100, 'سبب اختبار')`, [id(), c])).rejects.toThrow(/E_SHIFT_REQUIRED/);
  });

  it('النسخة الاحتياطية: الورديات وربط القيود بيرجعوا في محل جديد', async () => {
    // 0110: ودفعة اتأخرت عن وردية مقفولة، عشان المحل المسترجع ما ياخدش نفس الزيادة مرتين
    const b = await box();
    const s0 = await open(b, 0);
    const at = (await admin(`select clock_timestamp()::text t`)).rows[0].t;
    await close(s0, 6000);
    await as(O, `select record_payment($1, $2, $3, 4000, p_allow_overpay => true, p_collected_at => $4::timestamptz)`, [id(), cust, b, at]);
    const snap = (await admin(`select backup_snapshot($1) b`, [shop])).rows[0].b;
    const u = await user(`sh-n-${tag}@a.test`);
    const ns = (await as(u, `select (bootstrap_account('صاحب جديد', 'محل مسترجع')).shop_id s`)).rows[0].s;
    await as(u, `select restore_backup($1)`, [JSON.stringify(snap)]);
    const cnt = async (s: string) =>
      (await admin(`select (select count(*) from shifts where shop_id = $1)::int n, (select count(*) from shifts where shop_id = $1 and status = 'open')::int o,
        (select count(*) from journal_entries e join shifts h on h.id = e.shift_id and h.shop_id = e.shop_id where e.shop_id = $1)::int e`, [s])).rows[0];
    expect(await cnt(ns)).toEqual(await cnt(shop));
    expect((await cnt(ns)).e).toBeGreaterThan(5);
    const late = async (s: string) =>
      (await admin(`select x.amount::int, x.from_overage::int from shift_late x join shifts h on h.id = x.shift_id and h.shop_id = x.shop_id join journal_entries e on e.id = x.entry_id and e.shop_id = x.shop_id where x.shop_id = $1`, [s])).rows;
    expect(await late(shop)).toEqual([{ amount: 4000, from_overage: 4000 }]);
    expect(await late(ns)).toEqual(await late(shop));
  });
});
