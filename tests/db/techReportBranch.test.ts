// 0100: تقرير الفنيين بالفرع زي باقي تقارير الشاشة. نفس الفني شغال في الفرعين، وكل رقم متحسب باليد (بالقروش)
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
const FROM = new Date(Date.now() - 86400_000).toISOString();
const TO = new Date(Date.now() + 86400_000).toISOString();
const CHECK = JSON.stringify({ wifi: 'ok', charging: 'ok', screen_touch: 'ok' });

d('تقرير الفنيين بالفرع (0100)', () => {
  let O: string, M: string, R: string, tech: string, main: string, shop: string;
  const B2 = id();
  const cust = id();
  const devs: string[] = [];
  const cash: Record<string, string> = {};
  /** [أجهزة، خطوات، مرتجع، نسبة المرتجع، إيراد] الفني */
  const row = async (u: string, branch: string | null, header: string) => {
    const r = (await as(u, `select * from tech_report($1, $2, $3) where tech_id = $4`, [FROM, TO, branch, tech], header)).rows[0];
    return [r.devices, r.steps, r.returns, r.return_rate, Number(r.revenue)];
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`tr-o-${tag}@t.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الفروع')).shop_id s`)).rows[0].s;
    main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    await as(O, `select save_branch($1, 'فرع المعادي', 'B2', null, null)`, [B2]);
    for (const b of [main, B2]) cash[b] = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'cash' and branch_id = $2`, [shop, b])).rows[0].id;
    const staff = async (name: string, role: string, branches: string[], preset?: string) => {
      const em = `tr-${name}-${tag}@t.test`;
      const roles = preset ? [(await admin(`select id from roles where shop_id = $1 and preset = $2`, [shop, preset])).rows[0].id] : [];
      await as(O, `insert into staff_invites(shop_id, email, full_name, role, role_ids, branch_ids) values (gen_random_uuid(), $1, $2, $3, $4, $5)`, [em, name, role, roles, branches]);
      const u = await user(em);
      await as(u, `select bootstrap_account($1)`, [name]);
      return u;
    };
    // مدير فرع المعادي بس، واستقبال من غير صلاحية التقارير، وفني في الفرعين
    M = await staff('mgr', 'reception', [B2], 'branch_manager');
    R = await staff('rec', 'reception', [B2], 'reception');
    tech = await staff('tech', 'technician', [main, B2], 'technician');
    const spec = (await as(O, `select id from specialties where code = 'assembly'`)).rows[0].id;
    await as(O, `insert into staff_specialties(id, shop_id, profile_id, specialty_id) values ($1, gen_random_uuid(), $2, $3)`, [id(), tech, spec]);
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل', '01012340000')`, [cust]);
    const route = (await as(O, `select id from routes where code = 'screen_battery'`)).rows[0].id;
    // الرئيسي: 300 + 200 = 500، والمعادي: 300
    for (const [b, cost] of [[main, 30000], [main, 20000], [B2, 30000]] as [string, number][]) {
      const dev = id();
      devs.push(dev);
      await as(O, `insert into devices(id, customer_id, brand, model, issue, branch_id) values ($1, $2, 'Samsung', 'A54', 'شاشة', $3)`, [dev, cust, b], b);
      await as(O, `select set_route($1, $2)`, [dev, route], b);
      await admin(`update repair_steps set technician_id = $2 where device_id = $1`, [dev, tech]);
      const step = (await admin(`select id from repair_steps where device_id = $1 and status = 'pending' order by step_no limit 1`, [dev])).rows[0].id;
      await as(tech, `select start_step($1)`, [step], b);
      await as(tech, `select finish_step($1, $2::jsonb)`, [step, CHECK], b);
      await as(O, `insert into device_costs(id, shop_id, device_id, final_cost) values ($1, gen_random_uuid(), $2, $3)`, [id(), dev, cost], b);
      await as(O, `select record_payment($1, $2, $3, $4, $5)`, [id(), cust, cash[b], cost, dev], b);
      await as(O, `update devices set status = 'delivered' where id = $1`, [dev], b);
    }
    // جهاز المعادي رجع ضمان
    await as(O, `update devices set status = 'warranty_return' where id = $1`, [devs[2]], B2);
  }, 120_000);
  afterAll(async () => db?.end());

  it('صاحب المحل من غير فرع: المحل كله زي الأول (الواجهة القديمة بتنادي بمدخلين بس)', async () => {
    const r = (await as(O, `select revenue, devices from tech_report($1, $2) where tech_id = $3`, [FROM, TO, tech], main)).rows[0];
    expect([r.devices, Number(r.revenue)]).toEqual([3, 80000]);
  });

  it('صاحب المحل: كل فرع بأرقامه، ومجموع الفرعين = كل الفروع', async () => {
    expect.soft(await row(O, null, main)).toEqual([3, 3, 1, 33, 80000]);
    expect.soft(await row(O, main, B2)).toEqual([2, 2, 0, 0, 50000]);
    expect.soft(await row(O, B2, main)).toEqual([1, 1, 1, 100, 30000]);
  });

  it('مدير الفرع: أرقام فرعه بس، حتى لو طلب المحل كله أو الفرع التاني. ومن غير صلاحية التقارير: ممنوع', async () => {
    for (const b of [B2, null, main]) expect.soft(await row(M, b, B2)).toEqual([1, 1, 1, 100, 30000]);
    await expect(row(R, B2, B2)).rejects.toThrow(/E_FORBIDDEN/);
    await expect(row(tech, B2, B2)).rejects.toThrow(/E_FORBIDDEN/);
  });

  it('جهاز اتسلّم واتنقل بعدها لفرع تاني: الإيراد فاضل في الفرع اللي اتسجل فيه، زي الأرباح والخسائر', async () => {
    await as(O, `select send_device($1, $2)`, [devs[2], main], B2);
    await as(O, `select receive_device($1)`, [devs[2]], main);
    const got = [];
    for (const b of [main, B2, null]) got.push((await row(O, b, main))[4]);
    expect(got).toEqual([50000, 30000, 80000]);
    const pl = async (x: string) => (await as(O, `select amount from pl_breakdown($1, $2, $3) where type = 'revenue'`, [FROM, TO, x])).rows.reduce((a, r) => a + Number(r.amount), 0);
    expect([await pl(main), await pl(B2)]).toEqual([50000, 30000]);
  });
});
