import { describe, expect, it } from 'vitest';
import { dmyToIso, isoToDmy, typeDmy } from './datetime';

// خانة ميعاد الاستلام dd/mm/yyyy زي الإيصال
describe('تاريخ dd/mm/yyyy', () => {
  it('الكتابة: الشُرط لوحدها، والأرقام العربية، ومن غير حروف', () => {
    expect(typeDmy('15012030')).toBe('15/01/2030');
    expect(typeDmy('1501')).toBe('15/01');
    expect(typeDmy('١٥٠١٢٠٣٠')).toBe('15/01/2030');
    expect(typeDmy('15/1/2030')).toBe('15/1/2030');
    expect(typeDmy('15-01-2030x')).toBe('15/01/2030');
    expect(typeDmy('')).toBe('');
    // حرف حرف بعد ما الشرطة الأولى اتحطت (كان بيطلع 31/022030)
    expect(typeDmy('31/022030')).toBe('31/02/2030');
    expect(typeDmy('15/')).toBe('15/');
    expect(typeDmy('15/01/20301')).toBe('15/01/2030');
    let t = '';
    for (const ch of '٣١٠٢٢٠٣٠') t = typeDmy(t + ch);
    expect(t).toBe('31/02/2030');
  });
  it('التحويل: تاريخ حقيقي بس، يوم الأول', () => {
    expect(dmyToIso('15/01/2030')).toBe('2030-01-15');
    expect(dmyToIso('5/1/2030')).toBe('2030-01-05');
    expect(dmyToIso('31/02/2030')).toBeNull();
    expect(dmyToIso('29/02/2028')).toBe('2028-02-29');
    expect(dmyToIso('15/01')).toBeNull();
    expect(dmyToIso('13/13/2030')).toBeNull();
    expect(isoToDmy('2030-01-15')).toBe('15/01/2030');
    expect(isoToDmy('')).toBe('');
  });
});
