import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { errorMessage } from './errors';

// الخطوة 4: رسالة الخزنة اللي هتبقى بالسالب فيها اسم الخزنة والمتاح (من رسالة القاعدة نفسها)
describe('رسالة الخزنة بالسالب', () => {
  it('الاسم والمتاح بالعربي، والتقفيل برسالة تصليح القيود', async () => {
    await i18n.changeLanguage('ar');
    const m = errorMessage({ message: 'E_DRAWER_NEGATIVE:100000:cash:cash:الدرج الرئيسي' });
    expect(m).toContain('الدرج الرئيسي');
    expect(m).toContain('كاش');
    expect(m).toContain('1,000');
    expect(m).toContain('بالسالب');
    const c = errorMessage({ message: 'E_DRAWER_CLOSE_NEGATIVE:-30000::cash:' });
    expect(c).toContain('كاش');
    expect(c).toContain('-300');
    expect(c).toContain('صلّح القيود');
    // صفر متاح
    expect(errorMessage({ message: 'E_DRAWER_NEGATIVE:0::cash:' })).toContain('فيها 0 بس');
    // خزنة بالسالب فعلًا: «عليها 1,500» (من غير سالب ولا «بس»)
    const owes = errorMessage({ message: 'E_DRAWER_NEGATIVE:-150000:cash_cash:cash:' });
    expect(owes).toContain('عليها 1,500');
    expect(owes).not.toContain('-');
    expect(owes).not.toContain('بس');
  });
});

describe('اسم الخزنة الأساسية', () => {
  it('كاش الدرج (من الكود) من غير تكرار "كاش"', async () => {
    await i18n.changeLanguage('ar');
    expect(errorMessage({ message: 'E_DRAWER_NEGATIVE:5000:cash_cash:cash:' })).toContain('«كاش الدرج»');
  });
});
