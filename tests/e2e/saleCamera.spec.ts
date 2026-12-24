import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { ean13Bits, ean13Check } from '../../src/lib/barcode';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const CODE = `622123456789${ean13Check('622123456789')}`;
const NAME = 'شاحن سريع بالكاميرا';

type Cam = { fail: string; blank: boolean; tracks: MediaStreamTrack[]; formats: string[] };
type CamWindow = Window & { __cam: Cam };

/** كاميرا وهمية: بتعرض باركود EAN-13 حقيقي مرسوم، أو بترمي الخطأ المطلوب */
async function stubCamera(page: Page, native: boolean) {
  await page.addInitScript(
    ([bits, code, useNative]) => {
      const cam: Cam = { fail: '', blank: false, tracks: [], formats: [] };
      (window as unknown as CamWindow).__cam = cam;
      const md = navigator.mediaDevices;
      md.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'x', groupId: '', label: '' } as MediaDeviceInfo];
      md.getUserMedia = async () => {
        if (cam.fail) throw new DOMException('', cam.fail);
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 720;
        const g = c.getContext('2d')!;
        const draw = () => {
          g.fillStyle = '#fff';
          g.fillRect(0, 0, 1280, 720);
          g.fillStyle = '#000';
          if (!cam.blank) [...bits].forEach((b, i) => b === '1' && g.fillRect(355 + i * 6, 220, 6, 280));
        };
        draw();
        setInterval(draw, 50);
        const s = c.captureStream(20);
        cam.tracks.push(...s.getTracks());
        return s;
      };
      const w = window as unknown as { BarcodeDetector?: unknown };
      delete w.BarcodeDetector;
      if (useNative)
        w.BarcodeDetector = class {
          static getSupportedFormats = async () => ['ean_13', 'ean_8', 'code_128', 'qr_code'];
          constructor(o: { formats: string[] }) {
            cam.formats = o.formats;
          }
          detect = async () => [{ rawValue: code }];
        };
    },
    [ean13Bits(CODE), CODE, native] as const,
  );
}

const cam = (page: Page, p: Partial<Cam>) => page.evaluate((x) => void Object.assign((window as unknown as CamWindow).__cam, x), p);
const cameraOff = (page: Page) => page.evaluate(() => (window as unknown as CamWindow).__cam.tracks.every((t) => t.readyState === 'ended'));

async function openSale(page: Page) {
  const email = uniq('sale-cam');
  await registerShop(page, email, 'محل الكاميرا');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { id: uid } = (await db.query(`select id from profiles where email = $1`, [email])).rows[0];
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    await db.query(`insert into items(id, shop_id, kind, name, barcode, sale_price) values ($1, gen_random_uuid(), 'accessory', $2, $3, 45000)`, [randomUUID(), NAME, CODE]);
    await db.query('commit');
  } finally {
    await db.end();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/inventory');
  await afterSplash(page);
  await expect(page.getByTestId('item-row').filter({ hasText: NAME })).toHaveCount(1);
  await page.getByTestId('op-sale').click();
  const sale = page.getByRole('dialog', { name: 'بيع', exact: true });
  return { sale, field: sale.getByLabel('باركود', { exact: true }), button: sale.getByTestId('barcode-camera'), overlay: page.getByTestId('scanner') };
}

