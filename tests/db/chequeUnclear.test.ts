// 0109: فك قفل الشيك اللي اتصرف: قيد عكسي للصرف، والشيك بيرجع منتظر، والأرصدة زي ما كانت، والصلاحيات والمحلات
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
const FROM = () => new Date(Date.now() - 3600_000).toISOString();
const TO = () => new Date(Date.now() + 3600_000).toISOString();

d('فك قفل الشيك (0109)', () => {
  let O = '';
  let R = ''; // استقبال معاه "المالية: يشوف ويضيف" بس
  let X = ''; // صاحب محل تاني
  let shop = '';
  let main = '';
  let bank = '';
  let cash = '';
  let cust = '';
  let sup = '';
  let no = 0;

  const box = async (a: string) => Number((await admin(`select coalesce(sum(debit - credit), 0)::bigint b from journal_lines where account_id = $1`, [a])).rows[0].b);
  const party = async (p: string, code: string) =>
    Number((await admin(`select coalesce(sum(l.debit - l.credit), 0)::bigint b from journal_lines l join accounts a on a.id = l.account_id where a.code = $2 and l.party_id = $1`, [p, code])).rows[0].b);
  const cheque = async (c: string) => (await admin(`select status, settle_entry_id, settled_at from cheques where id = $1`, [c])).rows[0];
  const PENDING = { status: 'pending', settle_entry_id: null, settled_at: null };
  const entries = async () => Number((await admin(`select count(*) n from journal_entries where shop_id = $1`, [shop])).rows[0].n);
  const lines = async (e: string) =>
    (await admin(`select account_id, party_id, debit::text, credit::text from journal_lines where entry_id = $1 order by account_id`, [e])).rows as { account_id: string; party_id: string | null; debit: string; credit: string }[];

  /** شيك عميل جديد (0065): من غير قيد وقت الاستلام */
  const fresh = async (amount: number, device: string | null = null) => {
    const c = id();
    await as(O, `select cheque_receive($1, $2, $3, null, '2026-12-31', $4, null, $5)`, [c, cust, `N-${++no}`, amount, device], main);
    return c;
  };
  /** شيك عميل بالطريقة القديمة (قبل 0065): قيد استلام "تحت التحصيل" */
  const legacy = async (amount: number) => {
    const c = id();
    await db.query('begin');
    try {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: O, role: 'authenticated' })]);
      const e = (await db.query(`select ledger_post('cheque_in', $1, null, jsonb_build_array(
          ledger_line(ledger_acc('cheques_in'), $2, 0, 'customer', $3), ledger_line(ledger_acc('ar'), 0, $2, 'customer', $3)), null, $1) e`, [c, amount, cust])).rows[0].e;
      await db.query(`insert into cheques(id, shop_id, branch_id, direction, party_type, party_id, cheque_no, due_date, amount, entry_id)
          values ($1, $2, $3, 'in', 'customer', $4, $5, '2026-12-31', $6, $7)`, [c, shop, main, cust, `L-${++no}`, amount, e]);
      await db.query('commit');
    } catch (err) {
      await db.query('rollback');
      throw err;
    }
    return c;
  };
  const issued = async (amount: number) => {
    const c = id();
    await as(O, `select cheque_issue($1, $2, $3, null, '2026-12-31', $4)`, [c, sup, `S-${++no}`, amount], main);
    return c;
  };
  const clear = async (c: string, b = bank) => (await as(O, `select cheque_clear($1, $2, $3) e`, [id(), c, b], main)).rows[0].e as string;
  const unclear = async (c: string, u = O, op = id(), reason = 'اتصرف بالغلط') => (await as(u, `select cheque_unclear($1, $2, $3) e`, [op, c, reason], main)).rows[0].e as string;
  /** المعادلة متوازنة، وفحص سلامة البيانات من غير أي ملاحظة */
  const healthy = async () => {
    const r = (await as(O, `select financial_position($1, $2) ->> 'balanced' b, integrity_report() i`, [FROM(), TO()])).rows[0];
    expect(r).toEqual({ b: 'true', i: [] });
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`unc-o-${tag}@c.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل فك القفل')).shop_id s`)).rows[0].s;
    X = await user(`unc-x-${tag}@c.test`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    [bank, cash] = await Promise.all(['cash_bank_transfer', 'cash_cash'].map(async (c) => (await admin(`select id from accounts where shop_id = $1 and code = $2`, [shop, c])).rows[0].id));
    const em = `unc-r-${tag}@c.test`;
    await as(O, `insert into staff_invites(shop_id, email, full_name, role, branch_ids) values (gen_random_uuid(), $1, 'استقبال', 'reception', $2)`, [em, [main]]);
    R = await user(em);
    await as(R, `select bootstrap_account('استقبال')`);
    for (const op of ['view', 'add']) await as(O, `select set_staff_override($1, 'finance', $2, true)`, [R, op]);
    await as(O, `select owner_capital($1, $2, 1000000, 'سبب اختبار')`, [id(), bank], main);
    await as(O, `select owner_capital($1, $2, 1000000, 'سبب اختبار')`, [id(), cash], main);
    cust = id();
    sup = id();
    const item = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', '01033335555')`, [cust]);
    await as(O, `insert into suppliers(id, shop_id, name) values ($1, gen_random_uuid(), 'مورد')`, [sup]);
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'part', 'شاشة')`, [item]);
    await as(O, `select record_purchase($1, $2, $3::jsonb, null)`, [id(), sup, JSON.stringify([{ item, qty: 4, unit_cost: 200000 }])], main);
    await as(O, `select record_sale($1, $2::jsonb, null, $3)`, [id(), JSON.stringify([{ item, qty: 1, price: 500000 }]), cust], main);
  }, 60_000);
  afterAll(async () => db?.end());

  it.each([
    ['شيك عميل جديد (من غير قيد استلام)', () => fresh(120000)],
    ['شيك عميل قديم (بقيد استلام)', () => legacy(120000)],
    ['شيك لمورد', () => issued(120000)],
  ])('%s: الخزنة والأطراف بترجع زي ما كانت قبل الصرف، والشيك منتظر، والقيد عكس الصرف بالظبط', async (_n, make) => {
    const c = await make();
    const snap = async () => [await box(bank), await party(cust, 'ar'), await party(cust, 'cheques_in'), await party(sup, 'ap'), await party(sup, 'cheques_out')];
    const before = await snap();
    const e = await clear(c);
    expect(await snap()).not.toEqual(before);
    const r = await unclear(c);
    expect(await snap()).toEqual(before);
    expect(await cheque(c)).toEqual(PENDING);
    expect((await admin(`select source_type, reverses_id from journal_entries where id = $1`, [r])).rows[0]).toEqual({ source_type: 'reversal', reverses_id: e });
    expect(await lines(r)).toEqual((await lines(e)).map((l) => ({ ...l, debit: l.credit, credit: l.debit })));
    const log = (await admin(`select actor_id, after ->> 'reversal_id' rev, after ->> 'reason' reason from audit_log where action = 'cheque_unclear' and entity_id = $1`, [c])).rows;
    expect(log).toEqual([{ actor_id: O, rev: r, reason: 'اتصرف بالغلط' }]);
    await healthy();
  });

  it('الباب الوحيد: reverse_entry على قيد الصرف مرفوض، قبل فك القفل وبعده', async () => {
    const c = await fresh(1000);
    const e = await clear(c);
    await expect(as(O, `select reverse_entry($1, 'غلط')`, [e])).rejects.toThrow(/E_CHEQUE_REVERSAL/);
    // العلامة بتخص قيد واحد: فك قفل شيك تاني ما بيفتحش الباب للشيك ده
    await unclear(await (async () => { const o = await fresh(500); await clear(o); return o; })());
    await expect(as(O, `select reverse_entry($1, 'غلط')`, [e])).rejects.toThrow(/E_CHEQUE_REVERSAL/);
    expect((await cheque(c)).status).toBe('cleared');
    const n = await entries();
    await unclear(c);
    expect(await entries()).toBe(n + 1);
    await expect(as(O, `select reverse_entry($1, 'غلط')`, [e])).rejects.toThrow(/E_ALREADY_REVERSED|E_CHEQUE_REVERSAL/);
    await healthy();
  });

  it('نفس العملية مرتين: نفس القيد ومفيش جديد. وعملية جديدة على شيك منتظر مرفوضة', async () => {
    const c = await fresh(2000);
    await clear(c);
    const op = id();
    const r = await unclear(c, O, op);
    const n = await entries();
    expect(await unclear(c, O, op)).toBe(r);
    await expect(unclear(c)).rejects.toThrow(/E_CHEQUE_NOT_CLEARED/);
    expect(await entries()).toBe(n);
    await healthy();
  });

  it('شيك منتظر أو مرفوض، أو من غير سبب: مرفوض ومفيش قيد', async () => {
    const [p, b, k] = [await fresh(3000), await fresh(3000), await fresh(3000)];
    await as(O, `select cheque_bounce($1, $2, 'رصيد')`, [id(), b], main);
    await clear(k);
    const n = await entries();
    await expect(unclear(p)).rejects.toThrow(/E_CHEQUE_NOT_CLEARED/);
    await expect(unclear(b)).rejects.toThrow(/E_CHEQUE_NOT_CLEARED/);
    await expect(unclear(k, O, id(), '   ')).rejects.toThrow(/E_REASON_REQUIRED/);
    expect(await entries()).toBe(n);
    expect((await cheque(k)).status).toBe('cleared');
    await healthy();
  });

  it('الصلاحيات: محل تاني ما يلاقيهوش، والاستقبال من غير إذن التصحيح لأ، وبالإذن آه', async () => {
    const c = await fresh(4000);
    await clear(c);
    await expect(as(X, `select cheque_unclear($1, $2, 'x')`, [id(), c])).rejects.toThrow(/E_NOT_FOUND/);
    await expect(unclear(c, R)).rejects.toThrow(/E_FORBIDDEN/);
    expect((await cheque(c)).status).toBe('cleared');
    await as(O, `select set_can_correct($1, true)`, [R]);
    await unclear(c, R);
    expect(await cheque(c)).toEqual(PENDING);
    // إذن التصحيح لوحده من غير "المالية: يضيف" ما يكفيش (نفس شرط الزرار في الشاشة)
    await clear(c);
    await as(O, `select set_staff_override($1, 'finance', 'add', null)`, [R]);
    await expect(unclear(c, R)).rejects.toThrow(/E_FORBIDDEN/);
    await healthy();
  });

  it('خزنة غلط: بعد فك القفل بيتصرف في خزنة تانية، والأولى رجعت بالظبط', async () => {
    const c = await fresh(5000);
    const [b0, k0, ar0] = [await box(bank), await box(cash), await party(cust, 'ar')];
    await clear(c, cash);
    await unclear(c);
    await clear(c, bank);
    expect([await box(bank), await box(cash), await party(cust, 'ar')]).toEqual([b0 + 5000, k0, ar0 - 5000]);
    expect((await cheque(c)).status).toBe('cleared');
    await healthy();
  });

  it('رجع من البنك بعد الصرف: فك القفل وبعدين رفض، والعميل عليه المبلغ كله ومفيش فلوس اتحركت', async () => {
    for (const c of [await fresh(6000), await legacy(6000)]) {
      const [b0, ar0, in0] = [await box(bank), await party(cust, 'ar'), await party(cust, 'cheques_in')];
      await clear(c);
      await unclear(c);
      await as(O, `select cheque_bounce($1, $2, 'رجع من البنك')`, [id(), c], main);
      expect(await box(bank)).toBe(b0);
      // القديم: الدين اتخصم وقت الاستلام، فالرفض بيرجّعه من "تحت التحصيل"
      expect((await party(cust, 'ar')) + (await party(cust, 'cheques_in'))).toBe(ar0 + in0);
      expect(await party(cust, 'cheques_in')).toBe(0);
      expect((await cheque(c)).status).toBe('bounced');
      await healthy();
    }
  });

  it('شيك على جهاز: بعد فك القفل الجهاز بيرجع مش مدفوع، والتسليم ممنوع', async () => {
    const dv = id();
    await as(O, `insert into devices(id, customer_id, brand, model, issue) values ($1, $2, 'Samsung', 'A54', 'شاشة')`, [dv, cust], main);
    await as(O, `insert into device_costs(shop_id, device_id, final_cost) values (gen_random_uuid(), $1, 7000)`, [dv], main);
    for (const st of ['inspecting', 'in_repair', 'repaired', 'ready']) await as(O, `update devices set status = $2 where id = $1`, [dv, st], main);
    const c = await fresh(7000, dv);
    await clear(c);
    const paid = async () => Number((await as(O, `select device_money($1) ->> 'paid' p`, [dv], main)).rows[0].p);
    expect(await paid()).toBe(7000);
    await unclear(c);
    expect(await paid()).toBe(0);
    await expect(as(O, `update devices set status = 'delivered' where id = $1`, [dv], main)).rejects.toThrow(/E_UNPAID/);
    await healthy();
  });
});
