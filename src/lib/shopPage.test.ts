import { describe, expect, it } from 'vitest';
import { readShopPage, shopPageProblem } from './shopPage';

describe('رابط صفحة المحل (QR استيكر التسليم)', () => {
  it('فيسبوك وواتساب بـ https بس', () => {
    for (const ok of ['https://www.facebook.com/myshop', 'https://m.facebook.com/myshop', 'https://fb.me/myshop', 'https://wa.me/201012345678', 'https://api.whatsapp.com/send?phone=201012345678', 'https://chat.whatsapp.com/AbC'])
      expect(shopPageProblem(ok), ok).toBeNull();
  });
  it('من غير https، أو موقع تاني، أو مش رابط: مرفوض', () => {
    expect(shopPageProblem('http://facebook.com/x')).toBe('https');
    expect(shopPageProblem('https://evil.com/facebook.com')).toBe('host');
    expect(shopPageProblem('https://facebook.com.evil.com/x')).toBe('host');
    expect(shopPageProblem('javascript:alert(1)')).toBe('https');
    expect(shopPageProblem('facebook.com/x')).toBe('invalid');
    expect(shopPageProblem('https://user:pw@facebook.com/x')).toBe('invalid');
  });
  it('المحفوظ: السليم بس بيتقري، والفاضي أو الغلط = من غير QR', () => {
    expect(readShopPage({ shop_page: ' https://wa.me/201012345678 ' })).toBe('https://wa.me/201012345678');
    // الشكل المظبوط: حروف السطر الجديد جوه الرابط بتتشال زي ما المتصفح بيفحصه
    expect(readShopPage({ shop_page: 'https://www.face\nbook.com/x' })).toBe('https://www.facebook.com/x');
    expect(readShopPage({ shop_page: 'http://wa.me/1' })).toBeNull();
    expect(readShopPage({ shop_page: '' })).toBeNull();
    expect(readShopPage(null)).toBeNull();
  });
});
