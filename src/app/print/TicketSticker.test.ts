import { describe, expect, it } from 'vitest';
import { fitFont, ticketDate } from './TicketSticker';

describe('استيكرين التذكرة', () => {
  it('التاريخ يوم/شهر/سنة بأرقام إنجليزي وبتوقيت القاهرة (بعد نص الليل = اليوم الجديد)', () => {
    expect(ticketDate('2026-12-02T10:00:00Z')).toBe('02/12/2026');
    expect(ticketDate('2026-11-30T22:30:00Z')).toBe('01/12/2026');
  });
  it('رقم التذكرة والتاريخ واسم المحل: خط على قد عرض الخانة الحقيقي (من غير "...")، ومش أكبر من الحد', () => {
    expect(fitFont('2026-0042', 6)).toBe('min(6.000mm, calc(100cqw / 5.58))');
    // سطرين = نص الحروف في السطر
    expect(fitFont('جوالك لصيانة الموبايلات', 3, 2)).toBe('min(3.000mm, calc(100cqw / 7.44))');
  });
});
