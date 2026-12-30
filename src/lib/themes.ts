/** أوضاع الشكل الأربعة (نفس أسماء data-theme في src/styles/tokens.css). الفاتح هو الافتراضي */
export const THEMES = ['light', 'dark', 'labni', 'ramadi'] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = 'light';

/** خلفية كل وضع (= ‎--bg‎ في tokens.css): لشريط المتصفح، ولحساب تباين لون المحل. متطابقة باختبار boot.test.ts */
export const THEME_BG: Record<Theme, string> = { light: '#dce8ea', dark: '#0f1d21', labni: '#dbe9f6', ramadi: '#e4e4e4' };

export const savedTheme = (v: string | null): Theme => THEMES.find((t) => t === v) ?? DEFAULT_THEME;
/** زرار التبديل السريع: فاتح ⇄ غامق. labni وramadi فاتحين، فمنهم للغامق */
export const nextTheme = (t: Theme): Theme => (t === 'dark' ? 'light' : 'dark');
/** فاتح ولا غامق في الأصل (القاعدة بتقبل الاتنين دول بس في shops.theme) */
export const baseTheme = (t: Theme): 'dark' | 'light' => (t === 'dark' ? 'dark' : 'light');
