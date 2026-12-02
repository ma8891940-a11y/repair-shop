import { expect, test, type Locator, type Page } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

const PX = 96 / 25.4;
/** سحب بالـ pointer (ماوس، وعلى الموبايل نفس الأحداث) بالمللي على المعاينة المتكبّرة */
async function drag(page: Page, el: Locator, dxMm: number, dyMm: number, zoom: number) {
  const b = (await el.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dxMm * PX * zoom, y + dyMm * PX * zoom, { steps: 8 });
  await page.mouse.up();
}

// 50.10ج: التعديل على المعاينة: تكبير من الركن ← تحريك ولزق في حافة حقل تاني ← تراجع لكل خطوة ← الأسهم ← الشريط ← الحفظ والطباعة بالمكان الجديد
test('السحب والتكبير على معاينة الستيكر، واللزق، والتراجع، والكيبورد، والطباعة', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('drag'), 'محل السحب');
  await page.goto('/#/settings?tab=printers&doc=sticker');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');
  await d.getByTestId('tpl-advanced').click();
  const xIn = d.getByLabel('من الشمال (مم) اسم العميل');
  const wIn = d.getByLabel('العرض اسم العميل');
  await expect(xIn).toHaveValue('1.2');
  await expect(wIn).toHaveValue('37.6');
  // الشكل الافتراضي: مفيش حقول فوق بعض ولا حقول صغيرة
  await expect(d.getByTestId('tpl-overlap')).toHaveCount(0);
  await expect(d.getByTestId('tpl-small')).toHaveCount(0);
  const box = d.locator('[data-testid=tpl-box][data-key=customer]');

  // ضغطة واحدة على اسم حقل في القايمة بتختاره في المعاينة (أول حقل، مش العميل)
  const row = d.getByTestId('tpl-field').first();
  const firstKey = (await row.getAttribute('data-key'))!;
  expect(firstKey).not.toBe('customer');
  await row.getByTestId('tpl-field-pick').click();
  await expect(d.locator(`[data-testid=tpl-box][data-key=${firstKey}]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveAttribute('data-selected', 'true');
  await expect(d.getByTestId('tpl-toolbar')).toBeVisible();
  // مسح الحقل المختار من سطره: مفيش حقل تاني بيتختار مكانه، والتراجع بيرجّعه
  await row.getByTestId('tpl-field-remove').click();
  await expect(d.getByTestId('tpl-toolbar')).toHaveCount(0);
  await expect(d.locator('[data-testid=tpl-field][data-selected]')).toHaveCount(0);
  await d.getByTestId('tpl-undo').click();
  await expect(d.getByTestId('tpl-field').first()).toHaveAttribute('data-key', firstKey);

  // اختيار بالدوسة (ضغطة واحدة): المقابض والشريط بيظهروا، ومن غير خطوة تراجع
  await box.click();
  await expect(box).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByTestId('tpl-toolbar')).toContainText('اسم العميل');
  await expect(d.locator('[data-testid=tpl-field][data-key=customer]')).toHaveAttribute('data-selected', 'true');
  await expect(d.getByTestId('tpl-undo')).toBeDisabled();

  // تكبير من الركن الشمال فوق: 15 مللي يمين = الشمال بيتحرك والعرض بيقل
  await drag(page, box.getByTestId('tpl-handle-nw'), 15, 0, 2);
  const x1 = Number(await xIn.inputValue());
  expect(Math.abs(x1 - 16.2)).toBeLessThanOrEqual(0.2);
  expect(Math.abs(Number(await wIn.inputValue()) - (38.8 - x1))).toBeLessThanOrEqual(0.1);

  // تحريك لقرب شمال الحقول التانية (1.2): بيلزق بالظبط
  await drag(page, box, -(x1 - 1.6), 0, 2);
  await expect(xIn).toHaveValue('1.2');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-drag.png`, fullPage: false });

  // تراجع لكل خطوة: التحريك ← التكبير ← الأول
  await d.getByTestId('tpl-undo').click();
  await expect(xIn).toHaveValue(String(x1));
  await d.getByTestId('tpl-undo').click();
  await expect(xIn).toHaveValue('1.2');
  await expect(wIn).toHaveValue('37.6');

  // الكيبورد: سهم يمين = نص مللي
  await box.focus();
  await page.keyboard.press('ArrowRight');
  await expect(xIn).toHaveValue('1.7');
  // الشريط: كبّر الخط وعريض
  await d.getByTestId('tpl-toolbar-bigger').click();
  await expect(d.locator('[data-testid=tpl-field][data-key=customer]')).toContainText('10');
  // حقل جديد فوق حقل موجود: تحذير بالاسمين وإطار أحمر، والتراجع بيشيله
  await d.getByTestId('tpl-add-field').selectOption('text');
  await d.getByTestId('tpl-add-field-go').click();
  await expect(d.getByTestId('tpl-overlap')).toContainText('نص حر');
  await expect(d.locator('[data-testid=tpl-box][data-overlap]').first()).toBeVisible();
  await d.getByTestId('tpl-undo').click();
  await expect(d.getByTestId('tpl-overlap')).toHaveCount(0);
  // الخط اتكبّر (11pt) في خانة على مقاس 10pt: تحذير إن الكلام هيتقص (مش منع)
  await expect(d.getByTestId('tpl-small')).toContainText('أقصر من سطر');
  // خط أصغر من 6pt: تحذير تاني باسم الحقل، والتراجع بيرجّع زي ما كان
  const cust = d.locator('[data-testid=tpl-field][data-key=customer]');
  // بشريط الحقل المختار (العميل): في الموبايل الشريط الثابت فوق بيغطي زرار السطر لما الصفحة تتمرر له
  await d.locator('[data-testid=tpl-box][data-key=customer]').click();
  await expect(d.getByTestId('tpl-toolbar')).toContainText('اسم العميل');
  for (let k = 0; k < 5; k++) await d.getByTestId('tpl-toolbar-smaller').click();
  await expect(cust).toContainText('5');
  await expect(d.getByTestId('tpl-small')).toContainText('اسم العميل');
  await expect(d.getByTestId('tpl-small')).toContainText('أصغر من 6pt');
  for (let k = 0; k < 5; k++) await d.getByTestId('tpl-undo').click();
  await expect(cust).toContainText('10');
  await expect(d.getByTestId('tpl-small')).toContainText('أقصر من سطر');

  // من غير تمرير جانبي، والحفظ والطباعة بالمكان الجديد
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await d.getByTestId('tpl-save').click();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await page.goto('/#/print/sticker/sample?preview=1');
  const c = page.getByTestId('sticker').locator('[data-field=customer]');
  await expect(c).toHaveText('أحمد محمود');
  expect(await c.evaluate((e) => [(e as HTMLElement).style.left, (e as HTMLElement).style.fontSize])).toEqual(['1.7mm', '10pt']);
});
