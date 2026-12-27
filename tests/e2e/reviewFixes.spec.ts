import { expect, test, type Page, type TestInfo } from '@playwright/test';
import pg from 'pg';
import { activateInvite, afterSplash, confirmDelivery, draw, fillAmount, noHorizontalScroll, prefs, quickIntake, registerShop, sign, uniq } from './helpers';

// ملاحظات مراجعة 2026-12-26: التسليم بالآجل والتوقيع الإجباري، وقايمة العملاء، وإيميلات الموظفين
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

async function sql<T = Record<string, unknown>>(q: string, args: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    return (await db.query(q, args)).rows as T[];
  } finally {
    await db.end();
  }
}
const device = async (id: string) => (await sql<{ status: string; delivery_signature: string | null }>('select status, delivery_signature from devices where id = $1', [id]))[0];
const shot = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png` });
/** 390 على مشاريع الموبايل، و1280 على الكمبيوتر */
const size = (page: Page, info: TestInfo) => page.setViewportSize(info.project.name.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1280, height: 900 });

/** جهاز جاهز للاستلام بتكلفة نهائية، ودفعة لو مطلوبة */
async function readyDevice(page: Page, name: string, final: string, paid: string) {
  const url = await quickIntake(page, `010${String(Date.now()).slice(-8)}`, name);
  await page.getByLabel('التكلفة النهائية').fill(final);
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), paid);
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByText('اتسجلت العملية').first()).toBeVisible();
  for (const s of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.getByRole('button', { name: s, exact: true })).toHaveCount(0);
  }
  // إشعارات الحالات بتغطي النافذة في الصور: صفحة نضيفة
  await page.reload();
  await afterSplash(page);
  await expect(page.getByTestId('device-due')).toBeVisible();
  return { url, id: url.split('/devices/')[1] };
}

test('التسليم بالآجل: دوسة واحدة ما بتسلّمش، والتوقيع مطلوب، والرفض بيبان جوه النافذة، ودوستين = تسليم واحد', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('credit'), 'محل الآجل');
  const { id } = await readyDevice(page, 'عميل الآجل', '1500', '500');

  // التسليم العادي اترفض الأول: رسالته لازم تختفي بعد التسليم بالآجل
  const dlg = page.getByRole('dialog');
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await confirmDelivery(page);
  await expect(dlg.getByText('لازم الجهاز يتدفع بالكامل قبل التسليم')).toBeVisible();
  await dlg.getByRole('button', { name: 'إلغاء' }).click();

  await page.getByRole('button', { name: 'تسليم بالآجل' }).click();
  await expect(dlg.getByTestId('credit-due')).toContainText('1,000');
  const confirm = dlg.getByTestId('credit-confirm');
  await shot(page, info, 'credit-unsigned');
  // من غير توقيع: الزرار بيفتح شاشة التوقيع ومش بيسلّم. Esc ما بيقفلهاش، و"إلغاء" بيرجّع من غير أي تسليم
  await confirm.click();
  const full = page.getByTestId('sign-fullscreen');
  await expect(full).toBeVisible();
  await expect(page.getByTestId('sign-fullscreen-done')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(full).toBeVisible();
  await page.getByTestId('sign-fullscreen-cancel').click();
  await expect(full).toHaveCount(0);
  expect(await device(id)).toEqual({ status: 'ready', delivery_signature: null });

  // القفل والفتح تاني: التوقيع القديم ما بيفضلش محسوب
  await sign(page);
  await dlg.getByRole('button', { name: 'إلغاء' }).click();
  await page.getByRole('button', { name: 'تسليم بالآجل' }).click();
  await expect(dlg.getByTestId('sign-open')).toHaveText('افتح شاشة التوقيع');
  await expect(dlg.getByTestId('proof-preview')).toHaveCount(0);

  // السيرفر رفض: النافذة بتفضل مفتوحة بالسبب، ومفيش توقيع بيتسجل
  await page.route('**/rest/v1/rpc/deliver_on_credit', async (r) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'E_FORBIDDEN' }) });
  });
  await sign(page);
  await confirm.click();
  // والعملية شغالة: لا "إلغاء" ولا Esc بيقفلوا النافذة
  await expect(dlg.getByRole('button', { name: 'إلغاء' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dlg.getByRole('alert')).toBeVisible();
  expect(await device(id)).toEqual({ status: 'ready', delivery_signature: null });
  await page.unroute('**/rest/v1/rpc/deliver_on_credit');

  // دوستين ورا بعض: تسليم واحد وسطر واحد في السجل
  await shot(page, info, 'credit-signed');
  await confirm.dblclick();
  await expect(page.getByText('اتسلّم بالآجل، والباقي اتسجل دين على العميل')).toBeVisible();
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText('لازم الجهاز يتدفع بالكامل قبل التسليم')).toHaveCount(0);
  // نفس اللي بيحصل بعد التسليم العادي: زرار رسالة العميل
  await expect(page.getByRole('button', { name: 'ابعت للعميل' }).first()).toBeVisible();
  const d = await device(id);
  expect(d.status).toBe('delivered');
  expect(d.delivery_signature).toMatch(/^data:image\/png;base64,/);
  expect(await sql(`select 1 from audit_log where action = 'deliver_on_credit' and entity_id = $1`, [id])).toHaveLength(1);
});

test('قايمة العملاء: "إجمالي المسلَّم" و"عليه" كل واحد بعنوانه، و"عليه" لصاحب صلاحية العملاء، وبسؤال واحد للقايمة كلها', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  await size(page, info);
  const email = uniq('owed');
  await registerShop(page, email, 'محل العملاء');
  const { id } = await readyDevice(page, 'عميل الآجل', '1500', '500');
  // التسليم بالآجل بنفس دالة البرنامج وبحساب صاحب المحل (النافذة نفسها ليها اختبارها)
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const { id: uid } = (await db.query('select id from profiles where email = $1', [email])).rows[0];
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    await db.query(`select deliver_on_credit($1, null, 'typed', 'عميل الآجل')`, [id]);
    // جهاز تاني مفتوح لنفس العميل: ما بيغيّرش الرقمين
    await db.query(`insert into devices(id, customer_id, brand, model, issue, intake_attestation, intake_attestation_name) select gen_random_uuid(), customer_id, 'Samsung', 'A15', 'شاحن', 'typed', 'عميل الآجل' from devices where id = $1`, [id]);
    await db.query('commit');
  } finally {
    await db.end();
  }

  await page.goto('/#/customers');
  await page.reload();
  await afterSplash(page);
  const row = page.getByRole('listitem').filter({ hasText: 'عميل الآجل' });
  await expect(row).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, info, 'customers');
  await expect(row.getByTestId('customer-delivered')).toContainText('إجمالي المسلَّم');
  await expect(row.getByTestId('customer-delivered')).toContainText('1,500');
  await expect(row.getByTestId('customer-owed')).toContainText('عليه');
  await expect(row.getByTestId('customer-owed')).toContainText('1,000');
  await noHorizontalScroll(page);
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

  // الاستقبال (صلاحية العملاء من غير المالية): نفس الرقم، وسؤال واحد للقايمة كلها
  const rec = uniq('credit-rec');
  await page.goto('/#/users');
  await page.getByLabel('الاسم').fill('استقبال');
  await page.getByLabel('الإيميل').fill(rec);
  await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
  await expect(page.getByText('اتعملت الدعوة')).toBeVisible();
  const r = await activateInvite(browser, info, rec);
  await size(r.page, info);
  const calls: string[] = [];
  r.page.on('request', (q) => /\/rpc\/customer(s_owed|_money)/.test(q.url()) && q.method() === 'POST' && calls.push(q.url().replace(/^.*rpc\//, '')));
  await r.page.goto('/#/customers');
  await expect(r.page.getByTestId('customer-delivered')).toContainText('1,500');
  await expect(r.page.getByTestId('customer-owed')).toContainText('1,000');
  await shot(r.page, info, 'customers-reception');
  expect(calls).toEqual(['customers_owed']);
  await noHorizontalScroll(r.page);
  await r.ctx.close();
});

test('التسليم المرفوض: النافذة بتفضل مفتوحة بالسبب والحالة زي ما هي، وبعد السداد بيتسلّم وتتقفل', async ({ page }, info) => {
  test.setTimeout(180_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('refused'), 'محل الرفض');
  const { id } = await readyDevice(page, 'عميل الباقي', '700', '200');

  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await confirmDelivery(page);
  const why = dlg.getByText('لازم الجهاز يتدفع بالكامل قبل التسليم');
  await expect(why).toBeVisible();
  await shot(page, info, 'deliver-refused');
  expect(await device(id)).toEqual({ status: 'ready', delivery_signature: null });
  // توقيع جديد بيشيل الرسالة، والقفل بيسيبها فوق في "تغيير الحالة"
  await sign(page);
  await expect(why).toHaveCount(0);
  await dlg.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await expect(why).toBeVisible();
  await dlg.getByRole('button', { name: 'إلغاء' }).click();
  await expect(page.getByText('لازم الجهاز يتدفع بالكامل قبل التسليم')).toBeVisible();

  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(dlg, '500');
  await dlg.getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('0');
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await expect(dlg.getByText('لازم الجهاز يتدفع بالكامل قبل التسليم')).toHaveCount(0);
  // التوقيع اللي اتعمل قبل الرفض لسه موجود: العميل ما بيوقّعش تاني
  await expect(dlg.getByTestId('proof-preview')).toBeVisible();
  await dlg.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await expect(page.getByText('الحالة اتغيّرت: تم التسليم').first()).toBeVisible();
  await expect(dlg).toHaveCount(0);
  const d = await device(id);
  expect(d.status).toBe('delivered');
  expect(d.delivery_signature).toMatch(/^data:image\/png;base64,/);
});

test('الاستلام من غير توقيع: مفيش جهاز بيتسجل، والحفظ بيفتح شاشة التوقيع وبعد "تم" بيتسجل مرة واحدة', async ({ page }, info) => {
  await prefs(page, info);
  await size(page, info);
  const email = uniq('nosign');
  await registerShop(page, email, 'محل التوقيع');
  await page.goto('/#/intake');
  await page.locator('#intake-phone').fill('01012312312');
  await page.getByLabel('اسم العميل').fill('عميل من غير توقيع');
  await page.getByRole('button', { name: 'Samsung', exact: true }).click();
  await page.getByLabel('الموديل').fill('A35');
  // حاجة تانية ناقصة مع التوقيع: رسالة لكل واحدة، ومفيش شاشة بتتفتح
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  const msg = page.getByText('لازم العميل يوقّع على الشاشة قبل الحفظ');
  await expect(msg).toBeVisible();
  await msg.scrollIntoViewIfNeeded();
  await shot(page, info, 'intake-unsigned');
  await expect(page.getByText('اتسجّل الجهاز')).toHaveCount(0);
  const count = async () => (await sql(`select 1 from devices d join profiles p on p.shop_id = d.shop_id where p.email = $1`, [email])).length;
  expect(await count()).toBe(0);
  await sign(page);
  await expect(msg).toHaveCount(0);
  await page.getByLabel('العطل زي ما العميل وصفه').fill('شاشة');
  // تبديل الطريقة بيمسح التوقيع: الناقص هو بس، فالحفظ بيفتح الشاشة، و"تم" مرتين = جهاز واحد
  await page.getByLabel('العميل كتب اسمه').check();
  await page.getByLabel('العميل يوقّع على الشاشة').check();
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await page.getByTestId('sign-fullscreen-cancel').click();
  expect(await count()).toBe(0);
  await page.getByRole('button', { name: 'حفظ الاستلام' }).click();
  await draw(page);
  await page.getByTestId('sign-fullscreen-done').dblclick();
  await expect(page.getByText('اتسجّل الجهاز')).toBeVisible();
  expect(await count()).toBe(1);
});

test('فريق العمل: الإيميل باين كله، والطويل بينتهي بـ "…" جوه الصف، وكل الأزرار جوه الصف', async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  await prefs(page, info);
  await size(page, info);
  await registerShop(page, uniq('team'), 'محل الفريق');
  const invite = async (name: string, email: string) => {
    await page.goto('/#/users');
    await page.getByLabel('الاسم').fill(name);
    await page.getByLabel('الإيميل').fill(email);
    await page.getByRole('button', { name: 'إرسال الدعوة' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: email })).toBeVisible();
  };
  const member = uniq('m');
  await invite('موظف الاستقبال', member);
  await (await activateInvite(browser, info, member)).ctx.close();
  const longMember = `very.long.member.address.for.the.front.desk.${uniq('m2')}`;
  await invite('موظف بإيميل طويل', longMember);
  await (await activateInvite(browser, info, longMember)).ctx.close();
  const pending = uniq('p');
  await invite('دعوة معلّقة', pending);
  const longPending = `very.long.pending.address.for.the.front.desk.${uniq('p2')}`;
  await invite('دعوة بإيميل طويل', longPending);
  await page.reload();
  await afterSplash(page);
  await expect(page.getByRole('listitem').filter({ hasText: longMember })).toBeVisible();

  await page.getByText(pending).scrollIntoViewIfNeeded();
  await shot(page, info, 'team-invites');
  await page.getByText(member).scrollIntoViewIfNeeded();
  await shot(page, info, 'team-members');
  for (const [email, long] of [[member, false], [longMember, true], [pending, false], [longPending, true]] as const) {
    const m = await page.getByText(email, { exact: true }).evaluate((el) => {
      const row = el.closest('li')!;
      const R = row.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        over: el.scrollWidth - el.clientWidth,
        width: el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
        row: row.scrollWidth - row.clientWidth,
        emailInside: r.left >= R.left && r.right <= R.right,
        out: [...row.querySelectorAll('button')].filter((b) => { const x = b.getBoundingClientRect(); return x.left < R.left || x.right > R.right || x.right > innerWidth || x.left < 0; }).length,
      };
    });
    console.log('TEAM', info.project.name, email, JSON.stringify(m));
    // الإيميل العادي باين كله. الطويل بس هو اللي بيتقص، وبـ "…"
    if (!long) expect.soft(m.over, email).toBeLessThanOrEqual(1);
    expect.soft(m.width, email).toBeGreaterThan(140);
    expect.soft(m.ellipsis, email).toBe('ellipsis');
    expect.soft(m.row, email).toBeLessThanOrEqual(0);
    expect.soft(m.emailInside, email).toBe(true);
    expect.soft(m.out, email).toBe(0);
  }
  await noHorizontalScroll(page);
});
