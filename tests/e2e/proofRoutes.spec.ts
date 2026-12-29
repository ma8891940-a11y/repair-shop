import { expect, test, type Page, type TestInfo } from '@playwright/test';
import pg from 'pg';
import { afterSplash, draw, noHorizontalScroll, prefs, registerShop, signByPhone, signOpen, signTyped, uniq } from './helpers';

// تلات طرق لإثبات العميل في الاستلام والتسليم (0106 و0107): الاسم، والتوقيع على شاشة المحل، والتوقيع من موبايل العميل
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';
async function sql<T = Record<string, unknown>>(q: string, args: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    return (await db.query(q, args)).rows as T[];
  } finally {
    await db.end();
  }
}
const proof = async (id: string) =>
  (await sql(`select status::text, intake_attestation i, delivery_attestation d, intake_signature is not null isig, delivery_signature is not null dsig,
    (select name from device_proof_names n where n.device_id = x.id and kind = 'intake') iname, (select name from device_proof_names n where n.device_id = x.id and kind = 'delivery') dname from devices x where id = $1`, [id]))[0];
const shot = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png` });
const size = (page: Page, info: TestInfo) => page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 900 });

async function fillIntake(page: Page, name: string) {
  await page.goto('/#/intake');
  await page.locator('#intake-phone').fill(`010${String(Date.now()).slice(-8)}`);
  await page.getByLabel('اسم العميل').fill(name);
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة مكسورة');
}
async function openSaved(page: Page) {
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await page.getByRole('button', { name: 'فتح الجهاز' }).click();
  await expect(page.getByRole('button', { name: 'جاري الفحص', exact: true })).toBeVisible();
  return page.url().split('/devices/')[1];
}
/** جاهز بتكلفة صفر (مفيش متبقي)، وصفحة نضيفة من غير إشعارات */
async function makeReady(page: Page, id: string) {
  await page.goto(`/#/devices/${id}`);
  // الجهاز لسه «مستلم» أو مرتجع ضمان، فزرار أول حالة لازم يظهر (isVisible ما بتستناش، وعلى سيرفر بطيء كانت هتتخطى حفظ التكلفة)
  await expect(page.getByRole('button', { name: 'جاري الفحص', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('التكلفة النهائية').fill('0');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  for (const s of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.getByRole('button', { name: s, exact: true })).toHaveCount(0);
  }
  await page.reload();
  await afterSplash(page);
}
/** Tab لحد ما الشرط يتحقق على العنصر اللي عليه التركيز */
async function tabTo(page: Page, test: (el: Element) => boolean) {
  for (let i = 0; i < 300; i++) {
    if (await page.evaluate(`(${test.toString()})(document.activeElement)`)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('ما وصلناش للعنصر بالكيبورد');
}
const isRadio = (el: Element) => (el as HTMLInputElement).type === 'radio';
/** بالكيبورد بس: طريقة الاسم، والاسم، والموافقة */
async function typedByKeyboard(page: Page, name: string) {
  await tabTo(page, isRadio);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Tab');
  await page.keyboard.type(name);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
}

test('الاسم المكتوب: استلام وتسليم بالكيبورد بس، والاسم على الإيصال والفاتورة وورقة الفحص، ومرتجع الضمان بيفضل بالإثبات الأول', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('typed'), 'محل الاسم');
  await fillIntake(page, 'عميل الاسم');
  await page.getByLabel('العميل كتب اسمه').check();
  const save = page.getByRole('button', { name: 'حفظ الاستلام' });
  await expect(save).toBeDisabled();
  await expect(page.getByTestId('proof-picker').getByRole('alert')).toBeVisible();
  await page.getByLabel('العميل يوقّع على الشاشة').check();
  await page.locator('#intake-phone').focus();
  await typedByKeyboard(page, 'حسن محمود علي');
  await page.getByTestId('proof-picker').scrollIntoViewIfNeeded();
  await shot(page, info, 'proof-intake-typed');
  await expect(save).toBeEnabled();
  await page.keyboard.press('Control+Enter');
  const id = await openSaved(page);
  expect(await proof(id)).toEqual({ status: 'received', i: 'typed', d: null, isig: false, dsig: false, iname: 'حسن محمود علي', dname: null });

  await makeReady(page, id);
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('deliver-signature')).toBeVisible();
  await typedByKeyboard(page, 'منى حسن');
  await shot(page, info, 'proof-delivery-typed');
  await tabTo(page, (el) => el.textContent === 'تأكيد');
  await page.keyboard.press('Enter');
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  expect(await proof(id)).toMatchObject({ status: 'delivered', d: 'typed', dsig: false, dname: 'منى حسن' });

  await page.goto(`/#/print/receipt/${id}`);
  await expect(page.getByText('العميل سلّم الجهاز ووافق بالاسم: حسن محمود علي')).toBeVisible();
  await page.goto(`/#/print/invoice/${id}`);
  await expect(page.getByTestId('invoice-signature')).toContainText('العميل استلم ووافق بالاسم: منى حسن');
  await shot(page, info, 'proof-invoice-typed');
  await page.goto(`/#/print/checklist/${id}`);
  await expect(page.getByTestId('checklist-sign-intake')).toContainText('حسن محمود علي');
  await expect(page.getByTestId('checklist-sign-delivery')).toContainText('منى حسن');

  // مرتجع ضمان: مفيش إثبات تاني
  await page.goto(`/#/devices/${id}`);
  await page.getByRole('button', { name: 'مرتجع (ضمان)', exact: true }).click();
  await makeReady(page, id);
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await expect(page.getByText('على الجهاز توقيع من التسليم الأول، وما بيتغيّرش')).toBeVisible();
  await expect(page.getByTestId('proof-picker')).toHaveCount(0);
  await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  expect(await proof(id)).toMatchObject({ status: 'delivered', d: 'typed', dname: 'منى حسن' });
});

