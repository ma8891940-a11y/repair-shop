import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

test('خط التطبيق: المكتوب في التصميم هو المحمّل، والأوزان التلاتة، والتحميل المبكر والكاش على نفس الملفات', () => {
  expect(read('src/styles/index.css')).toMatch(/--font-sans: 'Almarai'/);
  const main = read('src/main.tsx');
  const vite = read('vite.config.ts');
  for (const w of [400, 700, 800]) {
    expect(main).toContain(`@fontsource/almarai/${w}.css`);
    expect(existsSync(`node_modules/@fontsource/almarai/files/almarai-arabic-${w}-normal.woff2`)).toBe(true);
  }
  expect(main).not.toContain('ibm-plex-sans');
  expect(vite).toContain('almarai-arabic-(400|700)-normal');
  // من غير نت: ملفات الخط نفسها في كاش البرنامج
  expect(vite).toContain("'assets/almarai-*.woff2'");
  expect(vite).toContain("'assets/ibm-plex-mono-latin-*.woff2'");
});
