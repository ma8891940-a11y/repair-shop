import { describe, expect, it } from 'vitest';
import { safeAnswer } from './aiSafe';

const N = 'NOTICE';

describe('فلتر رد المساعد: من غير أوامر ولا كود ولا SQL (WORKBOARD R2)', () => {
  it('كتلة كود بتتشال وبيتحط مكانها السطر المؤدب مرة واحدة', () => {
    const r = safeAnswer('افحص الشاحن.\n```bash\nnpx supabase login\nnpx supabase functions deploy assistant\n```\nبعدها جرّب.', N);
    expect(r).toBe('افحص الشاحن.\n\nNOTICE\n\nبعدها جرّب.');
    expect(r).not.toMatch(/npx|supabase/);
  });
  it('~~~ زي ```، والكتلة من غير لغة كمان', () => {
    expect(safeAnswer('~~~\nselect * from devices;\n~~~', N)).toBe(N);
    expect(safeAnswer('```\nrm -rf /\n```', N)).toBe(N);
  });
  it('كتلة JSON بتتفك (الردود المنظمة): ```json أو jsonc أو من غير لغة، والجوه زي ما هو', () => {
    expect(safeAnswer('```json\n{"price": 500}\n```', N)).toBe('{"price": 500}');
    expect(safeAnswer('```\n{"price": 500}\n```', N)).toBe('{"price": 500}');
    expect(safeAnswer('```jsonc\n[{"name": "شاشة"}]\n```', N)).toBe('[{"name": "شاشة"}]');
    // JSON متنسق فيه كلام زي "terminal" أو "update x set" جوه القيم: ما يتلمسش
    const j = '{\n  "note": "update the battery terminal",\n  "why": "select * from x"\n}';
    expect(safeAnswer(j, N)).toBe(j);
  });
  it('سطر أمر أو SQL أو "افتح Terminal" بره الكتل بيتشال، والمتكرر ورا بعض سطر واحد', () => {
    const r = safeAnswer('1) افتح Terminal جوه فولدر المشروع\n$ npm run build\ngit push\n2) غيّر الشاشة', N);
    expect(r).toBe('NOTICE\n2) غيّر الشاشة');
    expect(safeAnswer('UPDATE devices SET status = 1', N)).toBe(N);
    expect(safeAnswer('adb reboot bootloader', N)).toBe(N);
  });
  it('`كود` جوه الكلام: الأمر يتشال، والكلمة العادية تفضل من غير العلامات', () => {
    expect(safeAnswer('اكتب `npx supabase login` وبعدها كمّل', N)).toBe('اكتب NOTICE وبعدها كمّل');
    expect(safeAnswer('غالبًا `PMIC` أو `Flex` الشحن', N)).toBe('غالبًا PMIC أو Flex الشحن');
  });
  it('الكلام العادي للفني زي ما هو (من غير ما يتلخبط)', () => {
    const t = '1) الأسباب: سوكت الشحن أو IC الشحن.\n2) افحص الـ Back shell والفلاتة.\nSet the multimeter to 20V. Select the right tip from the kit.';
    expect(safeAnswer(t, N)).toBe(t);
    expect(safeAnswer('Select the right tip from the kit.', N)).toBe('Select the right tip from the kit.');
    // طرف البطارية/الشاحن وماكينة الفيزا كلام عادي، والسعر بالدولار مش أمر
    expect(safeAnswer('Clean the battery terminal and the charging terminal.', N)).toBe('Clean the battery terminal and the charging terminal.');
    expect(safeAnswer('$50 for the screen, $20 for the battery', N)).toBe('$50 for the screen, $20 for the battery');
    expect(safeAnswer('Open a terminal and type the command', N)).toBe(N);
    expect(safeAnswer('$ sudo reboot', N)).toBe(N);
    expect(safeAnswer('select id, status from devices where 1=1', N)).toBe(N);
  });
});
