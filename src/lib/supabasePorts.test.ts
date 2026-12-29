import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

// Linux بيوزّع 32768-60999 على أي اتصال خارج: بورت ثابت جوه المدى ده بيلاقيه أحيانًا متاخد و supabase start بيقع (LESSONS 15)
const EPHEMERAL = 32768;
const root = new URL('../../', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), 'utf8');

describe('بورتات الاختبار المحلي', () => {
  it('كل بورتات supabase/config.toml تحت المدى المؤقت', () => {
    const ports = [...read('supabase/config.toml').matchAll(/^#?\s*\w*port = (\d+)/gm)].map((m) => Number(m[1]));
    expect(ports.length).toBeGreaterThan(5);
    expect(ports.filter((p) => p >= EPHEMERAL)).toEqual([]);
  });

  it('بورتات القاعدة المؤقتة في السكريبتات تحت المدى المؤقت', () => {
    for (const f of ['scripts/test-db.sh', 'scripts/test-upgrade.sh']) {
      const ports = [...read(f).matchAll(/PORT[^0-9\n]*(\d{4,5})/g)].map((m) => Number(m[1]));
      expect(ports.length, f).toBeGreaterThan(0);
      expect(ports.filter((p) => p >= EPHEMERAL), f).toEqual([]);
    }
  });

  it('مفيش ملف اختبار شاشات أو إعداد بينادي بورت محلي من المدى المؤقت', () => {
    const files = readdirSync(new URL('tests/e2e/', root)).filter((f) => f.endsWith('.ts')).map((f) => `tests/e2e/${f}`);
    const bad = [...files, 'playwright.config.ts', '.github/workflows/quality.yml'].filter((f) =>
      [...read(f).matchAll(/127\.0\.0\.1(?::| -p )(\d+)/g)].some((m) => Number(m[1]) >= EPHEMERAL),
    );
    expect(bad).toEqual([]);
  });
});
