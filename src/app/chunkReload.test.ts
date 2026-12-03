import { describe, expect, it, vi } from 'vitest';
import { isChunkError, reloadOnce } from './chunkReload';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('ملف شاشة ما اتحملش بعد ديبلوي (WORKBOARD R4)', () => {
  it('بيعرف رسايل تحميل الملفات في المتصفحات، ومش أي خطأ', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/A-1.js'))).toBe(true);
    expect(isChunkError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true);
    expect(isChunkError(new Error("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkError(null)).toBe(false);
  });
  it('إعادة تحميل مرة واحدة بس في 30 ثانية (من غير لفّة)، وبعدها تاني عادي', () => {
    const s = store();
    const reload = vi.fn();
    expect(reloadOnce(s, reload, 1_000_000)).toBe(true);
    expect(reloadOnce(s, reload, 1_010_000)).toBe(false);
    expect(reloadOnce(s, reload, 1_029_999)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnce(s, reload, 1_030_001)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it('من غير تخزين (أو التخزين بيرفض): من غير إعادة تحميل تلقائي', () => {
    const reload = vi.fn();
    expect(reloadOnce(null, reload, 1)).toBe(false);
    const broken = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
    expect(reloadOnce(broken, reload, 1)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
