import { expect, test, type Page } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

/** صورة PNG حقيقية بالمقاس المطلوب (من canvas في المتصفح) */
async function png(page: Page, w: number, h: number) {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const x = c.getContext('2d')!;
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, w, h);
      x.strokeStyle = '#000000';
      x.lineWidth = 6;
      x.strokeRect(3, 3, w - 6, h - 6);
      return c.toDataURL('image/png').split(',')[1];
    },
    [w, h],
  );
  return { name: `design-${w}x${h}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

// 50.7ب: تصميم من بره: صورة بنسبة الورقة ← مقاس غلط برسالة فيها المقاس ← SVG متسمي png مرفوض ← ورق مطبوع جاهز (الصورة للشاشة بس) ← ورق فاضي (بتتطبع) ← شيل الصورة
test('تصميم من بره: الستيكر والفاتورة بصورة، والمرفوض برسالة واضحة، والورق المطبوع جاهز', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('bg'), 'محل التصميم');
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');

  // الستيكر 40×30
  await d.getByTestId('tpl-doc').selectOption('sticker');
  const bg = d.getByTestId('tpl-bg');
  await expect(bg.getByTestId('tpl-bg-hint')).toContainText('40×30');
  // مقاس غلط (مربع): رسالة فيها المقاس المطلوب، ومفيش صورة
  await bg.getByTestId('tpl-bg-file').setInputFiles(await png(page, 400, 400));
  await expect(bg.getByTestId('tpl-bg-error')).toContainText('40×30');
  await expect(bg.getByTestId('tpl-bg-thumb')).toHaveCount(0);
  // SVG متسمي png: مرفوض من محتواه
  await bg.getByTestId('tpl-bg-file').setInputFiles({ name: 'evil.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
  await expect(bg.getByTestId('tpl-bg-error')).toContainText('PNG');
  // الصح: 400×300
  await bg.getByTestId('tpl-bg-file').setInputFiles(await png(page, 400, 300));
  await expect(bg.getByTestId('tpl-bg-thumb')).toBeVisible();
  await expect(bg.getByTestId('tpl-bg-error')).toHaveCount(0);
  await expect(bg.getByTestId('tpl-bg-blank')).toBeChecked();
  await bg.getByTestId('tpl-bg-preprinted').check();
  await expect(d.getByTestId('tpl-preview').getByTestId('print-bg')).toHaveAttribute('data-print', 'no');
  await page.screenshot({ path: `test-results/screens/${info.project.name}-bg-designer.png`, fullPage: true });
  await d.getByTestId('tpl-save').click();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();

  // الطباعة: الورق المطبوع جاهز = الصورة على الشاشة بس (مخفية في الطباعة)
  await page.goto('/#/print/sticker/sample?preview=0');
  await expect(page.getByTestId('print-bg')).toHaveAttribute('data-print', 'no');
  await expect(page.getByTestId('print-bg')).toHaveClass(/print:hidden/);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-bg')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  // الفاتورة A4 على ورق فاضي: الصورة بتتطبع
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await d.getByTestId('tpl-doc').selectOption('invoice');
  // من غير مقاس بطول ثابت: مفيش رفع صورة
  await expect(d.getByTestId('tpl-bg')).toHaveCount(0);
  await d.getByTestId('tpl-paper').selectOption('a4');
  await d.getByTestId('tpl-bg').getByTestId('tpl-bg-file').setInputFiles(await png(page, 420, 594));
  await expect(d.getByTestId('tpl-bg').getByTestId('tpl-bg-thumb')).toBeVisible();
  await expect(d.getByTestId('tpl-bg').getByTestId('tpl-bg-blank')).toBeChecked();
  await d.getByTestId('tpl-save').click();
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await page.goto('/#/print/invoice/sample?preview=1');
  await expect(page.getByTestId('print-bg')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-bg')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  // شيل الصورة من الستيكر والحفظ: الطباعة من غيرها
  await page.goto('/#/settings?tab=printers');
  await afterSplash(page);
  await d.getByTestId('tpl-doc').selectOption('sticker');
  await d.getByTestId('tpl-bg-remove').click();
  await expect(d.getByTestId('tpl-bg-thumb')).toHaveCount(0);
  // استنى الحفظ نفسه: رسالة "اتحفظ القالب" من الحفظ اللي فات ممكن تكون لسه ظاهرة (goto بالـ hash ما بيعيدش تحميل الصفحة)
  const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/print_templates') && r.request().method() !== 'GET');
  await d.getByTestId('tpl-save').click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByText('اتحفظ القالب').first()).toBeVisible();
  await page.goto('/#/print/sticker/sample?preview=0');
  await expect(page.getByTestId('sticker')).toBeVisible();
  await expect(page.getByTestId('print-bg')).toHaveCount(0);
});

// 0098: الأنواع التلاتة للتصميم المرفوع في الستيكر، كل واحد في المعاينة وفي صفحة الطباعة نفسها (شاشة وطباعة)
test('تصميم الستيكر: خلفية، وورق مطبوع جاهز، وتصميم كامل (الصورة لوحدها من غير بيانات ولا لوجو)', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  if (info.project.name.startsWith('mobile')) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('bg3'), 'محل التصميم الكامل');
  const d = page.getByTestId('print-designer');
  const open = async () => {
    await page.goto('/#/settings?tab=printers');
    await afterSplash(page);
    await d.getByTestId('tpl-doc').selectOption('sticker');
  };
  const save = async () => {
    const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/print_templates') && r.request().method() !== 'GET');
    await d.getByTestId('tpl-save').click();
    expect((await saved).ok()).toBe(true);
  };
  // صفحة الطباعة: الصورة بتتطبع ولا لأ، وكام حقل من التطبيق (على الشاشة وفي الطباعة)
  const printed = async (bgPrints: boolean, fields: boolean) => {
    await page.goto('/#/print/sticker/sample?preview=0');
    const s = page.getByTestId('sticker');
    await expect(s.getByTestId('print-bg')).toHaveAttribute('data-print', bgPrints ? 'yes' : 'no');
    await page.emulateMedia({ media: 'print' });
    await (bgPrints ? expect(s.getByTestId('print-bg')).toBeVisible() : expect(s.getByTestId('print-bg')).toBeHidden());
    if (fields) await expect(s.locator('[data-field]').first()).toBeVisible();
    else await expect(s.locator('[data-field]')).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' });
  };

  await open();
  const bg = d.getByTestId('tpl-bg');
  await bg.getByTestId('tpl-bg-file').setInputFiles(await png(page, 400, 300));
  await expect(bg.getByTestId('tpl-bg-thumb')).toBeVisible();
  // الأسامي التلاتة بالعربي، والافتراضي «خلفية»
  await expect(bg.getByRole('radiogroup')).toContainText('خلفية: الصورة بتتطبع، وفوقها بيانات التطبيق');
  await expect(bg.getByRole('radiogroup')).toContainText('ورق مطبوع جاهز');
  await expect(bg.getByRole('radiogroup')).toContainText('تصميم كامل: الصورة بتتطبع لوحدها');
  await expect(bg.getByTestId('tpl-bg-blank')).toBeChecked();
  await expect(bg.getByTestId('tpl-bg-full-warn')).toHaveCount(0);

  // 1) خلفية: الصورة والحقول
  await expect(d.getByTestId('tpl-preview').locator('[data-field]').first()).toBeVisible();
  await save();
  await printed(true, true);

  // 2) ورق مطبوع جاهز: الحقول بس في الطباعة
  await open();
  await d.getByTestId('tpl-bg-preprinted').check();
  await expect(d.getByTestId('tpl-preview').locator('[data-field]').first()).toBeVisible();
  await save();
  await printed(false, true);

  // 3) تصميم كامل: تحذير واضح، والمعاينة والطباعة الصورة لوحدها (ولا حقل ولا لوجو)
  await open();
  await d.getByTestId('tpl-bg-full').check();
  await expect(d.getByTestId('tpl-bg-full-warn')).toContainText('بيتطبع لوحده');
  await expect(d.getByTestId('tpl-preview').locator('[data-field]')).toHaveCount(0);
  // ومفيش مربعات حقول تتسحب فوق التصميم
  await expect(d.getByTestId('tpl-box')).toHaveCount(0);
  await d.getByTestId('tpl-bg-full-warn').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-bg-full-designer.png` });
  await save();
  await printed(true, false);
  await expect(page.getByTestId('sticker').locator('[data-field="logo"]')).toHaveCount(0);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-bg-full-print.png` });

  // والرجوع لـ «خلفية» بيرجّع الحقول زي ما كانت (ما اتمسحتش)
  await open();
  await expect(d.getByTestId('tpl-bg-full')).toBeChecked();
  await d.getByTestId('tpl-bg-blank').check();
  await expect(d.getByTestId('tpl-preview').locator('[data-field]').first()).toBeVisible();
  await expect(d.getByTestId('tpl-box').first()).toBeVisible();
});
