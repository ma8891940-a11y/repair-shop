// بوابة الجودة على GitHub: القرار إن الـ PR توثيق بس، والشروط اللي ممنوع تختفي من quality.yml
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error سكريبت Node من غير أنواع
import { docsOnly } from '../../scripts/docs-only.mjs';

describe('PR توثيق بس', () => {
  it('docs/ وأي .md بس = توثيق', () => {
    expect(docsOnly(['docs/WORKBOARD.md', 'docs/spec.pdf', 'README.md', '.claude/agents/qa-tester.md'])).toBe(true);
  });
  it('أي ملف كود أو SQL أو CI أو من غير ملفات = مش توثيق، فـ e2e يشتغل', () => {
    for (const f of ['src/App.tsx', 'supabase/seed_demo.sql', '.github/workflows/quality.yml', 'package.json', 'src/docs/a.ts', 'docs/a.ts', 'src/x.md', 'public/x.md', '"docs/\\330.md"'])
      expect(docsOnly(['docs/WORKBOARD.md', f]), f).toBe(false);
    expect(docsOnly([])).toBe(false);
  });
});

describe('quality.yml', () => {
  const yml = readFileSync(join(__dirname, '../../.github/workflows/quality.yml'), 'utf8').replace(/\r/g, '');
  const job = (name: string) => yml.split(new RegExp(`^  ${name}:$`, 'm'))[1]?.split(/^ {2}\w+:$/m)[0] ?? '';
  it('checks فيها البناء، وdb فيها القاعدة والترقية', () => {
    for (const c of ['npm run typecheck', 'npm run lint', 'npm test', 'npm run audit:prod', 'npm run build']) expect(job('checks')).toContain(`- run: ${c}\n`);
    for (const c of ['npm run test:db', 'npm run test:upgrade']) expect(job('db')).toContain(`- run: ${c}\n`);
    for (const c of ['npm run --silent push:keys', 'npm run --silent db:setup-file']) expect(job('windows')).toContain(c);
  });
  it('بتشتغل على كل PR وعلى next بعد الدمج، وتشغيل دمج ما بيلغيش اللي قبله', () => {
    expect(yml).toMatch(/^ {2}push:\n {4}branches: \[next\]$/m);
    expect(yml).toMatch(/^ {2}pull_request:$/m);
    expect(yml).toContain("group: quality-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}");
  });
  it('e2e بيتخطى في حالة واحدة بس: التوثيق', () => {
    expect(job('e2e').match(/^ {4}if: .*$/gm)).toEqual(["    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}"]);
    expect(job('changes')).toContain('docs_only="$(git diff --no-renames --name-only HEAD^1 HEAD | node scripts/docs-only.mjs)"');
  });
  it('e2e بإعدادات مشروع Supabase الجديد: مفتاح publishable، ومن غير فتح تلقائي للجداول، والقاعدة مطابقة للملفات', () => {
    expect(job('e2e')).toContain('^PUBLISHABLE_KEY=');
    expect(job('e2e')).toContain('"$key" == sb_publishable_*');
    expect(job('e2e')).toContain('-f supabase/check_database.sql');
    expect(yml).not.toMatch(/\^ANON_KEY=/);
    expect(readFileSync(join(__dirname, '../../supabase/config.toml'), 'utf8')).toMatch(/^auto_expose_new_tables = false\r?$/m);
  });
  it('مفاتيح push:keys ما بتوصلش للوج: أسماء بس', () => {
    expect(job('windows').match(/^.*push:keys.*$/gm)).toEqual([expect.stringContaining('- name:'), expect.stringContaining('$names = npm run --silent push:keys | Select-String'), expect.stringContaining('throw')]);
  });
  it('مفيش خطوة فشلها بيتبلع، وchecks وdb وwindows ما بيتخطوش غير في التشغيل اليدوي لملفات معيّنة', () => {
    expect(yml).not.toContain('continue-on-error');
    for (const j of ['checks', 'db', 'windows']) expect(job(j).match(/^ {4}if: .*$/gm), j).toEqual(['    if: ${{ !inputs.specs }}']);
  });
});
