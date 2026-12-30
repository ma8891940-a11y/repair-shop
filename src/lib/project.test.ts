import { describe, expect, it } from 'vitest';
import { dropOldProject, projectRef, sessionKey } from './project';

function store(init: Record<string, string>) {
  const m = new Map(Object.entries(init));
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
const NEW = 'https://newref.supabase.co';
const old = { 'sb-oldref-auth-token': '{}', 'sb-oldref-auth-token-code-verifier': 'x', me: '{}', 'app-brand': '{}', 'proof-caps': '{}', 'draft:intake:u': '{}', theme: 'light' };

describe('المشروع اللي الجهاز شغال عليه', () => {
  it('كود لكل مشروع، والمحلي بالبورت', () => {
    expect(projectRef('https://abcd1234.supabase.co')).toBe('abcd1234');
    expect(projectRef('http://127.0.0.1:24321')).toBe('127-0-0-1-24321');
    expect(projectRef('https://api.example.com/')).toBe('api-example-com');
    expect(projectRef(undefined)).toBe('none');
    expect(sessionKey('http://127.0.0.1:24321')).toBe('sb-127-auth-token');
  });

  it('أول فتح على مشروع جديد: جلسة القديم وبياناته بتتشال، والمسودات والمظهر بيفضلوا', () => {
    const s = store(old);
    dropOldProject(s, NEW);
    expect([...s.m.keys()].sort()).toEqual(['draft:intake:u', 'project-ref', 'theme']);
  });

  it('تحديث عادي على نفس المشروع: الجلسة والبيانات بيفضلوا', () => {
    const same = { 'sb-newref-auth-token': '{}', me: '{}', 'app-brand': '{}' };
    const first = store(same);
    dropOldProject(first, NEW);
    dropOldProject(first, NEW);
    expect(Object.fromEntries(first.m)).toEqual({ ...same, 'project-ref': 'newref' });
    // خرج، والهوية فضلت على الجهاز
    const out = store({ 'project-ref': 'newref', 'app-brand': '{}' });
    dropOldProject(out, NEW);
    expect(out.m.has('app-brand')).toBe(true);
  });
});
