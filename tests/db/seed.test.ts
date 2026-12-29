// البيانات التجريبية (supabase/seed_demo.sql): ما بتشتغلش من غير كلمة سر يكتبها صاحب المشروع، والقيود متوازنة، وتكرارها ما بيكررش حاجة.
// كل حاجة جوه transaction وبترجع زي ما كانت. جداول Supabase Auth الناقصة في القاعدة المؤقتة بتتعمل جواه بس.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const url = process.env.TEST_DATABASE_URL;
const root = join(__dirname, '..', '..');
const seed = readFileSync(join(root, 'supabase', 'seed_demo.sql'), 'utf8');
/** الملف بعد ما صاحب المشروع يكتب كلمة السر في سطرها */
const withPassword = (pw: string) => {
  const line = `pw text := '';`;
  expect(seed.split(line)).toHaveLength(2);
  return seed.replace(line, `pw text := '${pw}';`);
};
const PW = `demo-${Math.random().toString(36).slice(2)}-${Date.now()}`;
let db: pg.Client;

describe('كلمة سر التجربة مش مكتوبة في الريبو', () => {
  it('الملف نفسه من غير كلمة سر، وREADME وFINAL_REPORT مفيهمش كلمة سر الحسابات', () => {
    withPassword(PW);
    for (const f of ['supabase/seed_demo.sql', 'README.md', 'FINAL_REPORT.md']) expect(readFileSync(join(root, f), 'utf8'), f).not.toMatch(/(Gawalak|Warsha)#\d+/i);
  });
});

describe.skipIf(!url)('البيانات التجريبية', () => {
  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());
  beforeEach(async () => {
    await db.query('begin');
    await db.query(`
      alter table auth.users add column if not exists instance_id uuid, add column if not exists aud text, add column if not exists role text,
        add column if not exists encrypted_password text, add column if not exists raw_app_meta_data jsonb, add column if not exists raw_user_meta_data jsonb,
        add column if not exists updated_at timestamptz, add column if not exists confirmation_token text, add column if not exists email_change text,
        add column if not exists email_change_token_new text, add column if not exists recovery_token text;
      create table if not exists auth.identities (id uuid primary key, user_id uuid not null references auth.users(id), provider_id text not null, identity_data jsonb not null,
        provider text not null, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);`);
    // القواعد زي الحقيقي: الملف نفسه لازم يقفلها لنفسه
    await db.query(`select set_config('app.no_shift', '', true), set_config('app.no_proof', '', true)`);
  });
  afterEach(async () => void (await db.query('rollback')));

  const demoUsers = async () => (await db.query(`select count(*)::int n from auth.users where email like '%@gawalak.demo'`)).rows[0].n;

  it.each([['زي ما هو في الريبو', ''], ['كلمة قصيرة', 'abc12345678'], ['مسافات', ' '.repeat(20)], ['سطور ومسافات خاصة', '\n\t\u00a0'.repeat(5)],
    ['شكل الكلمة القديمة المنشورة', ['Gawalak', '2026'].join('#')], ['وفيها زيادة', ['x-warsha', '2025-abc'].join('#')], ['أرقام بس', '123456789012'], ['حرف متكرر', 'a1'.repeat(8)]])('%s: بيقف برسالة وما بيعملش ولا حساب', async (_name, pw) => {
    await db.query('savepoint s');
    await expect(db.query(withPassword(pw))).rejects.toThrow(/اكتب كلمة سر من عندك/);
    await db.query('rollback to s');
    expect(await demoUsers()).toBe(0);
  });

  it('بتتعمل مرة واحدة: محل، و3 أدوار، و20 جهاز بحالات مختلفة، ودفتر متوازن', async () => {
    const sql = withPassword(PW);
    await db.query(sql);
    await db.query(sql); // التكرار آمن
    await db.query('set constraints all immediate'); // توازن كل قيد لوحده: الفحص مؤجّل لحد الـ commit، والـ rollback كان بيعدّيه
    const shop = (await db.query(`select shop_id from profiles where email = 'owner@gawalak.demo'`)).rows;
    expect(shop).toHaveLength(1);
    const s = shop[0].shop_id;
    const roles = (await db.query(`select role::text from profiles where shop_id = $1 order by role`, [s])).rows.map((r) => r.role);
    expect(roles).toEqual(['owner', 'reception', 'technician']);
    const dev = (await db.query(`select count(*)::int n, count(distinct status)::int k from devices where shop_id = $1`, [s])).rows[0];
    expect(dev).toEqual({ n: 20, k: 9 });
    const bal = (await db.query(`select sum(debit) = sum(credit) as ok, count(distinct entry_id)::int n from journal_lines where shop_id = $1`, [s])).rows[0];
    expect(bal.ok).toBe(true);
    expect(bal.n).toBeGreaterThanOrEqual(20);
    const pw = (await db.query(`select count(*)::int n from auth.users where email like '%@gawalak.demo' and encrypted_password = crypt($1, encrypted_password)`, [PW])).rows[0].n;
    expect(pw).toBe(3);
  });
});
