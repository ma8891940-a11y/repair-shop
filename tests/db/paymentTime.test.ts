// 0110: دفعة اتحصّلت من غير نت بتتسجل بتاريخ التحصيل وورديته، والوردية المقفولة أرقامها ما بتتغيّرش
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
async function begin(c: pg.Client, uid: string) {
  await c.query('begin');
  await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await c.query('set local role authenticated');
}
async function as(uid: string, sql: string, params: unknown[] = [], c = db) {
  await begin(c, uid);
  try {
    const r = await c.query(sql, params);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  }
}
const id = () => randomUUID();
const tag = randomUUID().slice(0, 6);
const PAY = `select record_payment($1, $2, $3, $4, p_allow_overpay => true, p_collected_at => $5::timestamptz) e`;

d('وقت تحصيل الدفعة (0110)', () => {
  let O = '';
  let shop = '';
  let cust = '';
  let cust2 = '';
  let over = '';
  let nb = 0;
  const bal = async (a: string) => Number((await admin(`select coalesce(sum(debit - credit), 0) b from journal_lines where account_id = $1`, [a])).rows[0].b);
  const debt = async (c = cust) => Number((await admin(`select coalesce(sum(l.debit - l.credit), 0) b from journal_lines l join accounts a on a.id = l.account_id where a.kind = 'receivable' and l.party_id = $1`, [c])).rows[0].b);
  // نص عشان الميكروثانية ما تضيعش
  const now = async () => (await admin(`select clock_timestamp()::text t`)).rows[0].t as string;
  const yesterday = async (h: number) =>
    (await admin(`select (((now() at time zone 'Africa/Cairo')::date - 1 + make_interval(hours => $1)) at time zone 'Africa/Cairo')::text t`, [h])).rows[0].t as string;
  const box = async () => {
    const b = id();
    await as(O, `select save_branch($1, $2, $3, null, null)`, [b, `فرع ${++nb}`, `P${nb}`]);
    return (await admin(`select id from accounts where branch_id = $1 and method = 'cash'`, [b])).rows[0].id as string;
  };
  const open = async (b: string, count: number) => {
    const s = id();
    await as(O, `select open_shift($1, $2, $3)`, [s, b, count]);
    return s;
  };
  const close = (s: string, count: number) => as(O, `select close_shift($1, $2, null)`, [s, count]);
  const pay = async (b: string, n: number, at: string | null, p = id(), c = cust) => (await as(O, PAY, [p, c, b, n, at])).rows[0].e as string;
  const entry = async (e: string) =>
    (await admin(`select occurred_at::text at, created_at::text made, shift_id, (occurred_at = created_at) same from journal_entries where id = $1`, [e])).rows[0] as { at: string; made: string; shift_id: string | null; same: boolean };
  const lines = async (e: string) =>
    (await admin(`select a.id, l.debit::int d, l.credit::int c from journal_lines l join accounts a on a.id = l.account_id where l.entry_id = $1 and a.kind <> 'receivable'`, [e])).rows;
  const report = async (s: string) => (await as(O, `select shift_report($1) r`, [s])).rows[0].r as Record<string, never> & { late_count: number; late_amount: number; late_from_overage: number; cash_in: number };
  const stored = async (s: string) => (await admin(`select row_to_json(x)::text j from shifts x where id = $1`, [s])).rows[0].j as string;
  /** وردية اتفتحت على صفر واتقفلت بزيادة، ومعاها لحظة جواها */
  const closedWith = async (overage: number) => {
    const b = await box();
    const s = await open(b, 0);
    const at = await now();
    await close(s, overage);
    return { b, s, at };
  };
  const dayCash = async (b: string, back: number) => {
    const r = (await as(O, `select day_cash_report((((now() at time zone 'Africa/Cairo')::date - $1::int)::timestamp at time zone 'Africa/Cairo'), (((now() at time zone 'Africa/Cairo')::date - $1::int + 1)::timestamp at time zone 'Africa/Cairo'), null) r`, [back])).rows[0].r;
    return ((r.cashboxes as { id: string; in: number; out: number }[]).find((x) => x.id === b) ?? { in: 0, out: 0 }) as { in: number; out: number };
  };

  /** التحصيل النقدي للمحل كله في يوم */
  const collected = async (back: number) =>
    Number(
      (
        (await as(O, `select day_cash_report((((now() at time zone 'Africa/Cairo')::date - $1::int)::timestamp at time zone 'Africa/Cairo'), (((now() at time zone 'Africa/Cairo')::date - $1::int + 1)::timestamp at time zone 'Africa/Cairo'), null) r`, [back])).rows[0].r
          .collections as { method: string; total: number }[]
      ).find((c) => c.method === 'cash')?.total ?? 0,
    );

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    db2 = new pg.Client({ connectionString: url });
    await db.connect();
    await db2.connect();
    for (const c of [db, db2]) await c.query(`set app.no_shift = ''`);
    O = id();
    await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [O, `pt-o-${tag}@a.test`]);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل وقت التحصيل')).shop_id s`)).rows[0].s;
    await admin(`set session_replication_role = replica`);
    await admin(`update shops set plan_code = (select code from plans where max_staff is null limit 1) where id = $1`, [shop]);
    await admin(`set session_replication_role = origin`);
    over = (await admin(`select id from accounts where shop_id = $1 and code = 'overage'`, [shop])).rows[0].id;
    [cust, cust2] = [id(), id()];
    for (const [c, ph] of [[cust, '01012340001'], [cust2, '01012340002']]) await as(O, `insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل', $3)`, [c, shop, ph]);
  }, 60_000);
  afterAll(async () => {
    await db?.end();
    await db2?.end();
  });

  it('1) تاريخ القيد والدفعة = وقت التحصيل، وبتظهر في تقرير امبارح مش النهارده', async () => {
    const b = await box();
    await open(b, 0);
    const at = await yesterday(10);
    const e = await pay(b, 5000, at);
    const r = (await admin(`select e.occurred_at = $2::timestamptz as day, e.created_at > now() - interval '1 minute' as fresh, p.created_at = $2::timestamptz as pday from journal_entries e join payments p on p.entry_id = e.id where e.id = $1`, [e, at])).rows[0];
    expect(r).toEqual({ day: true, fresh: true, pday: true });
    expect((await dayCash(b, 1)).in).toBe(5000);
    expect((await dayCash(b, 0)).in).toBe(0);
  });

  it('2) الوردية وقت التحصيل لسه مفتوحة: الدفعة جواها، ومن غير سطر متأخر', async () => {
    const b = await box();
    const s = await open(b, 0);
    const e = await pay(b, 7000, await now());
    expect((await entry(e)).shift_id).toBe(s);
    expect(await report(s)).toMatchObject({ cash_in: 7000, late_count: 0, late_amount: 0 });
  });

  it('3) الوردية اتقفلت بزيادة: الدفعة بترجع من الزيادة، والدرج وأرقام الوردية ما بيتغيّروش', async () => {
    const o0 = await bal(over);
    const { b, s, at } = await closedWith(20000);
    const [before, cash, owed] = [await stored(s), await bal(b), await debt()];
    const e = await pay(b, 15000, at);
    expect(await lines(e)).toEqual([{ id: over, d: 15000, c: 0 }]);
    expect(await bal(b)).toBe(cash);
    expect(await bal(over)).toBe(o0 - 5000);
    expect(await debt()).toBe(owed - 15000);
    expect((await admin(`select occurred_at = $2::timestamptz ok from journal_entries where id = $1`, [e, at])).rows[0].ok).toBe(true);
    expect(await stored(s)).toBe(before);
    expect(await report(s)).toMatchObject({ late_count: 1, late_amount: 15000, late_from_overage: 15000 });
    expect((await admin(`select amount::int, from_overage::int, entry_id from shift_late where shift_id = $1`, [s])).rows).toEqual([{ amount: 15000, from_overage: 15000, entry_id: e }]);

    // 4) التانية: الباقي من الزيادة 50 بس، والـ50 التانية في الدرج المفتوح
    const s2 = await open(b, 20000);
    const e2 = await pay(b, 10000, at);
    expect(await bal(b)).toBe(cash + 5000);
    expect((await entry(e2)).shift_id).toBe(s2);
    expect((await report(s2)).cash_in).toBe(5000);
    expect(await report(s)).toMatchObject({ late_count: 2, late_amount: 25000, late_from_overage: 20000 });
    expect(await stored(s)).toBe(before);
  });

  it('دفعتين متأخرتين في نفس اللحظة ما ياخدوش نفس الزيادة', async () => {
    const { b, s, at } = await closedWith(10000);
    await open(b, 10000);
    await begin(db, O);
    await db.query(PAY, [id(), cust, b, 10000, at]);
    const second = as(O, PAY, [id(), cust2, b, 10000, at], db2);
    await new Promise((r) => setTimeout(r, 400));
    await db.query('commit');
    await second;
    expect(await report(s)).toMatchObject({ late_count: 2, late_amount: 20000, late_from_overage: 10000 });
    expect(await bal(b)).toBe(20000);
  });

  it('5) مقفولة من غير زيادة ومفيش درج مفتوح: E_SHIFT_REQUIRED من غير أي أثر، ونفس الرقم بينجح بعد فتح وردية', async () => {
    const { b, s, at } = await closedWith(0);
    const p = id();
    await expect(pay(b, 3000, at, p)).rejects.toThrow(/E_SHIFT_REQUIRED/);
    expect((await admin(`select (select count(*) from journal_entries where idem_key = $1)::int e, (select count(*) from shift_late where shift_id = $2)::int l`, [p, s])).rows[0]).toEqual({ e: 0, l: 0 });
    const s2 = await open(b, 0);
    const e = await pay(b, 3000, at, p);
    expect((await entry(e)).shift_id).toBe(s2);
    expect(await report(s)).toMatchObject({ late_amount: 3000, late_from_overage: 0 });
  });

  it('6) وقت في المستقبل بيتقصّر على دلوقتي. 8) ومن غير وقت: زي الأول بالظبط', async () => {
    const b = await box();
    const s = await open(b, 0);
    for (const at of [new Date(Date.now() + 86_400_000).toISOString(), null]) expect(await entry(await pay(b, 1000, at))).toMatchObject({ same: true, shift_id: s });
    const plain = (await as(O, `select record_payment($1, $2, $3, 1000, p_allow_overpay => true) e`, [id(), cust, b])).rows[0].e;
    expect(await entry(plain)).toMatchObject({ same: true, shift_id: s });
  });

  it('7) نفس الرقم مرتين بوقتين مختلفين: قيد واحد', async () => {
    const { b, s, at } = await closedWith(4000);
    const p = id();
    const e = await pay(b, 4000, at, p);
    expect(await pay(b, 4000, await yesterday(9), p)).toBe(e);
    expect(await report(s)).toMatchObject({ late_count: 1 });
  });

  it('9) سقف الدفعة لسه شغال مع وقت التحصيل', async () => {
    const b = await box();
    await open(b, 0);
    const c = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, $2, 'من غير دين', '01012340003')`, [c, shop]);
    await expect(as(O, `select record_payment($1, $2, $3, 100, p_collected_at => $4::timestamptz)`, [id(), c, b, await yesterday(10)])).rejects.toThrow(/E_OVERPAY:0\b/);
    await pay(b, 100, await yesterday(10), id(), c);
    expect(await debt(c)).toBe(-100);
  });

  const edit = async (e: string, b: string, amount: number) =>
    (await as(O, `select edit_entry($1, 'المبلغ غلط', $2::jsonb) e`, [e, JSON.stringify({ id: id(), customer: cust, cashbox: b, amount })])).rows[0].e as string;

  it('10) تعديل دفعة بيفضل في تاريخها، والأرصدة صح', async () => {
    const b = await box();
    await open(b, 0);
    const at = await yesterday(10);
    const owed = await debt();
    const ne = await edit(await pay(b, 10000, at), b, 12000);
    expect((await admin(`select occurred_at = $2::timestamptz ok from journal_entries where id = $1`, [ne, at])).rows[0].ok).toBe(true);
    expect(await bal(b)).toBe(12000);
    expect(await debt()).toBe(owed - 12000);
  });

  it('تعديل دفعة عادية اتسجلت في وقتها: ما بتاخدش من زيادة ورديتها، وما بتظهرش "متأخرة"', async () => {
    const b = await box();
    const s = await open(b, 0);
    const e = await pay(b, 10000, null);
    await close(s, 13000);
    await open(b, 13000);
    const o = await bal(over);
    await edit(e, b, 9000);
    expect(await bal(over)).toBe(o);
    expect(await bal(b)).toBe(12000);
    expect(await report(s)).toMatchObject({ late_count: 0 });
  });

  it('تعديل أو إلغاء دفعة متأخرة: الزيادة بترجع مكانها وتتاخد من جديد، مش مرتين', async () => {
    const { b, s, at } = await closedWith(10000);
    await open(b, 10000);
    const o = await bal(over);
    const ne = await edit(await pay(b, 10000, at), b, 8000);
    expect(await lines(ne)).toEqual([{ id: over, d: 8000, c: 0 }]);
    expect(await bal(over)).toBe(o + 8000);
    expect(await bal(b)).toBe(10000);
    expect(await report(s)).toMatchObject({ late_count: 1, late_amount: 8000, late_from_overage: 8000 });
    await as(O, `select reverse_entry($1, 'إلغاء')`, [ne]);
    expect(await bal(over)).toBe(o);
    expect(await report(s)).toMatchObject({ late_count: 0, late_amount: 0 });
  });

  it('قيد فرق القفلة اتلغى: مفيش زيادة تتاخد، والدفعة كلها في الدرج المفتوح', async () => {
    const { b, s, at } = await closedWith(10000);
    const s2 = await open(b, 10000);
    const ce = (await admin(`select dc.entry_id from shifts x join drawer_closings dc on dc.id = x.closing_id where x.id = $1`, [s])).rows[0].entry_id;
    await as(O, `select reverse_entry($1, 'العدّ غلط')`, [ce]);
    await pay(b, 10000, at);
    expect((await report(s2)).cash_in).toBe(10000);
    expect(await report(s)).toMatchObject({ late_amount: 10000, late_from_overage: 0 });
  });

  it('قيد فرق القفلة ما بيتلغيش بعد ما دفعة أخدت من زيادته، وبيتلغي بعد إلغاء الدفعة', async () => {
    const { b, s, at } = await closedWith(10000);
    await open(b, 10000);
    const ce = (await admin(`select dc.entry_id from shifts x join drawer_closings dc on dc.id = x.closing_id where x.id = $1`, [s])).rows[0].entry_id;
    const e = await pay(b, 10000, at);
    await expect(as(O, `select reverse_entry($1, 'العدّ غلط')`, [ce])).rejects.toThrow(/E_CLOSING_LATE_PAYMENT/);
    expect(await bal(b)).toBe(10000);
    await as(O, `select reverse_entry($1, 'إلغاء')`, [e]);
    await as(O, `select reverse_entry($1, 'العدّ غلط')`, [ce]);
    expect(await bal(b)).toBe(0);
  });

  it('shift_late: قراية بس، ومحل تاني ما يشوفش حاجة', async () => {
    expect((await as(O, `select count(*)::int n from shift_late`)).rows[0].n).toBeGreaterThan(3);
    await expect(as(O, `update shift_late set from_overage = 0`)).rejects.toThrow(/permission denied/);
    await expect(as(O, `delete from shift_late`)).rejects.toThrow(/permission denied/);
    await expect(as(O, `select shift_overage_left(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
    const x = id();
    await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [x, `pt-x-${tag}@a.test`]);
    await as(x, `select bootstrap_account('غريب', 'محل تاني')`);
    expect((await as(x, `select count(*)::int n from shift_late`)).rows[0].n).toBe(0);
  });

  it('إلغاء عادي لدفعة قديمة لسه بتاريخ النهارده، والدوال الداخلية مش متاحة', async () => {
    const b = await box();
    await open(b, 0);
    const e = await pay(b, 1000, await yesterday(10));
    await as(O, `select reverse_entry($1, 'إلغاء')`, [e]);
    expect((await admin(`select occurred_at = created_at same from journal_entries where reverses_id = $1`, [e])).rows[0].same).toBe(true);
    await expect(as(O, `select reverse_entry_at($1, 'x', now())`, [e])).rejects.toThrow(/permission denied/);
    await expect(as(O, `select payment_post($1, $2, $3, 100, null, null, null, true, now(), true)`, [id(), cust, b])).rejects.toThrow(/permission denied/);
  });

  it('التحصيل في تقرير اليوم = مبلغ الدفعة المتأخرة كله، والخزنة ما بتتحسبش مرتين', async () => {
    const { b, at } = await closedWith(20000);
    const c0 = await collected(0);
    const e1 = await pay(b, 15000, at);
    expect(await collected(0)).toBe(c0 + 15000);
    expect((await dayCash(b, 0)).in).toBe(20000);
    await open(b, 20000);
    const e2 = await pay(b, 10000, at);
    expect(await collected(0)).toBe(c0 + 25000);
    expect((await dayCash(b, 0)).in).toBe(25000);
    await edit(e1, b, 14000);
    expect(await collected(0)).toBe(c0 + 24000);
    await as(O, `select reverse_entry($1, 'إلغاء')`, [e2]);
    expect(await collected(0)).toBe(c0 + 14000);
  });

  it('فحص السلامة نضيف بعد دفعة متأخرة (كلها من الزيادة، وجزء منها)، ولسه بيمسك الفرق الحقيقي', async () => {
    const clean = async () => (await as(O, `select integrity_report() r`)).rows[0].r as { kind: string; amount: number; entry_id: string }[];
    const { b, at } = await closedWith(20000);
    await pay(b, 15000, at);
    await open(b, 20000);
    const e = await pay(b, 10000, at);
    expect(await clean()).toEqual([]);
    await admin(`set session_replication_role = replica`);
    try {
      await admin(`update payments set amount = amount + 1 where entry_id = $1`, [e]);
      expect((await clean()).filter((x) => x.entry_id === e)).toMatchObject([{ kind: 'payment_entry', amount: 1 }]);
      await admin(`update payments set amount = amount - 1 where entry_id = $1`, [e]);
    } finally {
      await admin(`set session_replication_role = origin`);
    }
  });

  it('الفترة مقفولة: الدفعة بتتوقف E_PERIOD_LOCKED، وبتتسجل بنفس الرقم بعد الفتح', async () => {
    const b = await box();
    await open(b, 0);
    const at = await yesterday(10);
    const p = id();
    await as(O, `select set_period_lock((now() at time zone 'Africa/Cairo')::date - 1)`);
    await expect(pay(b, 1000, at, p)).rejects.toThrow(/E_PERIOD_LOCKED/);
    await as(O, `select set_period_lock(null, 'فتح للاختبار')`);
    await pay(b, 1000, at, p);
    expect((await dayCash(b, 1)).in).toBe(1000);
  });

  // قرار: التصحيح والعكس الاتنين في يوم الدفعة، والدرج بيتأثر في الوردية المفتوحة دلوقتي
  it('تقرير اليومين بعد تعديل دفعة امبارح', async () => {
    const b = await box();
    const old = await yesterday(10);
    const s = await open(b, 0);
    const e = await pay(b, 10000, old);
    // تحصيلات امبارح في المحل كله: بتزيد 20 بس، مش 120
    const before = await collected(1);
    await edit(e, b, 12000);
    expect(await collected(1)).toBe(before + 2000);
    expect((await admin(`select occurred_at = $2::timestamptz ok, created_at > now() - interval '1 minute' fresh, shift_id from journal_entries where reverses_id = $1`, [e, old])).rows[0]).toEqual({ ok: true, fresh: true, shift_id: s });
    expect(await report(s)).toMatchObject({ cash_in: 22000, cash_out: 10000 });
    expect(await dayCash(b, 1)).toMatchObject({ in: 22000, out: 10000, closing: 12000 });
    expect(await dayCash(b, 0)).toMatchObject({ in: 0, out: 0 });
    expect(await bal(b)).toBe(12000);
  });
});
