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

describe('رسايل الوردية (0104)', () => {
  it('الوردية المطلوبة باسم الخزنة، والحد بالمبلغ', async () => {
    await i18n.changeLanguage('ar');
    const m = errorMessage({ message: 'E_SHIFT_REQUIRED:0:cash_cash:cash:' });
    expect(m).toContain('«كاش الدرج»');
    expect(m).toContain('افتح وردية');
    const l = errorMessage({ message: 'E_CASH_LIMIT:500000:cash_cash:cash:' });
    expect(l).toContain('«كاش الدرج»');
    expect(l).toContain('5,000');
    expect(errorMessage({ message: 'E_SHIFT_CLOSED' })).toContain('اتقفلت قبل كده');
    expect(errorMessage({ message: 'E_CLOSING_LATE_PAYMENT' })).toContain('في دفعة متأخرة بتاخد من زيادة القفلة دي');
  });
});

describe('اسم الخزنة الأساسية', () => {
  it('كاش الدرج (من الكود) من غير تكرار "كاش"', async () => {
    await i18n.changeLanguage('ar');
    expect(errorMessage({ message: 'E_DRAWER_NEGATIVE:5000:cash_cash:cash:' })).toContain('«كاش الدرج»');
  });
});

describe('الدفعة الزيادة (0109)', () => {
  it('السقف في الرسالة بالعربي والإنجليزي', async () => {
    await i18n.changeLanguage('en');
    expect(errorMessage({ message: 'E_OVERPAY:12345' })).toContain('123.45');
    await i18n.changeLanguage('ar');
    const m = errorMessage({ message: 'E_OVERPAY:500000' });
    expect(m).toContain('(5,000)');
    expect(m).toContain('تسجيل الزيادة كرصيد للعميل');
  });
});
