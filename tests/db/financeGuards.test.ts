// حراسة دايمة على الحسابات: 1) الأصول = الالتزامات + حقوق الملكية  2) مجموع الفروع = المحل كله.
// كل حارس بيرجّع قايمة أخطاء: فاضية على الدفتر السليم، ولازم تتملي على دفتر مكسور عن قصد (عشان ما يبقاش حارس نايم).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const id = () => randomUUID();
const num = (x: unknown) => Number(x ?? 0);

d('حراسة الحسابات', () => {
  let O: string, shop: string, main: string, cash1: string;
  const [B2, EMPTY] = [id(), id()];
  const acc: Record<string, string> = {};

  /** أوامر باسم صاحب المحل في transaction واحد. breakIt بيكسر الدفتر الأول، وكل حاجة بترجع زي ما كانت */
  async function owner<T>(fn: () => Promise<T>, o: { branch?: string; breakIt?: () => Promise<unknown> } = {}): Promise<T> {
    await db.query('begin');
    try {
      if (o.breakIt) {
        await db.query('set local session_replication_role = replica'); // من غير الـ triggers اللي بتمنع الكسر ده
        await o.breakIt();
        await db.query('set local session_replication_role = origin');
      }
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: O, role: 'authenticated' })]);
      await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(o.branch ? { 'x-branch-id': o.branch } : {})]);
      await db.query('set local role authenticated');
      const r = await fn();
      await db.query('reset role');
      await db.query(o.breakIt ? 'rollback' : 'commit');
      return r;
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  }
  const run = (branch: string, sql: string, params: unknown[] = []) => owner(() => db.query(sql, params), { branch });
  const pos = async (b: string | null) =>
    (await db.query(`select financial_position(now() - interval '1 day', now() + interval '1 day', $1) p`, [b])).rows[0].p;

  /** الأصول = الالتزامات + حقوق الملكية: في معادلة الشاشة، وفي دفتر الفرع نفسه بالمستحق بين الفروع */
  async function equationErrors(b: string | null): Promise<string[]> {
    const out: string[] = [];
    const p = await pos(b);
    const { assets, liabilities, equity, earnings } = p.equation;
    if (assets !== liabilities + equity + earnings) out.push(`المعادلة: ${assets} ≠ ${liabilities} + ${equity} + ${earnings}`);
    const e = p.equity_parts;
    const parts = e.owner_capital - e.drawings + e.retained + e.partners.reduce((a: number, x: { capital: number; current: number }) => a + x.capital + x.current, 0);
    if (assets !== liabilities + parts) out.push(`حقوق الملكية: ${assets} ≠ ${liabilities} + ${parts}`);
    const t: Record<string, number> = {};
    for (const r of (await db.query(`select type, sum(balance) b from trial_balance($1) group by 1`, [b])).rows) t[r.type] = num(r.b);
    // المستحق بين الفروع من دالته هو، مش من ميزان المراجعة: هناك هو الرقم اللي بيقفل الفرق، فعمره ما هيبان غلط
    const dues = b ? num((await db.query(`select sum(amount) a from inter_branch_dues() where branch_id = $1`, [b])).rows[0].a) : 0;
    const left = num(t.asset) + dues;
    const right = -(num(t.liability) + num(t.equity) + num(t.revenue) + num(t.expense));
    if (left !== right) out.push(`دفتر الفرع: ${left} ≠ ${right}`);
    return out;
  }

  /** مجموع الفروع الشغالة = المحل كله */
  async function sumErrors(): Promise<string[]> {
    const branches = (await db.query('select id from branches where deleted_at is null')).rows.map((r) => r.id as string);
    const each: Record<string, number>[] = [];
    for (const b of branches) each.push(await pos(b));
    const all = await pos(null);
    return ['cash', 'inventory', 'net_worth'].filter((k) => each.reduce((a, p) => a + p[k], 0) !== all[k]);
  }

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = id();
    await db.query('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [O, `guard-${O.slice(0, 6)}@g.test`]);
    shop = (await owner(() => db.query(`select (bootstrap_account('صاحب', 'محل الحراسة')).shop_id s`))).rows[0].s;
    main = (await db.query('select id from branches where shop_id = $1 and is_main', [shop])).rows[0].id;
    await run(main, `select save_branch($1, 'فرع المعادي', 'B2', null, null)`, [B2]);
    await run(main, `select save_branch($1, 'فرع جديد', 'B3', null, null)`, [EMPTY]); // من غير ولا حركة
    for (const r of (await db.query('select id, code from accounts where shop_id = $1 and code is not null', [shop])).rows) acc[r.code] = r.id;
    const cashOf = async (b: string) => (await db.query(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b])).rows[0].id;
    cash1 = await cashOf(main);
    const cash2 = await cashOf(B2);
    const [item, sup, cust, sale] = [id(), id(), id(), id()];
    await run(main, `insert into items(id, shop_id, kind, name) values ($1, $2, 'accessory', 'جراب')`, [item, shop]);
    await run(main, `insert into suppliers(id, shop_id, name) values ($1, $2, 'مورد')`, [sup, shop]);
    await run(main, `insert into customers(id, shop_id, name, phone) values ($1, $2, 'عميل آجل', '01055557788')`, [cust, shop]);
    const lines = (qty: number, price: number) => JSON.stringify([{ item, qty, price }]);
    // الرئيسي: رأس مال 10,000، وشرا 10 × 100 على الحساب، وبيع 2 × 150 آجل و1 × 150 كاش واتلغى، ومصروف 200
    await run(main, `select owner_capital($1, $2, 1000000, 'اختبار')`, [id(), cash1]);
    await run(main, `select record_purchase($1, $2, $3::jsonb)`, [id(), sup, JSON.stringify([{ item, qty: 10, unit_cost: 10000 }])]);
    await run(main, `select record_sale($1, $2::jsonb, null, $3)`, [id(), lines(2, 15000), cust]);
    await run(main, `select record_sale($1, $2::jsonb, $3)`, [sale, lines(1, 15000), cash1]);
    await run(main, `select reverse_entry((select id from journal_entries where source_type = 'sale' and source_id = $1), 'اتلغى')`, [sale]);
    await run(main, `select record_expense($1, $2, $3, 20000)`, [id(), acc.exp_rent, cash1]);
    // بين الفرعين: 3 جرابات و1,000 كاش للمعادي، والمعادي باع 1 بـ 180 وصرف 50 وصاحب المحل سحب 100
    await run(main, `select transfer_stock($1, $2, 3, $3, $4)`, [id(), item, main, B2]);
    await run(main, `select transfer_cash($1, $2, $3, 100000)`, [id(), cash1, cash2]);
    await run(B2, `select record_sale($1, $2::jsonb, $3)`, [id(), lines(1, 18000), cash2]);
    await run(B2, `select record_expense($1, $2, $3, 5000)`, [id(), acc.exp_rent, cash2]);
    await run(B2, `select owner_drawing($1, $2, 10000, 'اختبار')`, [id(), cash2]);
  }, 60_000);
  afterAll(async () => db?.end());

  it('الأصول = الالتزامات + حقوق الملكية: كل الفروع، وفرع واحد، وفرع من غير حركة', async () => {
    await owner(async () => {
      for (const [name, b] of [['كل الفروع', null], ['الرئيسي', main], ['المعادي', B2], ['من غير حركة', EMPTY]] as const) expect(await equationErrors(b), name).toEqual([]);
      // الحارس شايف أرقام فعلًا، مش أصفار: خزن 10,000 − 200 + 180 − 50 − 100، ومخزون (10 − 2 − 1) × 100، وليّا 300، وعليّا 1,000
      const p = await pos(null);
      expect([p.cash, p.inventory, p.receivables, p.payables]).toEqual([1000000 - 20000 + 18000 - 5000 - 10000, 70000, 30000, 100000]);
      const empty = await pos(EMPTY);
      expect([empty.cash, empty.inventory, empty.net_worth, empty.revenue]).toEqual([0, 0, 0, 0]);
    });
  });

  it('مجموع الفروع = المحل كله: الكاش والمخزون وقيمة المحل', async () => {
    await owner(async () => {
      expect(await sumErrors()).toEqual([]);
      const [m, b2, all] = [await pos(main), await pos(B2), await pos(null)];
      expect([m.cash, b2.cash, all.cash]).toEqual([880000, 103000, 983000]); // 8,800 + 1,030 = 9,830
      expect([m.inventory, b2.inventory, all.inventory]).toEqual([50000, 20000, 70000]); // 500 + 200 = 700
      expect(all.net_worth).toBe(983000 + 70000 + 30000 - 100000); // 9,830 + 700 + 300 − 1,000 = 9,830
    });
  });

  it('حارس المعادلة بيمسك دفتر مكسور: قيد من سطر واحد من غير مقابل، في أي فرع', async () => {
    for (const [name, b] of [['الرئيسي', main], ['من غير حركة', EMPTY]] as const) {
      const breakIt = async () => {
        const e = id();
        await db.query(`insert into journal_entries(id, shop_id, branch_id, source_type) values ($1, $2, $3, 'expense')`, [e, shop, b]);
        await db.query('insert into journal_lines(shop_id, entry_id, account_id, debit) values ($1, $2, $3, 1)', [shop, e, acc.exp_rent]);
      };
      const got = await owner(async () => ({ all: await equationErrors(null), own: await equationErrors(b) }), { breakIt });
      expect(got.all.length, name).toBeGreaterThan(0);
      expect(got.own.some((x) => x.startsWith('دفتر الفرع')), `${name}: ${got.own.join(' | ')}`).toBe(true);
    }
    expect(await owner(() => equationErrors(null))).toEqual([]); // رجع زي ما كان
  });

  it('حارس مجموع الفروع بيمسك دفتر مكسور: خزنة على فرع ممسوح، وحركة مخزون من غير قيد', async () => {
    const closed = id();
    const cash = await owner(sumErrors, {
      breakIt: async () => {
        await db.query(`insert into branches(id, shop_id, name, prefix, deleted_at) values ($1, $2, 'اتقفل', 'B9', now())`, [closed, shop]);
        await db.query('update accounts set branch_id = $1 where id = $2', [closed, cash1]);
      },
    });
    expect(cash).toEqual(['cash', 'net_worth']);
    const stock = await owner(sumErrors, {
      breakIt: () => db.query(`insert into stock_moves(shop_id, item_id, entry_id, branch_id, qty, value) select shop_id, item_id, entry_id, branch_id, 1, 10000 from stock_moves where shop_id = $1 limit 1`, [shop]),
    });
    expect(stock).toEqual(['inventory', 'net_worth']);
    expect(await owner(sumErrors)).toEqual([]);
  });
});
