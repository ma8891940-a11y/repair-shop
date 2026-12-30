// supabase/check_database.sql (1.4): استعلام قراءة واحد صاحب المشروع بيشغّله على القاعدة الجديدة. بيقول «مطابق» للي زي الملفات بالظبط بس.
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const url = process.env.CLEAN_DATABASE_URL;
const d = url ? describe : describe.skip;
const FILE = 'supabase/check_database.sql';
const template = readFileSync('scripts/check-database.template.sql', 'utf8');
type Row = [status: string, kind: string, name: string];
let db: pg.Client;
const check = async (sql = readFileSync(FILE, 'utf8')) => (await db.query<Row>({ text: sql, rowMode: 'array' })).rows;
// المهمة اليومية محتاجة pg_cron، ومش موجودة في Postgres بتاع الاختبار: جدول بنفس الاسم
const CRON = `create schema cron; create table cron.job (jobname text, active boolean, schedule text, command text);
  insert into cron.job values ('warsha-daily-backup', true, '0 1 * * *', 'select public.daily_backups()')`;

d('فحص القاعدة الجديدة', () => {
  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query('begin');
    await db.query(CRON);
  });
  afterAll(async () => {
    await db.query('rollback');
    await db.end();
  });

  it('الملف محدّث من ملفات القاعدة (لو فشل: npm run db:check-file)', async () => {
    const facts = template.replace('/*EXPECTED*/', "('', '', '')").replace(/, diff as \([\s\S]*$/, ' select kind, name, hash from actual order by kind collate "C", name collate "C"');
    const rows = (await db.query<Row>({ text: facts, rowMode: 'array' })).rows;
    expect(rows.length).toBeGreaterThan(500);
    const sql = template.replace('/*EXPECTED*/', () => rows.map((r) => `(${r.map((x) => `'${x.replace(/'/g, "''")}'`).join(', ')})`).join(',\n'));
    if (process.env.UPDATE_CHECK_FILE) writeFileSync(FILE, sql);
    expect(readFileSync(FILE, 'utf8')).toBe(sql);
  });

  it('قاعدة من الملفات بس = «مطابق»، ومعناها كمان إن 0051_demo.sql ما زرعش أي بيانات', async () => {
    expect((await check()).map((r) => r[0])).toEqual(['مطابق']);
  });

  it('قراءة بس: بيشتغل في transaction للقراءة', async () => {
    await db.query('savepoint ro; set transaction read only');
    expect((await check())[0][0]).toBe('مطابق');
    await db.query('rollback to ro');
  });

  it.each<[string, string, Row]>([
    ['سياسة ناقصة', 'do $$ declare p record; begin select * into p from pg_policies where tablename = \'devices\' limit 1; execute format(\'drop policy %I on public.devices\', p.policyname); end $$', ['مختلف عن الملفات', 'سياسات RLS', 'public.devices']],
    ['RLS مقفول', 'alter table public.customers disable row level security', ['مختلف عن الملفات', 'جدول', 'customers']],
    ['صلاحية زيادة', 'grant select on public.shop_secrets to authenticated', ['مختلف عن الملفات', 'صلاحيات جدول', 'shop_secrets']],
    ['دالة سرية اتفتحت', 'grant execute on function public.push_due(timestamptz) to anon', ['مختلف عن الملفات', 'دالة', 'push_due(p_now timestamp with time zone)']],
    ['دالة اتغيّرت', "create or replace function public.demo_state() returns text language sql as 'select null::text'", ['مختلف عن الملفات', 'دالة', 'demo_state()']],
    ['trigger مقفول', 'alter table public.journal_entries disable trigger user', ['مختلف عن الملفات', 'triggers جدول', 'public.journal_entries']],
    ['جدول ناقص', 'drop table public.demo_rows cascade', ['ناقص', 'جدول', 'demo_rows']],
    ['حاجة زيادة', 'create table public.xx (id int)', ['زيادة مش في الملفات', 'جدول', 'xx']],
    ['مخزن صور مفتوح', "update storage.buckets set public = true where id = 'device-photos'", ['مختلف عن الملفات', 'مخزن صور', 'device-photos']],
    ['المهمة اليومية واقفة', 'update cron.job set active = false', ['ناقص', 'مهمة يومية', 'warsha-daily-backup']],
    ['مستخدم موجود', "insert into auth.users(id, email) values (gen_random_uuid(), 'a@b.test')", ['فيه بيانات', 'مستخدمين', 'auth.users']],
    ['بيانات محل', "insert into public.tracking_attempts(client_key, success) values ('x', false)", ['فيه بيانات', 'جدول', 'tracking_attempts']],
  ])('بيمسك: %s', async (_, sql, row) => {
    await db.query('savepoint s');
    await db.query(sql);
    const rows = await check();
    await db.query('rollback to s');
    expect(rows).toContainEqual(row);
    expect(rows.map((r) => r[0])).not.toContain('مطابق');
  });
});
