import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// تباين WCAG AA: كل لون نص على كل خلفية في الوضعين >= 4.5، ومحسوب من tokens.css نفسه
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

/** قيم الوضع زي ما المتصفح بيحسبها: كل بلوك الـ selector بتاعه فيه الوضع ده، بالترتيب */
function themeVars(theme: string) {
  const vars: Record<string, string> = {};
  let found = false;
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(',').some((x) => x.trim() === `[data-theme='${theme}']`)) continue;
    found = true;
    for (const v of m[2].matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[v[1]] = v[2].trim();
  }
  expect(found, theme).toBe(true);
  return vars;
}
function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const THEMES = ['light', 'dark', 'labni', 'ramadi'] as const;
const STATUSES = ['received', 'inspecting', 'awaiting_approval', 'awaiting_part', 'in_repair', 'repaired', 'ready', 'delivered', 'warranty_return', 'unrepairable'];
const TEXTS = ['text', 'text-2', 'text-3', 'accent', 'danger', 'warn', 'ok', ...STATUSES.map((s) => `st-${s}`)];
const BGS = ['bg', 'bg-2', 'surface', 'raised', 'overlay', 'sunken'];
const PAIRS = ['wait', 'ready', 'work', 'late', 'done'];
const HEX = /^#[0-9a-f]{6}$/i;

describe('التباين (WCAG AA)', () => {
  it('حساب التباين نفسه صح (أبيض على أسود = 21)', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
  for (const theme of THEMES) {
    it(`${theme}: كل نص على كل خلفية >= 4.5، والنص على لون الإبراز، وكلام كل حالة على خلفيتها`, () => {
      const v = themeVars(theme);
      const bad: string[] = [];
      const check = (t: string, b: string, min: number) => {
        // قيمة ناقصة أو مش لون صريح = الاختبار ما قاسش حاجة، فده فشل
        if (!HEX.test(v[t] ?? '') || !HEX.test(v[b] ?? '')) return bad.push(`${t} أو ${b} مش لون: ${v[t]} / ${v[b]}`);
        const r = contrast(v[t], v[b]);
        if (r < min) bad.push(`${t} على ${b}: ${r.toFixed(2)} أقل من ${min}`);
      };
      for (const t of TEXTS) for (const b of BGS) check(t, b, 4.5);
      check('on-accent', 'accent', 4.5);
      check('on-accent', 'accent-hover', 4.5);
      for (const p of PAIRS) check(`tag-${p}`, `tag-${p}-bg`, 4.5);
      // حد الخانة لازم يبان على الكارت (WCAG 1.4.11)
      check('line-strong', 'surface', 3);
      check('focus', 'bg', 3);
      check('focus', 'surface', 3);
      expect(bad).toEqual([]);
    });
  }
  it('الفاتح هو الافتراضي (من غير data-theme)، وكل وضع محدد scheme المتصفح بتاعه', () => {
    const root = /([^{}]*:root[^{}]*)\{/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))![1];
    expect(root).toContain("[data-theme='light']");
    expect(root).not.toContain("[data-theme='dark']");
    for (const t of THEMES) expect(themeVars(t)['bg'], t).toMatch(HEX);
    expect(new Set(THEMES.map((t) => themeVars(t)['bg'])).size).toBe(4);
  });
  it('الأوضاع الأربعة فيها نفس الأسماء بالظبط', () => {
    const names = (t: string) => Object.keys(themeVars(t)).sort();
    for (const t of THEMES) expect(names(t), t).toEqual(names('light'));
  });
});
