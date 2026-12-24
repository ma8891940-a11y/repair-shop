// 0099: حقوق الملكية للمحل كله زي المعادلة، في أي فرع وأي فترة. كل رقم متحسب باليد (بالقروش)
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
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(branch ? { 'x-branch-id': branch } : {})]);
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

d('حقوق الملكية للمحل كله (0099)', () => {
  let O: string, R: string, main: string;
  const B2 = id();
  const P = id();
  const acc: Record<string, string> = {};
  const hour = (n: number) => new Date(Date.now() + n * 3600_000).toISOString();
  const TODAY = [hour(-1), hour(1)];
  const EMPTY = [hour(24), hour(48)]; // فترة مفيهاش ولا حركة
  const pos = async (u: string, b: string | null, [from, to] = TODAY) => (await as(u, `select financial_position($1, $2, $3) p`, [from, to, b])).rows[0].p;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`eq-o-${tag}@e.test`);
    const shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الفروع')).shop_id s`)).rows[0].s;
    const em = `eq-r-${tag}@e.test`;
    await as(O, `insert into staff_invites(shop_id, email, full_name, role) values (gen_random_uuid(), $1, 'استقبال', 'reception')`, [em]);
    R = await user(em);
    await as(R, `select bootstrap_account('استقبال')`);
    await as(O, `select set_staff_override($1, 'finance', 'view', true)`, [R]);
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع المعادي', 'B2', null, null)`, [B2]);
    for (const r of (await as(O, `select id, code from accounts where code is not null`)).rows) acc[r.code] = r.id;
    const cash2 = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, B2])).rows[0].id;

    // الرئيسي: رأس مال 10,000، وشريك بالنص دخل بـ 5,000، وربح 1,400 اتوزع نصه على الشريك
    await as(O, `select owner_capital($1, $2, 1000000, 'اختبار')`, [id(), acc.cash_cash], main);
    await as(O, `insert into partners(id, shop_id, name, share_bp) values ($1, gen_random_uuid(), 'كريم', 5000)`, [P]);
    await as(O, `select partner_capital_in($1, $2, 'cash', 500000, null, $3)`, [id(), P, acc.cash_cash], main);
    const it = id();
    const sup = id();
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'accessory', 'جراب')`, [it]);
    await as(O, `insert into suppliers(id, shop_id, name) values ($1, gen_random_uuid(), 'مورد')`, [sup]);
    await as(O, `select record_purchase($1, $2, $3::jsonb, $4)`, [id(), sup, JSON.stringify([{ item: it, qty: 12, unit_cost: 10000 }]), acc.cash_cash], main);
    await as(O, `select record_sale($1, $2::jsonb, $3)`, [id(), JSON.stringify([{ item: it, qty: 10, price: 25000 }]), acc.cash_cash], main);
    await as(O, `select record_expense($1, $2, $3, 10000)`, [id(), acc.exp_rent, acc.cash_cash], main);
    await as(O, `select distribute_profit($1, $2, $3)`, [id(), ...TODAY], main);
    // المعادي: رأس مال 2,000، ومصروف 300، وسحب 100
    await as(O, `select owner_capital($1, $2, 200000, 'اختبار')`, [id(), cash2], B2);
    await as(O, `select record_expense($1, $2, $3, 30000)`, [id(), acc.exp_rent, cash2], B2);
    await as(O, `select owner_drawing($1, $2, 10000, 'اختبار')`, [id(), cash2], B2);
  }, 60_000);
  afterAll(async () => db?.end());

  it('نفس حقوق الملكية في كل الفروع وفي كل فرع، ومطابقة للمعادلة، ومهما الفترة اتغيّرت', async () => {
    for (const b of [null, main, B2])
      for (const period of [TODAY, EMPTY]) {
        const p = await pos(O, b, period);
        const e = p.equity_parts;
        // المحتجزة = 1,400 ربح الرئيسي − 300 مصروف المعادي − 700 نصيب الشريك
        expect(e, `${b} ${period[0]}`).toEqual({
          owner_capital: 1200000, drawings: 10000, retained: 140000 - 30000 - 70000,
          partners: [{ id: P, name: 'كريم', share_bp: 5000, capital: 500000, current: 70000 }],
        });
        const total = e.owner_capital - e.drawings + e.retained + e.partners[0].capital + e.partners[0].current;
        expect(p.equation).toEqual({ assets: total, liabilities: 0, equity: total - 110000, earnings: 110000 });
        expect(p.balanced).toBe(true);
        expect(p.debits).toBe(p.credits);
      }
  });

  it('أرقام الفرع لسه بتاعة الفرع: الكاش والمخزون والربح وقيمة المحل، والفترة لسه بتفلتر الربح', async () => {
    const [all, m, b2] = [await pos(O, null), await pos(O, main), await pos(O, B2)];
    expect([m.cash, m.inventory, m.profit, m.net_worth]).toEqual([1000000 + 500000 - 120000 + 250000 - 10000, 20000, 140000, 1640000]);
    expect([b2.cash, b2.inventory, b2.profit, b2.net_worth]).toEqual([160000, 0, -30000, 160000]);
    expect([all.cash, all.inventory, all.profit, all.net_worth]).toEqual([1780000, 20000, 110000, 1800000]);
    expect((await pos(O, null, EMPTY)).profit).toBe(0);
  });

  it('الموظف: لسه من غير حقوق ملكية ولا معادلة', async () => {
    for (const b of [null, main]) expect(await pos(R, b)).toMatchObject({ equity_parts: null, equation: null, net_worth: null });
  });
});
