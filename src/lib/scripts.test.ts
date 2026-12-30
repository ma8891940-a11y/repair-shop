// سكريبتات npm run: لازم تشتغل فعلًا لما تتشغّل، حتى لو مسار الفولدر فيه مسافة أو على ويندوز (كانت بتقفل من غير أي حاجة)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = mkdtempSync(join(tmpdir(), 'فولدر المشروع '));
cpSync('scripts', join(dir, 'scripts'), { recursive: true });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const run = (script: string, input = '') => execFileSync(process.execPath, [join('scripts', script)], { cwd: dir, encoding: 'utf8', input });

describe('السكريبتات من فولدر فيه مسافة وعربي', () => {
  it('push:keys بيطلع التلات قيم', () => {
    const names = run('push-keys.mjs').split('\n').map((l) => /^([A-Z_]+)=[A-Za-z0-9_-]{32,}$/.exec(l)?.[1]).filter(Boolean);
    expect(names).toEqual(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'PUSH_CRON_SECRET']);
  });
  it('build-push-texts بيكتب ملف النصوص', () => {
    cpSync('src/i18n', join(dir, 'src', 'i18n'), { recursive: true });
    mkdirSync(join(dir, 'supabase', 'functions', 'push'), { recursive: true });
    run('build-push-texts.mjs');
    expect(existsSync(join(dir, 'supabase', 'functions', 'push', 'texts.ts'))).toBe(true);
  });
  it('docs-only بيرد', () => expect(run('docs-only.mjs', 'docs/a.md\n').trim()).toBe('true'));
  it('مفيش سكريبت بيقارن مساره بالطريقة اللي بتقع على ويندوز', () => {
    for (const f of readdirSync('scripts')) expect(readFileSync(join('scripts', f), 'utf8'), f).not.toContain('`file://$');
  });
});
