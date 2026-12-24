// 0101: قيمة الفرع بعد نقل بضاعة بين الفروع: تكلفة اللي اتباع مش دين على الفرع. كل رقم متحسب باليد (بالقروش)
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

d('قيمة الفرع بعد نقل البضاعة (0101)', () => {
  let O: string, main: string, item: string;
  const B2 = id();
  const pos = async (b: string | null) => {
    const p = (await as(O, `select financial_position(now() - interval '1 hour', now() + interval '1 hour', $1) p`, [b])).rows[0].p;
    return { cash: p.cash, inventory: p.inventory, receivables: p.receivables, payables: p.payables, net_worth: p.net_worth };
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`nw-o-${tag}@e.test`);
    const shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الفروع')).shop_id s`)).rows[0].s;
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع المعادي', 'B2', null, null)`, [B2]);
    const cash = async (b: string) => (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b])).rows[0].id;
    const [cash1, cash2] = [await cash(main), await cash(B2)];
    const [it, sup] = [id(), id()];
    item = it;
    await as(O, `insert into items(id, shop_id, kind, name) values ($1, gen_random_uuid(), 'accessory', 'جراب')`, [it]);
    await as(O, `insert into suppliers(id, shop_id, name) values ($1, gen_random_uuid(), 'مورد')`, [sup]);
    // الرئيسي: رأس مال 10,000، واشترى 10 بـ 100 كاش، ونقل 4 للمعادي
    await as(O, `select owner_capital($1, $2, 1000000, 'اختبار')`, [id(), cash1], main);
    await as(O, `select record_purchase($1, $2, $3::jsonb, $4)`, [id(), sup, JSON.stringify([{ item: it, qty: 10, unit_cost: 10000 }]), cash1], main);
    await as(O, `select transfer_stock($1, $2, 4, $3, $4)`, [id(), it, main, B2], main);
    // المعادي: باع 3 من المنقول بـ 150 كاش، واشترى واحدة بـ 100 على الحساب (دين حقيقي لازم يفضل)
    await as(O, `select record_sale($1, $2::jsonb, $3)`, [id(), JSON.stringify([{ item: it, qty: 3, price: 15000 }]), cash2], B2);
    await as(O, `select record_purchase($1, $2, $3::jsonb)`, [id(), sup, JSON.stringify([{ item: it, qty: 1, unit_cost: 10000 }])], B2);
  }, 60_000);
  afterAll(async () => db?.end());

  it('التزامات الفرع = ديونه الحقيقية بس، وقيمته = كاشه + بضاعته − ديونه', async () => {
    expect(await pos(B2)).toEqual({ cash: 45000, inventory: 20000, receivables: 0, payables: 10000, net_worth: 55000 });
  });

  it('الفرع اللي نقل والمحل كله: زي ما هم', async () => {
    expect(await pos(main)).toEqual({ cash: 900000, inventory: 60000, receivables: 0, payables: 0, net_worth: 960000 });
    expect(await pos(null)).toEqual({ cash: 945000, inventory: 80000, receivables: 0, payables: 10000, net_worth: 1015000 });
  });

  it('مجموع الفروع = المحل كله', async () => {
    const [m, b, all] = [await pos(main), await pos(B2), await pos(null)];
    for (const k of ['cash', 'inventory', 'payables', 'net_worth'] as const) expect(m[k] + b[k], k).toBe(all[k]);
  });

  it('عكس نقل البضاعة بيرجّع قيمة الفرعين زي ما كانت، والمحل كله ما بيتغيّرش', async () => {
    const before = [await pos(main), await pos(B2), await pos(null)];
    const e = (await as(O, `select transfer_stock($1, $2, 2, $3, $4) e`, [id(), item, main, B2], main)).rows[0].e;
    expect((await pos(main)).net_worth).toBe(940000); // 960,000 − 2 × 10,000
    expect((await pos(B2)).net_worth).toBe(75000);
    expect(await pos(null)).toEqual(before[2]);
    await as(O, `select reverse_entry($1, 'اتلغى')`, [e], main);
    expect([await pos(main), await pos(B2), await pos(null)]).toEqual(before);
  });
});
