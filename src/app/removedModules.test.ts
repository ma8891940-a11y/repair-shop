import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { navGroups } from './navGroups';
import ar from '../i18n/ar.json';
import en from '../i18n/en.json';

// المساعد الذكي والفيديوهات والمجتمع اتشالوا بقرار صاحب المشروع. الاختبار ده بيفشل لو أي واحد فيهم رجع
const REMOVED = /assistant|videos?|community/i;
const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

describe('المساعد والفيديوهات والمجتمع مش موجودين', () => {
  it('ولا بند في القايمة لأي دور أو نوع فرع', () => {
    for (const role of ['owner', 'reception', 'technician', 'marketing'] as const)
      for (const branchKind of ['repair', 'sales', 'both'] as const) {
        const items = navGroups({ role, isAdmin: true, branchKind }).flatMap((g) => g.items);
        expect(items.length).toBeGreaterThan(0);
        expect(items.filter((i) => REMOVED.test(`${i.key} ${i.to} ${i.path}`)).map((i) => i.key), role).toEqual([]);
      }
  });
  it('ولا رابط ولا شاشة في App.tsx، والرابط القديم بيرجع للرئيسية', () => {
    const app = read('App.tsx');
    // القراية نفسها شغالة: شاشة موجودة فعلًا بتتلقي
    expect(app).toMatch(/path="attendance"/);
    expect(app.match(new RegExp(REMOVED, 'gi')) ?? []).toEqual([]);
    expect(app).toContain('<Route path="*" element={loaded ? <Navigate to="/" replace /> : null} />');
    expect((readdirSync(join(root, 'screens'), { recursive: true }) as string[]).filter((f) => REMOVED.test(f))).toEqual([]);
    expect(existsSync(join(root, '../supabase/functions/assistant'))).toBe(false);
  });
  it('ولا اسم في القايمة ولا تبويب في الإعدادات', () => {
    for (const j of [ar, en]) expect([...Object.keys(j.nav), ...Object.keys(j.settings.tabs)].filter((k) => REMOVED.test(k))).toEqual([]);
    expect(read('screens/SettingsScreen.tsx')).not.toMatch(REMOVED);
  });
});
