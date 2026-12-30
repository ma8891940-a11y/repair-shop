import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { THEME_BG, THEMES } from './themes';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('أول لحظة قبل ما الكود يحمّل', () => {
  const tokens = read('src/styles/tokens.css').replace(/\/\*[\s\S]*?\*\//g, '');
  /** آخر --bg للوضع ده (بيتقري من كل بلوك الـ selector بتاعه فيه الوضع) */
  const bgOf = (theme: string) =>
    [...tokens.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1].includes(`[data-theme='${theme}']`))
      .map((m) => /--bg:\s*(#[0-9a-f]{6})/i.exec(m[2])?.[1].toLowerCase())
      .filter(Boolean)
      .pop()!;

  it('لون الخلفية في الـ manifest (شاشة فتح التطبيق المثبّت) هو نفس خلفية الوضع الافتراضي (الفاتح) بالظبط', () => {
    const cfg = read('vite.config.ts');
    expect(/background_color:\s*'(#[0-9a-f]{6})'/i.exec(cfg)![1].toLowerCase()).toBe(bgOf('light'));
    expect(/theme_color:\s*'(#[0-9a-f]{6})'/i.exec(cfg)![1].toLowerCase()).toBe(bgOf('light'));
  });

  it('index.html بيعرض نفس الخلفية واللوجو ثابت في النص (بنفس مقاس وشفافية بداية الافتتاحية)', () => {
    const html = read('index.html');
    expect(html).toContain('<html lang="ar" dir="rtl" data-theme="light">');
    expect(html).toContain(`html { background: ${bgOf('light')}; }`);
    for (const t of ['dark', 'labni', 'ramadi']) expect(html).toContain(`html[data-theme='${t}'] { background: ${bgOf(t)}; }`);
    expect(html).toContain(`<meta name="theme-color" content="${bgOf('light')}" />`);
    expect(html).toMatch(/<div id="boot"[^>]*>.*<img src="%BOOT_LOGO%"/);
    // نفس أول فريم في حركة "ظهور بلمعة": ارتفاع 150، وتصغير 0.9، وشفافية 0.55
    expect(html).toMatch(/#boot img \{[^}]*height: 150px;[^}]*scale\(0\.9\);[^}]*opacity: 0\.55;/);
    const splash = read('src/screens/SplashScreen.tsx');
    expect(splash).toContain('SPLASH_LOGO_H = 150');
    const intro = read('src/ui/LogoIntro.tsx');
    expect(intro).toContain("initial: { opacity: 0.55, scale: 0.9 }");
    // "رسم" و"تجميع" بيبدأوا من غير لوجو، فاللوجو الثابت مستخبي فيهم (مفيش قفزة)
    expect(html).toContain("html:not([data-logo-anim='shine']) #boot img { opacity: 0; }");
    // نفس الشكل الافتراضي في index.html وفي الكود
    const def = /DEFAULT_LOGO_ANIM: LogoAnim = '(\w+)'/.exec(read('src/app/prefs.tsx'))![1];
    expect(html).toContain(`: '${def}');`);
  });

  it('كل وضع محفوظ بيتطبق من index.html قبل أول رسمة، ولون شريط المتصفح في الكود هو نفس الخلفية', () => {
    const html = read('index.html');
    const list = /var themes = (\[[^\]]+\]);/.exec(html)![1].replace(/'/g, '"');
    expect(JSON.parse(list)).toEqual([...THEMES]);
    for (const t of THEMES) expect(THEME_BG[t], t).toBe(bgOf(t));
  });
});
