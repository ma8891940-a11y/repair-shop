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

  it('مفيش إنذار كاذب: من غير search_path، والملف منسوخ من ويندوز، ودالة Supabase لتفعيل RLS لوحده', async () => {
    await db.query("savepoint w; create function public.rls_auto_enable() returns event_trigger language plpgsql as 'begin end'; set local search_path = ''");
    const rows = await check(readFileSync(FILE, 'utf8').replace(/\n/g, '\r\n'));
    await db.query('rollback to w');
    expect(rows.map((r) => r.join(' '))).toEqual([expect.stringMatching(/^مطابق/)]);
  });

  it.each<[string, string, Row]>([
    ['سياسة ناقصة', 'do $$ declare p record; begin select * into p from pg_policies where tablename = \'devices\' limit 1; execute format(\'drop policy %I on public.devices\', p.policyname); end $$', ['مختلف عن الملفات', 'سياسات RLS', 'devices']],
    ['RLS مقفول', 'alter table public.customers disable row level security', ['مختلف عن الملفات', 'جدول', 'customers']],
    ['صلاحية زيادة', 'grant select on public.shop_secrets to authenticated', ['مختلف عن الملفات', 'صلاحيات جدول', 'shop_secrets']],
    ['دالة سرية اتفتحت', 'grant execute on function public.push_due(timestamptz) to anon', ['مختلف عن الملفات', 'دالة', 'push_due(p_now timestamp with time zone)']],
    ['دالة اتغيّرت', "create or replace function public.demo_state() returns text language sql as 'select null::text'", ['مختلف عن الملفات', 'دالة', 'demo_state()']],
    ['trigger مقفول', 'alter table public.journal_entries disable trigger user', ['مختلف عن الملفات', 'triggers جدول', 'journal_entries']],
    ['جدول ناقص', 'drop table public.demo_rows cascade', ['ناقص', 'جدول', 'demo_rows']],
    ['حاجة زيادة', 'create table public.xx (id int)', ['زيادة مش في الملفات', 'جدول', 'xx']],
    ['مخزن صور مفتوح', "update storage.buckets set public = true where id = 'device-photos'", ['مختلف عن الملفات', 'مخزن صور', 'device-photos']],
    ['المهمة اليومية واقفة', 'update cron.job set active = false', ['ناقص', 'مهمة يومية', 'warsha-daily-backup']],
    ['مستخدم موجود', "insert into auth.users(id, email) values (gen_random_uuid(), 'a@b.test')", ['فيه بيانات', 'مستخدمين', 'auth.users']],
    ['بيانات محل', "insert into public.tracking_attempts(client_key, success) values ('x', false)", ['فيه بيانات', 'جدول', 'tracking_attempts']],
    ['التحديث اللحظي ناقص جدول', 'alter publication supabase_realtime drop table public.devices', ['ناقص', 'تحديث لحظي', 'devices']],
    ['حد الخطة اتغيّر', 'update public.plans set max_devices_month = 1', ['مختلف عن الملفات', 'خطط', 'plans']],
    ['webhook بيبعت بيانات العملاء بره', "create schema hook; create function hook.f() returns trigger language plpgsql as 'begin return new; end'; create trigger h after insert on public.customers for each row execute function hook.f()", ['مختلف عن الملفات', 'triggers جدول', 'customers']],
    ['عمود اتفتح للكل', 'grant select (shop_id) on public.shop_secrets to public', ['مختلف عن الملفات', 'صلاحيات جدول', 'shop_secrets']],
    ['مهمة مجدولة زيادة', "insert into cron.job values ('x', true, '* * * * *', 'select 1')", ['زيادة مش في الملفات', 'مهمة مجدولة', 'cron.job']],
    ['pg_net مش متفعّلة', 'alter schema net rename to net_off', ['ناقص', 'إضافة', 'pg_net']],
    ['rule على الدفتر', 'create rule r as on delete to public.journal_entries do instead nothing', ['زيادة مش في الملفات', 'قواعد جدول', 'journal_entries']],
    ['صاحب الدالة اتغيّر', 'create role other_owner; alter function public.demo_state() owner to other_owner', ['مختلف عن الملفات', 'دالة', 'demo_state()']],
    ['الزائر بيتخطى RLS', 'alter role anon bypassrls', ['مختلف عن الملفات', 'دور', 'anon']],
    ['RLS مخازن الصور مقفول', 'alter table storage.objects disable row level security', ['مختلف عن الملفات', 'مخزن صور', 'storage.objects RLS']],
  ])('بيمسك: %s', async (_, sql, row) => {
    await db.query('savepoint s');
    await db.query(sql);
    const rows = await check();
    await db.query('rollback to s');
    expect(rows).toContainEqual(row);
    expect(rows.map((r) => r[0])).not.toContain('مطابق');
  });
});
