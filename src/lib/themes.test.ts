import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baseTheme, nextTheme, savedTheme } from './themes';

describe('أوضاع الشكل', () => {
  it('الجهاز الجديد بيفتح بالفاتح، والمحفوظ بيفضل، والقيمة الغلط بترجع للفاتح', () => {
    expect(savedTheme(null)).toBe('light');
    for (const t of ['light', 'dark', 'labni', 'ramadi']) expect(savedTheme(t)).toBe(t);
    expect(savedTheme('neon')).toBe('light');
    expect(savedTheme('')).toBe('light');
  });
  it('زرار التبديل بين الفاتح والغامق، ومن labni أو ramadi بيروح للغامق', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('labni')).toBe('dark');
    expect(nextTheme('ramadi')).toBe('dark');
  });
  it('اللي بيتحفظ في القاعدة فاتح أو غامق بس (قيد shops.theme)', () => {
    expect((['light', 'dark', 'labni', 'ramadi'] as const).map(baseTheme)).toEqual(['light', 'dark', 'light', 'light']);
    // معالج التسجيل بيبعت الأصل مش الاسم: من غير baseTheme القاعدة بترفض التسجيل من جهاز labni أو ramadi
    expect(readFileSync(new URL('../screens/auth/RegisterWizard.tsx', import.meta.url), 'utf8')).toContain('.update({ theme: baseTheme(theme), setup_completed_at');
  });
});