test('من موبايل العميل: الكود في الاستلام والتسليم، والشاشة بتكمّل لوحدها، والرابط مرة واحدة، والطريقة على الورق', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('remote'), 'محل الموبايل');
  await fillIntake(page, 'عميل الموبايل');
  await page.getByLabel('العميل يوقّع من موبايله').check();
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByTestId('sign-qr-link')).toBeVisible();
  await shot(page, info, 'proof-qr');
  await noHorizontalScroll(page);
  const link = (await page.getByTestId('sign-qr-link').innerText()).replace(/^.*#/, '/#');
  await signByPhone(page, browser, info, async (phone) => {
    // اسم المحل ونوع التوقيع والوقت بس
    await expect(phone.getByText('محل الموبايل')).toBeVisible();
    await expect(phone.getByRole('heading', { name: 'توقيع استلام جهاز' })).toBeVisible();
    for (const secret of ['عميل الموبايل', 'A35', 'Samsung', 'شاشة مكسورة']) await expect(phone.getByText(secret)).toHaveCount(0);
    await noHorizontalScroll(phone);
    await shot(phone, info, 'proof-sign-page');
  });
  const id = await openSaved(page);
  await expect(page.getByTestId('sign-qr')).toHaveCount(0);
  expect(await proof(id)).toMatchObject({ i: 'remote', isig: true, iname: null });

  // الرابط خلص، ورابط مش معروف نفس الرسالة
  const ctx = await browser.newContext(info.project.use);
  const again = await ctx.newPage();
  await prefs(again, info);
  for (const u of [link, `/#/s/${'0'.repeat(32)}`]) {
    await again.goto(u);
    await expect(again.getByText('الرابط انتهى. اطلب كود جديد من المحل')).toBeVisible();
  }
  await ctx.close();

  await makeReady(page, id);
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await page.getByLabel('العميل يوقّع من موبايله').check();
  await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await signByPhone(page, browser, info, (phone) => expect(phone.getByRole('heading', { name: 'توقيع تسليم جهاز' })).toBeVisible());
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await proof(id)).toMatchObject({ status: 'delivered', d: 'remote', dsig: true });
  await page.goto(`/#/print/invoice/${id}`);
  await expect(page.getByTestId('invoice-signature')).toContainText('توقيع العميل من موبايله');
  await expect(page.getByTestId('invoice-signature').locator('img')).toBeVisible();
  await shot(page, info, 'proof-invoice-remote');
});

