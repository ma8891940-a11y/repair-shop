import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accentCss, accentVars, ACCENT_BG, contrast, hexToRgb } from './accent';
import { THEMES } from './themes';

const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');

describe('لون المحل في الأوضاع الأربعة', () => {
  it('الخلفية اللي بنقيس عليها في الغامق هي --raised من tokens.css (أفتح خلفية فيه)', () => {
    const dark = css.slice(css.indexOf("\n[data-theme='dark'] {"));
    expect(ACCENT_BG.dark).toBe(/--raised: (#\w+);/.exec(dark)![1]);
  });
  it('اللون بيتطبق في كل وضع، وبيعدّي 4.5:1 على خلفيته، والكلام فوق الزرار كمان', () => {
    for (const hex of ['#38d6f0', '#ffee00', '#0a0a0a', '#ff0000', '#7c3aed', '#1d4ed8', '#ffffff', '#16a34a', '#c3874b', '#a57878', '#69d296', '#5ad269']) {
      const v = accentVars(hex)!;
      for (const t of THEMES) {
        expect(contrast(hexToRgb(v[t]['--accent'])!, hexToRgb(ACCENT_BG[t])!), `${hex} ${t}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(hexToRgb(v[t]['--on-accent'])!, hexToRgb(v[t]['--accent'])!), `${hex} ${t}`).toBeGreaterThanOrEqual(4.5);
        expect(accentCss(v)).toContain(`[data-theme='${t}'] { --accent: ${v[t]['--accent']};`);
      }
    }
  });
});

describe('لون الإبراز: الصالح والغلط', () => {
  it('اللون الكويس أصلًا ما بيتغيرش، واللون الغلط بيترفض', () => {
    expect(accentVars('#38d6f0')!.dark['--accent']).toBe('#38d6f0');
    expect(accentVars('blue')).toBeNull();
    expect(accentCss(accentVars('#7c3aed')!)).toContain("[data-theme='light']");
  });
});
