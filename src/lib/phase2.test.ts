import { describe, expect, it } from 'vitest';
import ar from '../i18n/ar.json';
import en from '../i18n/en.json';
import { fillTemplate, trackingUrl, waLink } from './messages';
import { checkSummary, compareChecks } from './checks';
import { inWarranty, overdueReady, suggestCategory } from './customers';

describe('قوالب واتساب', () => {
  it('بيملا المتغيرات ويشيل اللي مش موجود', () => {
    expect(fillTemplate('أهلًا {name}، جهازك {device} ({order}) {unknown}', { name: 'منى', device: 'iPhone 13', order: '2026-0004' })).toBe('أهلًا منى، جهازك iPhone 13 (2026-0004)');
    expect(fillTemplate('{name}', {})).toBe('');
  });
  it('من غير مدة متوقعة: جملة المدة كلها بتتشال (الافتراضي بالعربي والإنجليزي)، وبمدة بتفضل زي ما هي', () => {
    const v = { name: 'منى', device: 'iPhone 13', order: '2026-0004', link: 'https://x.app/#/t/abc', shop: 'محل' };
    expect(fillTemplate(ar.wa.defaults.received, { ...v, eta: '' })).toBe('أهلًا منى، استلمنا جهازك iPhone 13 برقم طلب 2026-0004. تقدر تتابعه من هنا:\nhttps://x.app/#/t/abc\nمحل');
    expect(fillTemplate(en.wa.defaults.received, { ...v, eta: '' })).toBe('Hi منى, we received your iPhone 13, order 2026-0004. Track it here:\nhttps://x.app/#/t/abc\nمحل');
    expect(fillTemplate(ar.wa.defaults.received, { ...v, eta: 'ساعتين' })).toContain('2026-0004. المدة المتوقعة: ساعتين. تقدر');
    expect(fillTemplate(en.wa.defaults.received, { ...v, eta: '2 hours' })).toContain('2026-0004. Expected time: 2 hours. Track');
  });
  it('من غير مدة، قالب المحل: السطر لوحده، والجملة في الأول والآخر، ومن غير ما نشيل رابط أو اسم معاها', () => {
    expect(fillTemplate('أهلًا {name}\nالمدة: {eta}\n{shop}', { name: 'منى', shop: 'محل' })).toBe('أهلًا منى\nمحل');
    expect(fillTemplate('هيخلص خلال {eta}! جهازك عندنا.', {})).toBe('جهازك عندنا.');
    expect(fillTemplate('سعره 1.5 ألف. جاهز خلال {eta}؟', {})).toBe('سعره 1.5 ألف.');
    // جملة واحدة فيها متغيرات تانية: جزء المدة بس
    expect(fillTemplate('جهازك {device} عندنا، المدة {eta}، تابعه من {link}', { device: 'A35', link: 'L' })).toBe('جهازك A35 عندنا، تابعه من\nL');
    expect(fillTemplate('جهازك {device} عندنا، والمدة {eta}.', { device: 'A35' })).toBe('جهازك A35 عندنا.');
    // المدة ومتغير تاني في نفس الجزء: الجزء كله بيتشال
    expect(fillTemplate('أهلًا {name}. جهازك {device} هيخلص خلال {eta}.', { device: 'A35', name: 'منى' })).toBe('أهلًا منى.');
    expect(fillTemplate('استلمنا {device}، ورقمه {order} والمدة {eta}، تابعه: {link}', { device: 'A35', order: '7', link: 'L' })).toBe('استلمنا A35، تابعه:\nL');
    // الرابط ما بيتشالش أبدًا، والأقواس الفاضية ما بتفضلش
    expect(fillTemplate('تابعه ({eta}) من {link}', { link: 'L' })).toBe('تابعه من\nL');
    // القالب كله جملة واحدة فيها المدة: ما نبعتش رسالة فاضية
    expect(fillTemplate('جهازك {device} هيخلص خلال {eta}.', { device: 'A35' })).toBe('جهازك A35 هيخلص خلال.');
    // سطور ويندوز
    expect(fillTemplate('أهلًا {name}. المدة: {eta}. تابعه {link}\r\n{shop}', { name: 'منى', link: 'L', shop: 'محل' })).toBe('أهلًا منى. تابعه\nL\nمحل');
  });
  it('من غير تكلفة: سطر التكلفة بيختفي، ولو معاه كلام تاني الكلام بيفضل، وبتكلفة زي ما هو', () => {
    const v = { name: 'منى', device: 'A35', link: 'L', shop: 'محل' };
    const line = 'أهلًا {name}\nالتكلفة: {cost}\n{shop}';
    expect(fillTemplate(line, { ...v, cost: '' })).toBe('أهلًا منى\nمحل');
    expect(fillTemplate(line, v)).toBe('أهلًا منى\nمحل');
    expect(fillTemplate(line, { ...v, cost: '300 ج.م' })).toBe('أهلًا منى\nالتكلفة: 300 ج.م\nمحل');
    // كلام تاني في نفس السطر: جملة أو جزء التكلفة بس
    expect(fillTemplate('جهازك جاهز. التكلفة: {cost}. مستنيينك', { cost: '' })).toBe('جهازك جاهز. مستنيينك');
    expect(fillTemplate('التكلفة: {cost}، شكرًا لثقتك', { cost: '' })).toBe('شكرًا لثقتك');
    expect(fillTemplate('جهازك {device} جاهز، والتكلفة {cost}.', { device: 'A35', cost: '' })).toBe('جهازك A35 جاهز.');
    // الفصل بشرطة: اللي جنب التكلفة بيفضل
    expect(fillTemplate('التكلفة: {cost} - المتبقي: {balance}', { cost: '', balance: '50' })).toBe('المتبقي: 50');
    expect(fillTemplate('طلب {order} - التكلفة: {cost}', { cost: '', order: '2026-0004' })).toBe('طلب 2026-0004');
    // القالب الافتراضي لطلب الموافقة، ومن غير تكلفة ومدة سوا
    expect(fillTemplate(ar.wa.defaults.approval, { ...v, cost: '' })).toBe('أهلًا منى. توافق؟ رد علينا أو وافق من هنا:\nL');
    expect(fillTemplate(en.wa.defaults.approval, { ...v, cost: '' })).toBe('Hi منى. Do you approve? Reply or approve here:\nL');
    expect(fillTemplate('أهلًا {name}\nالتكلفة: {cost}، المدة: {eta}\n{shop}', { ...v, cost: '', eta: '' })).toBe('أهلًا منى\nمحل');
    // القالب كله تكلفة: ما نبعتش رسالة فاضية
    expect(fillTemplate('التكلفة: {cost}', { cost: '' })).toBe('التكلفة:');
  });
  it('رابط wa.me بالصيغة الدولية والرسالة متشفرة', () => {
    expect(waLink('٠١٠١٢٣٤٥٦٧٨', 'جهازك جاهز & شكرًا')).toBe(`https://wa.me/201012345678?text=${encodeURIComponent('جهازك جاهز & شكرًا')}`);
    expect(waLink('123', 'x')).toBeNull();
  });
  it('رابط التتبع', () => {
    expect(trackingUrl('https://shop.app/index.html#/devices/1', 'abc')).toBe('https://shop.app/index.html/#/t/abc');
    expect(trackingUrl('http://localhost:5173/', 'abc')).toBe('http://localhost:5173/#/t/abc');
  });
});

