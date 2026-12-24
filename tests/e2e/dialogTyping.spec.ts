import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { build, type Rollup } from 'vite';

let code = '';
test.beforeAll(async () => {
  const out = (await build({
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, rollupOptions: { input: fileURLToPath(new URL('./fixtures/dialogTyping.tsx', import.meta.url)), output: { format: 'iife' } } },
  })) as Rollup.RollupOutput;
  code = out.output[0].code;
});
test.beforeEach(async ({ page }) => {
  await page.route('http://dialog.test/**', (r) => (r.request().url().endsWith('.js') ? r.fulfill({ contentType: 'text/javascript', body: code }) : r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<div id="root"></div><script src="/a.js"></script>' })));
  await page.goto('http://dialog.test/');
});

// اللي بيتكتب في أي نافذة كان بيضيع لو الشاشة اللي وراها اتحدّثت في نفس اللحظة
test('النافذة المشتركة: الكتابة ما بتضيعش مع تحديث في نفس اللحظة، وبتسأل قبل القفل', async ({ page }) => {
  const amount = page.getByLabel('amount');
  await amount.pressSequentially('1500');
  await expect(amount).toHaveValue('1500');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dialog-unsaved')).toBeVisible();
});

test('النافذة المشتركة: خانة بتتحفظ لوحدها ما بتخليهاش تسأل', async ({ page }) => {
  await page.getByLabel('autosaved').pressSequentially('x');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