test('البيع بالكاميرا (المكتبة المدمجة، من غير نت): الباركود بينزل في الخانة والصنف بيتضاف، والكاميرا بتقفل', async ({ page, context, isMobile }, info) => {
  test.setTimeout(180_000);
  await stubCamera(page, false);
  await prefs(page, info);
  const { sale, field, button, overlay } = await openSale(page);
  // النسخة النهائية: المكتبة لازم تيجي من ملفات البرنامج المتخزنة على الجهاز
  if (process.env.E2E_PROD) {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
  }
  await button.click();
  await expect(field).toHaveValue(CODE, { timeout: 20_000 });
  await expect(overlay).toHaveCount(0);
  await expect(sale.getByTestId('line-item')).toHaveValue(NAME);
  await expect(sale.getByTestId('line').getByLabel('سعر البيع')).toHaveValue('450');
  await expect(sale.getByTestId('line').getByLabel('الكمية')).toHaveValue('1');
  expect(await cameraOff(page)).toBe(true);

  // نفس البحث بتاع Enter: نفس الصنف تاني بيزود الكمية
  await button.click();
  await expect(sale.getByTestId('line').getByLabel('الكمية')).toHaveValue('2', { timeout: 20_000 });

  // قارئ الباركود (USB) بيكمّل بعد الكاميرا: على الكمبيوتر التركيز في الخانة، وعلى الموبايل على الزرار (الكيبورد ما يفتحش)
  if (isMobile) await expect(button).toBeFocused();
  else {
    await expect(field).toBeFocused();
    await page.keyboard.type(CODE);
    await page.keyboard.press('Enter');
    await expect(sale.getByTestId('line').getByLabel('الكمية')).toHaveValue('3');
  }

  // قفل النافذة قبل ما يقرا حاجة: الكاميرا بتقف
  await cam(page, { blank: true });
  await button.click();
  await expect(overlay.locator('video')).toBeVisible();
  await expect.poll(() => cameraOff(page)).toBe(false);
  // بـ × مش Escape: الروبوت بيدوس Escape في نفس لحظة الفتح، قبل ما Radix يسجّل النافذة فوق
  await page.getByRole('dialog', { name: 'مسح باركود' }).getByRole('button', { name: 'إغلاق' }).click();
  await expect(overlay).toHaveCount(0);
  await expect.poll(() => cameraOff(page)).toBe(true);
  await expect(sale).toBeVisible();
});

test('البيع بالكاميرا: قارئ المتصفح نفسه بالأنواع المطلوبة، ورسايل الرفض ومفيش كاميرا ومتصفح مش بيدعم، والكتابة شغالة', async ({ page }, info) => {
  test.setTimeout(180_000);
  await stubCamera(page, true);
  await prefs(page, info);
  const { sale, field, button, overlay } = await openSale(page);
  for (const [fail, msg] of [
    ['NotAllowedError', 'الكاميرا مرفوضة'],
    ['NotFoundError', 'مفيش كاميرا'],
    ['NotReadableError', 'الكاميرا مش بتفتح'],
  ]) {
    await cam(page, { fail });
    await button.click();
    await expect(overlay.getByText(msg)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
  }
  await cam(page, { fail: '' });
  await button.click();
  await expect(field).toHaveValue(CODE);
  await expect(sale.getByTestId('line').getByLabel('الكمية')).toHaveValue('1');
  // اللي اتقرا بالكاميرا بس: القفل بيسأل الأول، والبيع اللي بعده بيبدأ بخانة فاضية
  await page.keyboard.press('Escape');
  await expect(sale.getByTestId('dialog-unsaved-stay')).toBeVisible();
  await sale.getByTestId('dialog-unsaved-stay').click();
  await sale.getByRole('button', { name: 'إلغاء' }).click();
  await expect(sale).toHaveCount(0);
  await page.getByTestId('op-sale').click();
  await expect(field).toHaveValue('');
  await button.click();
  await expect(field).toHaveValue(CODE);
  expect(await page.evaluate(() => (window as unknown as CamWindow).__cam.formats)).toEqual(expect.arrayContaining(['ean_13', 'ean_8', 'code_128', 'qr_code']));

  await page.evaluate(() => Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: undefined }));
  await button.click();
  await expect(overlay.getByText('المتصفح ده')).toBeVisible();
  await page.getByRole('dialog', { name: 'مسح باركود' }).getByRole('button', { name: 'إغلاق' }).click();
  // الكتابة بالإيد لسه شغالة
  await field.fill(CODE);
  await field.press('Enter');
  await expect(sale.getByTestId('line').getByLabel('الكمية')).toHaveValue('2');
});
