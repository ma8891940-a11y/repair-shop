import { THEME_BG, THEMES, type Theme } from './themes';

/**
 * U4: لون الإبراز اللي صاحب المحل بيختاره، بتباين مضمون في الأوضاع الأربعة (WCAG AA):
 * - الوضع الداكن: اللون لازم يبان على الخلفية الداكنة (3:1 على الأقل للحاجات والحدود، و4.5:1 للكلام الملون).
 * - الوضع الفاتح: نفس الشرط على الخلفية الفاتحة.
 * لو اللون اللي اتختار مش كفاية، بيتفتّح أو بيتغمّق شوية لحد ما يعدّي، من غير ما يتغير "لونه" نفسه (hue).
 */
export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;

function lum([r, g, b]: Rgb): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** خلط اللون بالأبيض (t > 0) أو الأسود (t < 0) */
function mix(c: Rgb, t: number): Rgb {
  const to = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  return c.map((v) => v + (to - v) * k) as Rgb;
}

/** أقرب درجة من نفس اللون تعدّي التباين المطلوب على الخلفية */
export function fitContrast(c: Rgb, bg: Rgb, min: number): Rgb {
  if (contrast(c, bg) >= min) return c;
  const lighter = lum(bg) < 0.5;
  for (let i = 1; i <= 40; i++) {
    // التقريب قبل القياس: اللي بيتقاس هو اللي بيظهر
    const x = mix(c, (lighter ? 1 : -1) * (i / 40)).map(Math.round) as Rgb;
    if (contrast(x, bg) >= min) return x;
  }
  return lighter ? [255, 255, 255] : [0, 0, 0];
}

/** الخلفية اللي اللون بيتقاس عليها في كل وضع: الأرضية في الفاتحين (أغمق من الكارت)، و--raised في الغامق (أفتح خلفية فيه) */
export const ACCENT_BG: Record<Theme, string> = { ...THEME_BG, dark: '#243a40' };

export type AccentVars = Record<Theme, Record<string, string>>;

/** متغيرات اللون لكل وضع (نفس أسماء tokens.css)، أو null لو اللون مش صالح */
export function accentVars(hex: string): AccentVars | null {
  const base = hexToRgb(hex);
  if (!base) return null;
  const build = (theme: Theme) => {
    const dark = theme === 'dark';
    const bg = hexToRgb(ACCENT_BG[theme])!;
    const a = fitContrast(base, bg, 4.5);
    const hover = dark ? mix(a, 0.2) : mix(a, -0.15);
    // الكلام فوق زرار ملون: أبيض أو أسود، الأوضح
    const on: Rgb = contrast([255, 255, 255], a) >= contrast([0, 0, 0], a) ? [255, 255, 255] : [12, 16, 20];
    const rgb = a.map(Math.round).join(' ');
    return {
      '--accent': rgbToHex(a),
      '--accent-hover': rgbToHex(hover),
      '--accent-rgb': rgb,
      '--accent-soft': `rgb(${rgb} / ${dark ? 0.12 : 0.09})`,
      '--on-accent': rgbToHex(on),
    };
  };
  return { light: build('light'), dark: build('dark'), labni: build('labni'), ramadi: build('ramadi') };
}

/** CSS بيتحط في <style> فوق tokens.css */
export function accentCss(v: AccentVars): string {
  const block = (o: Record<string, string>) => Object.entries(o).map(([k, x]) => `${k}: ${x};`).join(' ');
  return THEMES.map((t) => `[data-theme='${t}'] { ${block(v[t])} }`).join(' ');
}
