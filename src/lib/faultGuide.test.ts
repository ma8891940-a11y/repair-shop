import { describe, expect, it } from 'vitest';
import { matchFaults } from './faultGuide';

describe('دليل الأعطال المدمج', () => {
  it('بيتعرف على العطل من الوصف، والأكتر تطابقًا الأول', () => {
    expect(matchFaults('مش بيشحن والشاحن سخن')[0]).toBe('no_charge');
    expect(matchFaults('وقع في مية ومش بيفتح')).toEqual(expect.arrayContaining(['water', 'no_power']));
    expect(matchFaults('Screen broken')).toEqual(['screen']);
    expect(matchFaults('حاجة غريبة')).toEqual([]);
  });
});
