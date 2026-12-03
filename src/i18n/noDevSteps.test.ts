import { describe, expect, it } from 'vitest';
import ar from './ar.json';
import en from './en.json';

// WORKBOARD R2: مفيش أي نص في البرنامج بيوري صاحب المحل أو الموظف أوامر Terminal أو مفاتيح أو خطوات نشر
const DEV = /npx\s|npm\s+run|GEMINI_API_KEY|functions\s+deploy|supabase\s+(login|secrets|link)|PROJECT_REF|service_role|افتح\s+Terminal|open\s+a\s+terminal/i;
// بيظهر في شاشة التشخيص في وضع التطوير بس (npm run dev)، والنسخة المنشورة عمرها ما بتعرضه
const DEV_ONLY = new Set(['diag.guards.off-dev']);
const strings = (v: unknown, path: string, out: [string, string][]) => {
  if (typeof v === 'string') out.push([path, v]);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, path ? `${path}.${k}` : k, out);
  return out;
};

describe('نصوص البرنامج من غير خطوات مبرمجين', () => {
  for (const [lang, j] of [['ar', ar], ['en', en]] as const)
    it(lang, () => {
      expect(strings(j, '', []).filter(([p, s]) => !DEV_ONLY.has(p) && DEV.test(s)).map(([p]) => p)).toEqual([]);
    });
});
