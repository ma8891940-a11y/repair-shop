import { describe, expect, it } from 'vitest';
import { splitBalance, ticketMoney } from './money';

// الخطوة 2: تعريف واحد لفلوس التذكرة (الإجمالي والمدفوع والباقي والزيادة كرصيد للعميل)
describe('ticketMoney: فلوس التذكرة من مكان واحد', () => {
  it('صفر مدفوع: الباقي = الإجمالي، ومفيش رصيد', () => {
    expect(ticketMoney(50_000, 0)).toEqual({ total: 50_000, paid: 0, remaining: 50_000, credit: 0 });
  });
  it('جزء مدفوع', () => {
    expect(ticketMoney(50_000, 20_000)).toEqual({ total: 50_000, paid: 20_000, remaining: 30_000, credit: 0 });
  });
  it('مدفوع بالظبط: باقي صفر ومفيش رصيد', () => {
    expect(ticketMoney(50_000, 50_000)).toEqual({ total: 50_000, paid: 50_000, remaining: 0, credit: 0 });
  });
  it('زيادة: الباقي صفر (مش بالسالب)، والزيادة رصيد للعميل مرة واحدة', () => {
    expect(ticketMoney(50_000, 70_000)).toEqual({ total: 50_000, paid: 70_000, remaining: 0, credit: 20_000 });
  });
  it('من غير سعر لسه: الباقي مش معروف، ومفيش رصيد (العربون قبل التسعير عادي)', () => {
    expect(ticketMoney(null, 10_000)).toEqual({ total: null, paid: 10_000, remaining: null, credit: 0 });
  });
  it('قروش بس (أعداد صحيحة)', () => {
    expect(() => ticketMoney(100.5, 0)).toThrow(/AMOUNT_NOT_INTEGER/);
    expect(() => ticketMoney(100, 0.5)).toThrow(/AMOUNT_NOT_INTEGER/);
  });
});

describe('splitBalance: رصيد العميل من غير دين بالسالب', () => {
  it('دين، رصيد له، وصفر', () => {
    expect(splitBalance(30_000)).toEqual({ debt: 30_000, credit: 0 });
    expect(splitBalance(-20_000)).toEqual({ debt: 0, credit: 20_000 });
    expect(splitBalance(0)).toEqual({ debt: 0, credit: 0 });
  });
});