describe('الفحص السريع', () => {
  it('بيمسك اللي كان شغال وباظ، واللي اتصلح', () => {
    const d = compareChecks({ wifi: 'ok', mic: 'fail', camera_x: 'ok' } as never, { wifi: 'fail', mic: 'ok' });
    expect(d.find((x) => x.item === 'wifi')).toMatchObject({ regressed: true, fixed: false });
    expect(d.find((x) => x.item === 'mic')).toMatchObject({ regressed: false, fixed: true });
    expect(d).toHaveLength(10);
  });
  it('الملخص', () => {
    expect(checkSummary({ wifi: 'ok', mic: 'fail', network: 'na' })).toEqual({ ok: 1, fail: 1, na: 1, total: 10 });
    expect(checkSummary(null)).toEqual({ ok: 0, fail: 0, na: 0, total: 10 });
  });
});

describe('تصنيف العملاء والضمان', () => {
  it('اقتراح التصنيف', () => {
    expect(suggestCategory({ devices: 1, spentMinor: 0 })).toBe('new');
    expect(suggestCategory({ devices: 2, spentMinor: 0 })).toBe('regular');
    expect(suggestCategory({ devices: 6, spentMinor: 0 })).toBe('vip');
    expect(suggestCategory({ devices: 1, spentMinor: 500_000 })).toBe('vip');
    expect(suggestCategory({ devices: 9, spentMinor: 9_000_000, overdueDays: 20 })).toBe('late');
  });
  it('الضمان', () => {
    const now = new Date('2026-11-06T12:00:00Z');
    expect(inWarranty('2026-11-07T00:00:00Z', now)).toBe(true);
    expect(inWarranty('2026-11-05T00:00:00Z', now)).toBe(false);
    expect(inWarranty(null, now)).toBe(false);
  });
});

describe('متابعة الأجهزة الجاهزة', () => {
  const now = new Date('2026-03-20T10:00:00Z');
  const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  it('بيطلع الجاهز من 10 أيام أو أكتر بس، والأقدم الأول', () => {
    const devices = [
      { id: 'a', status: 'ready' },
      { id: 'b', status: 'ready' },
      { id: 'c', status: 'ready' },
      { id: 'd', status: 'delivered' },
    ];
    const events = [
      { device_id: 'a', new_status: 'ready', created_at: ago(10) },
      { device_id: 'b', new_status: 'ready', created_at: ago(9.9) },
      { device_id: 'c', new_status: 'ready', created_at: ago(25) },
      { device_id: 'd', new_status: 'ready', created_at: ago(40) },
    ];
    const r = overdueReady(devices, events, now);
    expect(r.map((x) => x.id)).toEqual(['c', 'a']);
    expect(r[0].days).toBe(25);
  });
  it('لو الجهاز رجع للصيانة وجهز تاني، العدّ من آخر مرة', () => {
    const r = overdueReady(
      [{ id: 'a', status: 'ready' }],
      [
        { device_id: 'a', new_status: 'ready', created_at: ago(30) },
        { device_id: 'a', new_status: 'in_repair', created_at: ago(29) },
        { device_id: 'a', new_status: 'ready', created_at: ago(3) },
      ],
      now,
    );
    expect(r).toEqual([]);
  });
  it('من غير أحداث أو قائمة فاضية', () => {
    expect(overdueReady([{ id: 'x', status: 'ready' }], [], now)).toEqual([]);
    expect(overdueReady([], [], now)).toEqual([]);
  });
});
