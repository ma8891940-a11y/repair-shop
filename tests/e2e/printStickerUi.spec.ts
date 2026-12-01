import { expect, test } from '@playwright/test';
import { afterSplash, prefs, registerShop, uniq } from './helpers';

// 50.10ب: مصمم الستيكر: المعاينة بالمقاس الحقيقي، وثابتة فوق في الموبايل، وأزرار اللمس 40px، ومن غير تمرير جانبي، والأرقام في "متقدم"
test('مصمم الستيكر على الموبايل والكمبيوتر: المعاينة بالمقاس وثابتة، واللمس، والأرقام في متقدم', async ({ page }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  const mobile = info.project.name.startsWith('mobile');
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });
  await registerShop(page, uniq('stickerui'), 'محل الواجهة');
  await page.goto('/#/settings?tab=printers&doc=sticker');
  await afterSplash(page);
  const d = page.getByTestId('print-designer');
  await expect(d.getByTestId('tpl-doc')).toHaveValue('sticker');
  const pv = d.getByTestId('tpl-preview').getByTestId('sticker-preview');
  await expect(pv.locator('[data-field=customer]')).toHaveText('أحمد محمود');
  // ستيكر صغير بيفتح على ×2 (اللمس)، و×1 = المقاس الحقيقي 40×30 مم
  await expect(d.getByTestId('tpl-zoom-2')).toHaveAttribute('aria-pressed', 'true');
  await d.getByTestId('tpl-zoom-1').click();
  const box = (await pv.boundingBox())!;
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([Math.round((40 * 96) / 25.4), Math.round((30 * 96) / 25.4)]);

  // الأرقام مستخبية لحد "متقدم"
  await expect(d.getByTestId('tpl-field-advanced')).toHaveCount(0);
  // أزرار الحقل 40px على الأقل
  const row = d.locator('[data-testid=tpl-field][data-key=customer]');
  for (const b of await row.getByRole('button').all()) {
    const r = (await b.boundingBox())!;
    expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(39.5);
  }
  // كبّر الخط: 10 ← 11
  await row.getByTestId('tpl-pt-up').click();
  await expect(row).toContainText('11');
  expect(await pv.locator('[data-field=customer]').evaluate((e) => (e as HTMLElement).style.fontSize)).toBe('11pt');

  // من غير تمرير جانبي
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  if (mobile) {
    // الموبايل: بعد ما ننزل لآخر الحقول، المعاينة لسه باينة فوق
    await d.getByTestId('tpl-save').scrollIntoViewIfNeeded();
    const top = (await pv.boundingBox())!;
    expect(top.y).toBeGreaterThanOrEqual(0);
    expect(top.y + top.height).toBeLessThan(844 / 2);
    // اللي ثابت فوق (بالتكبير ×2 وشريط الحقل المختار) أقل من نص الشاشة، عشان الحقول تحته تتلمس
    await d.getByTestId('tpl-zoom-2').click();
    await d.locator('[data-testid=tpl-box][data-key=customer]').click();
    await expect(d.getByTestId('tpl-toolbar')).toBeVisible();
    expect((await d.getByTestId('tpl-preview-wrap').boundingBox())!.height).toBeLessThan(844 / 2);
    // Escape بيقفل الاختيار (والشريط)
    await page.keyboard.press('Escape');
    await expect(d.getByTestId('tpl-toolbar')).toHaveCount(0);
  }
  await page.screenshot({ path: `test-results/screens/${info.project.name}-sticker-ui.png`, fullPage: false });

  // "ضيف حقل" (66): على الكمبيوتر قايمة التطبيق (Esc بيقفل من غير اختيار، والضغط بيختار)، وعلى الموبايل قايمة الموبايل نفسها
  const add = d.getByTestId('tpl-add-field');
  if (mobile) {
    await expect(page.getByTestId('tpl-add-field-menu')).toHaveCount(0);
    await add.selectOption('text');
  } else {
    const addMenu = page.getByTestId('tpl-add-field-menu');
    await add.scrollIntoViewIfNeeded();
    await add.locator('..').click();
    await expect(addMenu.getByRole('menuitemradio', { name: 'نص حر' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(addMenu).toBeHidden();
    await expect(add).toHaveValue('');
    await add.locator('..').click();
    await addMenu.getByRole('menuitemradio', { name: 'نص حر' }).click();
  }
  await expect(add).toHaveValue('text');
  await expect(d.getByTestId('tpl-add-field-go')).toBeEnabled();

  await d.getByTestId('tpl-advanced').click();
  await expect(d.getByTestId('tpl-field-advanced').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