test('على شاشة المحل: الشاشة الكاملة بتكمّل الحفظ لوحدها، والصورة على قد التوقيع، ومن غير نت الاسم والتوقيع شغالين والكود لأ', async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await size(page, info);
  const email = uniq('drawn');
  await registerShop(page, email, 'محل الشاشة');
  await fillIntake(page, 'عميل الشاشة');
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByTestId('sign-fullscreen')).toBeVisible();
  // تابلت بالعرض، والرجوع: اللي اتوقّع ما بيضيعش
  await draw(page);
  const before = page.viewportSize()!;
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByTestId('sign-fullscreen-done')).toBeInViewport();
  await shot(page, info, 'proof-canvas-tablet');
  await page.setViewportSize(before);
  await shot(page, info, 'proof-canvas');
  await expect(page.getByTestId('sign-fullscreen-done')).toBeEnabled();
  await page.getByTestId('sign-fullscreen-done').click();
  const id = await openSaved(page);
  expect(await proof(id)).toMatchObject({ i: 'drawn', isig: true, iname: null });
  const png = (await sql<{ s: string }>('select intake_signature s from devices where id = $1', [id]))[0].s;
  expect(png.length).toBeLessThan(240_001);
  // العرض والطول من رأس ملف PNG
  const raw = Buffer.from(png.split(',')[1], 'base64');
  const [w, h] = [raw.readUInt32BE(16), raw.readUInt32BE(20)];
  expect(w).toBeLessThanOrEqual(900);
  // مقصوص على التوقيع: عريض وقصير، مش الشاشة كلها (على الموبايل الشاشة بالطول، يعني النسبة أقل من 1)
  expect(w / h).toBeGreaterThan(1.5);
  await page.goto(`/#/print/receipt/${id}`);
  await expect(page.getByText('توقيع العميل على شاشة المحل')).toBeVisible();

  // من غير نت
  const mine = () => sql<{ i: string }>(`select d.intake_attestation i from devices d join profiles p on p.shop_id = d.shop_id where p.email = $1 order by d.created_at`, [email]);
  await page.goto('/#/intake');
  await expect(page.locator('#intake-phone')).toBeVisible();
  await context.setOffline(true);
  await fillIntake(page, 'عميل من غير نت');
  await page.getByLabel('العميل يوقّع من موبايله').check();
  await expect(page.getByTestId('sign-qr-open')).toBeDisabled();
  await expect(page.getByTestId('proof-picker').getByText('العميل يوقّع من موبايله محتاج نت')).toBeVisible();
  await shot(page, info, 'proof-offline');
  await signTyped(page, 'عميل من غير نت');
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await page.getByRole('button', { name: 'استلام جهاز تاني' }).click();
  await fillIntake(page, 'عميل تاني من غير نت');
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await signOpen(page);
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  await context.setOffline(false);
  await expect.poll(async () => (await mine()).map((x) => x.i), { timeout: 40_000 }).toEqual(['drawn', 'typed', 'drawn']);
});

test('القاعدة لسه من غير ملفات SQL (proof_caps مش موجودة): التوقيع على الشاشة بس، والتسليم شغال', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('nosql'), 'محل قديم');
  await fillIntake(page, 'عميل قديم');
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await signOpen(page);
  const id = await openSaved(page);
  await makeReady(page, id);
  // أول سؤال بس: القاعدة هنا فيها 0107 فعلًا، فالتسليم القديم بيترفض والبرنامج بيسأل تاني ويكمّل
  await page.route('**/rest/v1/rpc/proof_caps', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.proof_caps' }) }), { times: 1 });
  await page.reload();
  await afterSplash(page);
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await expect(page.getByTestId('sign-open')).toBeVisible();
  await expect(page.getByTestId('proof-picker').getByRole('radio')).toHaveCount(0);
  await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await signOpen(page);
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  expect(await proof(id)).toMatchObject({ status: 'delivered', d: 'drawn', dsig: true });
});
