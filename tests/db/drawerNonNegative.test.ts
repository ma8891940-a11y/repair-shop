// الخطوة 4: الخزنة عمرها ما تبقى بالسالب. أي صرف أو تحويل أو سحب يخليها بالسالب بيترفض من قاعدة البيانات نفسها
// (رسالة فيها اسم الخزنة والمتاح)، وتقفيل خزنة رصيدها المحسوب بالسالب ممنوع لحد ما القيود تتصلح.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { cleanupAfterFile } from './purge';

cleanupAfterFile();
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: pg.Client;
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);
async function on(c: pg.Client, uid: string | null, sql: string, params: unknown[] = [], extra?: () => Promise<unknown>) {
  await c.query('begin');
  try {
    await c.query(`select set_config('request.headers', '{}', true)`);
    if (uid) {
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      await c.query('set local role authenticated');
    } else await c.query('set local role anon');
    const r = await c.query(sql, params);
    await extra?.();
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  }
}
const as = (uid: string | null, sql: string, params: unknown[] = []) => on(db, uid, sql, params);
async function user(email: string) {
  const u = randomUUID();
  await admin('insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())', [u, email]);
  return u;
}
const id = () => randomUUID();
const tag = randomUUID().slice(0, 6);

d('الخزنة عمرها ما تبقى بالسالب (الخطوة 4)', () => {
  let O = '';
  let shop = '';
  let cash = '';
  let exp = '';
  const bal = async (acc: string) => Number((await admin(`select coalesce(sum(debit - credit), 0) b from journal_lines where account_id = $1`, [acc])).rows[0].b);
  const capital = (acc: string, amount: number) => as(O, `select owner_capital($1, $2, $3, 'سبب اختبار')`, [id(), acc, amount]);
  const expense = (u: string, acc: string, amount: number) => as(u, `select record_expense($1, $2, $3, $4)`, [id(), exp, acc, amount]);
  // خزنة فاضية جديدة (عشان كل اختبار يبدأ من صفر)
  let nb = 0;
  const freshCash = async () => {
    const b = id();
    await as(O, `select save_branch($1, $2, $3, null, null)`, [b, `فرع ${++nb}`, `D${nb}`]);
    return (await admin(`select id from accounts where branch_id = $1 and method = 'cash'`, [b])).rows[0].id as string;
  };

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    O = await user(`dn-o-${tag}@a.test`);
    shop = (await as(O, `select (bootstrap_account('صاحب', 'محل الخزنة')).shop_id s`)).rows[0].s;
    const main = (await admin(`select id from branches where shop_id = $1 and is_main`, [shop])).rows[0].id;
    cash = (await admin(`select id from accounts where shop_id = $1 and branch_id = $2 and method = 'cash'`, [shop, main])).rows[0].id;
    exp = (await admin(`select id from accounts where shop_id = $1 and code = 'exp_rent'`, [shop])).rows[0].id;
  }, 60_000);
  afterAll(async () => db?.end());

  it('مصروف أكبر من اللي في الخزنة مرفوض (والرسالة فيها المتاح)، والرصيد ما اتغيّرش؛ ومصروف بنفس الرصيد بالظبط بيعدّي لحد صفر', async () => {
    await capital(cash, 100000);
    await expect(expense(O, cash, 150000)).rejects.toThrow(/E_DRAWER_NEGATIVE:100000:/);
    expect(await bal(cash)).toBe(100000);
    await expense(O, cash, 100000);
    expect(await bal(cash)).toBe(0);
    // صفر وبعده ولا قرش
    await expect(expense(O, cash, 1)).rejects.toThrow(/E_DRAWER_NEGATIVE:0:/);
  });

  it('تحويل من خزنة فاضية مرفوض، والتحويل ليها عادي؛ وسحب صاحب المحل فوق الرصيد مرفوض', async () => {
    const a = await freshCash();
    const b = await freshCash();
    await expect(as(O, `select transfer_cash($1, $2, $3, $4)`, [id(), a, b, 100])).rejects.toThrow(/E_DRAWER_NEGATIVE:0:/);
    await capital(b, 30000);
    await as(O, `select transfer_cash($1, $2, $3, $4)`, [id(), b, a, 10000]);
    expect([await bal(a), await bal(b)]).toEqual([10000, 20000]);
    await expect(as(O, `select owner_drawing($1, $2, $3, 'سبب اختبار')`, [id(), a, 10001])).rejects.toThrow(/E_DRAWER_NEGATIVE:10000:/);
    await as(O, `select owner_drawing($1, $2, $3, 'سبب اختبار')`, [id(), a, 10000]);
    expect(await bal(a)).toBe(0);
  });

  it('إلغاء دفعة دخلت الخزنة بعد ما الفلوس اتصرفت مرفوض (القيد العكسي كمان بيطلّع فلوس)', async () => {
    const a = await freshCash();
    const e = (await as(O, `select owner_capital($1, $2, $3, 'سبب اختبار') e`, [id(), a, 20000])).rows[0].e as string;
    await expense(O, a, 15000);
    await expect(as(O, `select reverse_entry($1, 'غلط')`, [e])).rejects.toThrow(/E_DRAWER_NEGATIVE:5000:/);
    expect(await bal(a)).toBe(5000);
  });

  it('المحافظ والكارت ليهم نفس القاعدة (من غير البنك)', async () => {
    for (const m of ['wallet', 'instapay', 'card']) {
      const acc = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = $2 limit 1`, [shop, m])).rows[0]?.id;
      if (acc) await expect(expense(O, acc, 1), m).rejects.toThrow(/E_DRAWER_NEGATIVE:0:/);
    }
  });

  it('0096: حساب البنك يقدر يبقى بالسالب (مصروف وتحويل منه)، والدرج لسه لأ، وتقفيل البنك بالسالب مسموح', async () => {
    const bank = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'bank_transfer' limit 1`, [shop])).rows[0].id as string;
    const b0 = await bal(bank);
    await expense(O, bank, 50000);
    expect(await bal(bank)).toBe(b0 - 50000);
    const a = await freshCash();
    await as(O, `select transfer_cash($1, $2, $3, 20000)`, [id(), bank, a]);
    expect(await bal(bank)).toBe(b0 - 70000);
    expect(await bal(a)).toBe(20000);
    // الدرج: لسه ما يبقاش بالسالب
    await expect(expense(O, a, 20001)).rejects.toThrow(/E_DRAWER_NEGATIVE:20000:/);
    await expect(as(O, `select transfer_cash($1, $2, $3, 20001)`, [id(), a, bank])).rejects.toThrow(/E_DRAWER_NEGATIVE:20000:/);
    expect(await bal(a)).toBe(20000);
    // تقفيل البنك وهو بالسالب: عادي
    const exp = b0 - 70000;
    const r = (await as(O, `select close_drawer($1, $2, 0) r`, [id(), bank])).rows[0].r;
    expect(r).toEqual({ expected: exp, counted: 0, diff: -exp });
  });

  it('0097: السماح بالسالب علامة على الخزنة (allow_negative) مش اسم طريقة الدفع', async () => {
    const flag = async (acc: string) => (await admin(`select allow_negative f from accounts where id = $1`, [acc])).rows[0].f as boolean;
    const bank = (await admin(`select id from accounts where shop_id = $1 and kind = 'cash' and method = 'bank_transfer' limit 1`, [shop])).rows[0].id as string;
    expect([await flag(bank), await flag(cash)]).toEqual([true, false]);
    const add = async (name: string, method: string) => (await as(O, `select add_account($1, 'cash', $2, $3) a`, [id(), name, method])).rows[0].a as string;

    // خزنة بنك تانية بطريقة دفع مختلفة (كارت): بتبدأ false (مرفوضة)، وصاحب المحل يعلّمها فتعدّي بالسالب وتتقفل بالسالب
    const bank2 = await add(`بنك تاني ${tag}`, 'card');
    expect(await flag(bank2)).toBe(false);
    await expect(expense(O, bank2, 1)).rejects.toThrow(/E_DRAWER_NEGATIVE:0:/);
    await as(O, `select update_account($1, p_allow_negative => true)`, [bank2]);
    expect(await flag(bank2)).toBe(true);
    await expense(O, bank2, 30000);
    expect(await bal(bank2)).toBe(-30000);
    const r = (await as(O, `select close_drawer($1, $2, 0) r`, [id(), bank2])).rows[0].r;
    expect(r).toEqual({ expected: -30000, counted: 0, diff: 30000 });

    // خزنة كاش جديدة false: ما تبقاش بالسالب
    const box = await add(`درج جديد ${tag}`, 'cash');
    expect(await flag(box)).toBe(false);
    await expect(expense(O, box, 1)).rejects.toThrow(/E_DRAWER_NEGATIVE:0:/);
    expect(await bal(box)).toBe(0);

    // خزنة bank_transfer جديدة بتبدأ true لوحدها (زي 0096)
    expect(await flag(await add(`بنك جديد ${tag}`, 'bank_transfer'))).toBe(true);
    // نسخة احتياطية من قبل 0097 (مفيهاش العمود): الاسترجاع بيكتب null فوق الصف الموجود، والقيمة القديمة بتفضل
    await admin(`update accounts set allow_negative = null where id = any($1)`, [[bank, cash]]);
    expect([await flag(bank), await flag(cash)]).toEqual([true, false]);

    // شيل العلامة من خزنة بالسالب: أي صرف تاني منها مرفوض، والتقفيل كمان (التقفيل اللي فات رجّعها صفر)
    await expense(O, bank2, 10000);
    await as(O, `select update_account($1, p_allow_negative => false)`, [bank2]);
    await expect(expense(O, bank2, 1)).rejects.toThrow(/E_DRAWER_NEGATIVE:-10000:/);
    await expect(as(O, `select close_drawer($1, $2, 0)`, [id(), bank2])).rejects.toThrow(/E_DRAWER_CLOSE_NEGATIVE/);

    // بند مصروف: العلامة ما بتتغيّرش عليه (للخزن بس)
    await as(O, `select update_account($1, p_allow_negative => true)`, [exp]);
    expect(await flag(exp)).toBe(false);
  });

  it('صرفين في نفس اللحظة على 1000: واحد بس بيعدّي، والتاني بيترفض (مفيش سباق)', async () => {
    const a = await freshCash();
    await capital(a, 100000);
    const c2 = new pg.Client({ connectionString: url });
    await c2.connect();
    try {
      let releaseA!: () => void;
      const holdA = new Promise<void>((r) => (releaseA = r));
      // الأول بيصرف 600 وبيستنى قبل ما يقفل الـ transaction
      const first = on(db, O, `select record_expense($1, $2, $3, 60000)`, [id(), exp, a], () => holdA);
      await new Promise((r) => setTimeout(r, 300));
      // التاني بيصرف 600 كمان: لازم يستنى الأول، وبعدها يترفض
      const second = on(c2, O, `select record_expense($1, $2, $3, 60000)`, [id(), exp, a]);
      await new Promise((r) => setTimeout(r, 300));
      releaseA();
      await first;
      await expect(second).rejects.toThrow(/E_DRAWER_NEGATIVE:40000:/);
      expect(await bal(a)).toBe(40000);
    } finally {
      await c2.end();
    }
  });

  it('تقفيل خزنة رصيدها المحسوب بالسالب (بيانات قديمة) ممنوع لحد ما تتصلح، وبعد التصليح بيتقفل عادي', async () => {
    const a = await freshCash();
    // بيانات قديمة من قبل القاعدة دي: رصيد -300 (زي الاسترجاع اللي بيدخّل القيود زي ما هي)
    await db.query('begin');
    await db.query(`select set_config('warsha.restore', 'on', true)`);
    const e = id();
    await db.query(`insert into journal_entries(id, shop_id, occurred_at, source_type, memo) values ($1, $2, now(), 'expense', 'قديم')`, [e, shop]);
    await db.query(`insert into journal_lines(shop_id, entry_id, account_id, debit, credit) values ($1, $2, $3, 30000, 0), ($1, $2, $4, 0, 30000)`, [shop, e, exp, a]);
    await db.query('commit');
    expect(await bal(a)).toBe(-30000);
    await expect(as(O, `select close_drawer($1, $2, 0)`, [id(), a])).rejects.toThrow(/E_DRAWER_CLOSE_NEGATIVE:-30000:/);
    expect(Number((await admin(`select count(*) n from drawer_closings where cashbox_id = $1`, [a])).rows[0].n)).toBe(0);
    // التصليح: فلوس داخلة (رأس مال) ← الرصيد موجب، والتقفيل بعجز عادي
    await capital(a, 50000);
    const r = (await as(O, `select close_drawer($1, $2, 15000) r`, [id(), a])).rows[0].r;
    expect(r).toEqual({ expected: 20000, counted: 15000, diff: -5000 });
    expect(await bal(a)).toBe(15000);
  });

  it('اليوم العادي ما اتغيّرش: دفعة ومصروف أقل منها والتقفيل بالظبط', async () => {
    const a = await freshCash();
    await capital(a, 40000);
    await expense(O, a, 15000);
    const r = (await as(O, `select close_drawer($1, $2, 25000) r`, [id(), a])).rows[0].r;
    expect(r).toEqual({ expected: 25000, counted: 25000, diff: 0 });
  });

  it('رأس المال والسحب من غير سبب مرفوضين (E_REASON_REQUIRED) ومفيش قيد اتسجل؛ وبالسبب بيتسجلوا', async () => {
    const a = await freshCash();
    const count = async () => Number((await admin(`select count(*) n from journal_lines where account_id = $1`, [a])).rows[0].n);
    for (const fn of ['owner_capital', 'owner_drawing']) {
      for (const note of [null, '', '   ']) {
        await expect(as(O, `select ${fn}($1, $2, 1000, $3)`, [id(), a, note])).rejects.toThrow(/E_REASON_REQUIRED/);
      }
      // من غير البارامتر خالص
      await expect(as(O, `select ${fn}($1, $2, 1000)`, [id(), a])).rejects.toThrow(/E_REASON_REQUIRED/);
    }
    expect(await count()).toBe(0);
    await as(O, `select owner_capital($1, $2, 1000, 'رصيد الافتتاح')`, [id(), a]);
    await as(O, `select owner_drawing($1, $2, 400, 'مصاريف البيت')`, [id(), a]);
    expect(await bal(a)).toBe(600);
  });
});
