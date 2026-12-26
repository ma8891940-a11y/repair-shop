// 0105: صفحة التتبع بالرمز العشوائي بس، وبتعرض فلوس الجهاز ده بس. رقم الطلب وآخر 4 أرقام ما بيفتحوش أي حاجة
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
const id = () => randomUUID();
const tag = randomUUID().slice(0, 6);
// عنوان جديد لكل طلب من الزائر، عشان حد المحاولات ما يتداخلش بين الاختبارات
const NET = `10.${Math.floor(Math.random() * 250) + 1}`;
let ips = 0;
const freshIp = () => `${NET}.${Math.floor(++ips / 250)}.${ips % 250}`;

async function as(uid: string | null, sql: string, params: unknown[] = [], ip = freshIp()) {
  await db.query('begin');
  try {
    await db.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-forwarded-for': ip })]);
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
  const u = id();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}

const PHONE = `0114${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const L4 = PHONE.slice(-4);
const NAME = 'هالة عبد السلام';
const IMEI = '356938035643809';
const ISSUE = 'عطل سري جدا';

d('التتبع بالرمز بس (0105)', () => {
  let O = '';
  let X = '';
  let cust = '';
  let cash = '';
  type Dev = { id: string; order: string; token: string };
  const device = async (model: string, uid = O, c = cust): Promise<Dev> => {
    const v = id();
    const r = await as(uid, `insert into devices(id, customer_id, brand, model, issue, imei) values ($1, $2, 'Samsung', $3, $4, $5) returning order_no, tracking_token`, [v, c, model, ISSUE, IMEI]);
    return { id: v, order: r.rows[0].order_no, token: r.rows[0].tracking_token };
  };
  const track = async (token: string) => (await as(null, `select * from get_tracking(p_token => $1)`, [token])).rows;
  const status = (v: Dev, s: string) => as(O, `update devices set status = $2 where id = $1`, [v.id, s]);
  const pay = (v: Dev, amount: number) => as(O, `select record_payment($1, $2, $3, $4, $5)`, [id(), cust, cash, amount, v.id]);

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`tt-o-${tag}@a.test`);
    const shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الرمز')).shop_id s`)).rows[0].s;
    cash = (await admin(`select id from accounts where shop_id = $1 and code = 'cash_cash'`, [shop])).rows[0].id;
    cust = id();
    await as(O, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), $2, $3)`, [cust, NAME, PHONE]);
    X = await user(`tt-x-${tag}@a.test`);
    await as(X, `select bootstrap_account('تاني', 'محل تاني')`);
  }, 60_000);
  afterAll(async () => db?.end());

  it('كل جهاز رمزه 24 حرف hex من القاعدة نفسها، ومختلف في 200 جهاز، ومش طالع من رقم الطلب ولا الموبايل', async () => {
    const r = await as(O, `insert into devices(id, customer_id, brand, model, issue) select gen_random_uuid(), $1, 'Samsung', 'A' || n, 'x' from generate_series(1, 200) n returning order_no, tracking_token`, [cust]);
    expect(r.rowCount).toBe(200);
    for (const v of r.rows) {
      expect(v.tracking_token).toMatch(/^[0-9a-f]{24}$/);
      expect(v.tracking_token).not.toContain(v.order_no.replace(/\D/g, ''));
      expect(v.tracking_token).not.toContain(PHONE.slice(1));
    }
    expect(new Set(r.rows.map((v) => v.tracking_token)).size).toBe(200);
    // المصدر: 12 بايت عشوائي (96 bit)، من غير أي حاجة من بيانات الجهاز
    const def = (await admin(`select column_default c, is_nullable n from information_schema.columns where table_schema = 'public' and table_name = 'devices' and column_name = 'tracking_token'`)).rows[0];
    expect(def.c).toMatch(/^encode\((extensions\.)?gen_random_bytes\(12\), 'hex'::text\)$/);
    expect(def.n).toBe('NO');
  });

  it('رمز مختلف في حرف واحد، أو رمز عشوائي طويل، أو قصير، أو فاضي: مفيش أي نتيجة، والمحاولة بتتسجل', async () => {
    const v = await device('A10');
    const last = v.token.at(-1) === '0' ? '1' : '0';
    for (const bad of [v.token.slice(0, -1) + last, randomBytes(16).toString('hex'), v.token.slice(0, 15), v.token.toUpperCase() + 'x', '']) {
      const ip = freshIp();
      expect((await as(null, `select * from get_tracking(p_token => $1)`, [bad], ip)).rowCount, bad).toBe(0);
      expect((await admin(`select success from tracking_attempts where client_key = $1`, [ip])).rows).toEqual([{ success: false }]);
    }
    expect(await track(v.token)).toHaveLength(1);
  });

  it('رقم الطلب وآخر 4 أرقام (الصح) ما بيفتحوش حاجة: لا التتبع ولا الموافقة، حتى لو مطابقين في محلين', async () => {
    const v = await device('A11');
    await status(v, 'inspecting');
    await status(v, 'awaiting_approval');
    const old = () => as(null, `select * from get_tracking($1, $2, null)`, [v.order, L4]);
    expect((await old()).rowCount).toBe(0);

    const snap = async () =>
      (await admin(`select d.status::text, (select count(*)::int from quote_decisions q where q.device_id = d.id) q, (select count(*)::int from audit_log a where a.entity_id = d.id) a from devices d where d.id = $1`, [v.id])).rows[0];
    const before = await snap();
    expect(before).toMatchObject({ status: 'awaiting_approval', q: 0 });
    for (const dec of ['approved', 'rejected']) expect((await as(null, `select decide_quote($3, $1, $2) s`, [v.order, L4, dec])).rows[0].s).toBeNull();
    expect(await snap()).toEqual(before);

    // محل تاني بنفس رقم الطلب ونفس آخر 4 أرقام: برضه فاضي ومن غير خطأ
    const c2 = id();
    await as(X, `insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل تاني', $2)`, [c2, `0100000${L4}`]);
    const twin = await device('A11', X, c2);
    await admin(`alter table devices disable trigger device_guard`);
    try {
      await admin(`update devices set order_no = $2 where id = $1`, [twin.id, v.order]);
    } finally {
      await admin(`alter table devices enable trigger device_guard`);
    }
    expect((await admin(`select count(*)::int n from devices d join customers c on c.id = d.customer_id where d.order_no = $1 and right(c.phone, 4) = $2`, [v.order, L4])).rows[0].n).toBe(2);
    expect((await old()).rowCount).toBe(0);
    // والرمز بيفتح الجهاز الصح
    expect((await track(v.token))[0]).toMatchObject({ order_no: v.order, shop_name: 'محل الرمز', can_decide: true });
  });

  it('الفلوس: تقدير بس ← من غير متبقي، ونهائي 850 ومدفوع 300 ← باقي 550، ومدفوع كله ← صفر، والدفعة الملغية ما بتتحسبش', async () => {
    const v = await device('A12');
    await as(O, `insert into device_costs(shop_id, device_id, estimated_cost) values (gen_random_uuid(), $1, 80000)`, [v.id]);
    expect((await track(v.token))[0]).toMatchObject({ estimated_cost: 80000, final_cost: null, paid: '0', due: null });
    await pay(v, 30000);
    expect((await track(v.token))[0]).toMatchObject({ paid: '30000', due: null });
    await as(O, `update device_costs set final_cost = 85000 where device_id = $1`, [v.id]);
    expect((await track(v.token))[0]).toMatchObject({ final_cost: 85000, paid: '30000', due: '55000' });
    await pay(v, 55000);
    expect((await track(v.token))[0]).toMatchObject({ paid: '85000', due: '0' });
    const e = (await admin(`select entry_id from payments where device_id = $1 and amount = 55000`, [v.id])).rows[0].entry_id;
    await as(O, `select reverse_entry($1, 'غلط')`, [e]);
    expect((await track(v.token))[0]).toMatchObject({ paid: '30000', due: '55000' });
  });

  it('تواريخ الحالات: بالترتيب من الأقدم للأحدث، الحالة والتاريخ بس، وآخر 30 بس', async () => {
    const v = await device('A13');
    const names = async () => ((await track(v.token))[0].history as { status: string }[]).map((h) => h.status);
    // الاستلام نفسه بيتسجل أول حالة
    expect(await names()).toEqual(['received']);
    for (const s of ['inspecting', 'awaiting_approval', 'in_repair']) await status(v, s);
    const h = (await track(v.token))[0].history as { status: string; at: string }[];
    expect(h.map((x) => x.status)).toEqual(['received', 'inspecting', 'awaiting_approval', 'in_repair']);
    for (const x of h) expect(Object.keys(x).sort()).toEqual(['at', 'status']);
    const at = h.map((x) => Date.parse(x.at));
    expect(at.every((t, i) => !Number.isNaN(t) && (i === 0 || t >= at[i - 1]))).toBe(true);

    await admin(`insert into status_log(shop_id, device_id, new_status, created_at) select shop_id, id, 'inspecting', now() - make_interval(days => n) from devices, generate_series(1, 40) n where id = $1`, [v.id]);
    const many = await names();
    expect(many).toHaveLength(30);
    expect(many.slice(-4)).toEqual(['received', 'inspecting', 'awaiting_approval', 'in_repair']);

    // جهاز من غير أي حالة متسجلة: قايمة فاضية مش null
    const w = await device('A14');
    await admin(`set session_replication_role = replica`); // السجل ممنوع يتمسح (E_HARD_DELETE)
    try {
      await admin(`delete from status_log where device_id = $1`, [w.id]);
    } finally {
      await admin(`set session_replication_role = origin`);
    }
    expect((await track(w.token))[0].history).toEqual([]);
  });

  it('مفيش اسم العميل ولا رقمه ولا IMEI ولا العطل، ورمز جهاز ما بيوصّلش لجهاز تاني لنفس العميل ولا لدينه', async () => {
    const a = await device('A15');
    const b = await device('B99');
    await as(O, `insert into device_costs(shop_id, device_id, final_cost) values (gen_random_uuid(), $1, 77700)`, [b.id]);
    const rows = await track(a.token);
    expect(rows).toHaveLength(1);
    const text = JSON.stringify(rows);
    for (const s of [NAME, 'هالة', PHONE, IMEI, ISSUE, b.order, b.token, 'B99', '77700', a.id, cust]) expect(text, s).not.toContain(s);
    // حتى مع رقم الجهاز التاني: الرمز بس هو اللي بيحدد
    expect((await as(null, `select order_no from get_tracking($1, $2, $3)`, [b.order, L4, a.token])).rows).toEqual([{ order_no: a.order }]);
  });

  it('الزائر لسه ما يقدرش يقرا الجداول مباشرة، ولا ينده الدوال الداخلية', async () => {
    for (const t of ['devices', 'customers', 'device_costs', 'tracking_attempts', 'quote_decisions', 'status_log', 'payments']) {
      await expect(as(null, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
    }
    await expect(as(null, `select tracking_find(null, null, 'x')`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `select device_paid(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
  });

  it('حد المحاولات: 10 رموز غلط من نفس الجهاز بيقفل، والرمز الصح من جهاز تاني شغال', async () => {
    const v = await device('A16');
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await as(null, `select * from get_tracking(p_token => $1)`, [randomBytes(12).toString('hex')], ip);
    await expect(as(null, `select * from get_tracking(p_token => $1)`, [v.token], ip)).rejects.toThrow(/E_RATE_LIMIT/);
    expect(await track(v.token)).toHaveLength(1);
  });

  it('الملف بيتشغّل تاني من غير ما يغيّر رمز سليم، والرمز القصير بس هو اللي بيتجدد، والحماية بترجع', async () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0105_tracking_token_only.sql'), 'utf8');
    const good = await device('A17');
    const short = await device('A18');
    await db.query('begin');
    try {
      await db.query(sql);
      expect((await db.query(`select tracking_token t from devices where id = $1`, [short.id])).rows[0].t).toBe(short.token);
      await db.query(`alter table devices disable trigger device_warranty`);
      await db.query(`update devices set tracking_token = 'short' where id = $1`, [short.id]);
      await db.query(`alter table devices enable trigger device_warranty`);
      // رمز أقصر من 16 ما بيفتحش حاجة حتى لو متسجل فعلًا على جهاز
      // (headers زي PostgREST: بعد أي transaction الإعداد بيرجع نص فاضي مش null، وده مش JSON)
      await db.query(`select set_config('request.headers', '{}', true)`);
      expect((await db.query(`select * from get_tracking(p_token => 'short')`)).rowCount).toBe(0);
      await db.query(sql);
      const t = async (v: Dev) => (await db.query(`select tracking_token t from devices where id = $1`, [v.id])).rows[0].t;
      expect(await t(good)).toBe(good.token);
      expect(await t(short)).toMatch(/^[0-9a-f]{24}$/);
      await expect(db.query(`update devices set tracking_token = 'x' where id = $1`, [good.id])).rejects.toThrow(/E_RECEIPT_IMMUTABLE/);
    } finally {
      await db.query('rollback');
    }
  });
});
