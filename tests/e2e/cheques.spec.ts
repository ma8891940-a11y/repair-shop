import { expect, test } from '@playwright/test';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { activateInvite, afterSplash, fillField, noHorizontalScroll, prefs, registerShop, saveWaitsForBoxes, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:24322/postgres';

/** عميل ومورد للمحل (بنفس صلاحيات صاحب المحل) */
async function seedParties(email: string) {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    const uid = (await db.query(`select id from profiles where email = $1`, [email])).rows[0].id;
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    await db.query(`insert into customers(id, shop_id, name, phone) values ($1, gen_random_uuid(), 'عميل الشيكات', '01044445555')`, [randomUUID()]);
    await db.query(`insert into suppliers(id, shop_id, name) values ($1, gen_random_uuid(), 'مورد الشيكات')`, [randomUUID()]);
    await db.query('commit');
  } finally {
    await db.end();
  }
}

// R7: الشيكات: شيك من عميل ← اتصرف في البنك. شيك لمورد ← اترفض بسبب. والمبالغ والحالات صح
test('الشيكات: استلام من عميل ← اتصرف، وشيك لمورد ← اترفض بسبب', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('chq');
  await registerShop(page, email, 'محل الشيكات');
  await seedParties(email);
  await page.goto('/#/finance/cheques');
  await afterSplash(page);
  const scr = page.getByTestId('cheques-screen');

  // 1) شيك من عميل
  await scr.getByTestId('cheque-add-in').click();
  let dlg = page.getByRole('dialog');
  await dlg.getByTestId('cheque-save').click();
  await expect(dlg.getByText('اختار الطرف')).toBeVisible();
  await dlg.getByTestId('cheque-party').selectOption({ label: 'عميل الشيكات' });
  await fillField(dlg.getByTestId('cheque-no'), '100200');
  await fillField(dlg.getByTestId('cheque-bank'), 'البنك الأهلي');
  await dlg.getByTestId('cheque-due').fill('2030-01-15');
  await fillField(dlg.getByTestId('cheque-amount'), '1500');
  await dlg.getByTestId('cheque-save').click();
  await expect(page.getByText('اتسجّل الشيك')).toBeVisible();
  await expect(scr.getByTestId('cheques-sum-in')).toContainText('1,500');

  // 2) شيك لمورد
  await scr.getByTestId('cheque-add-out').click();
  dlg = page.getByRole('dialog');
  await dlg.getByTestId('cheque-party').selectOption({ label: 'مورد الشيكات' });
  await fillField(dlg.getByTestId('cheque-no'), '777');
  await dlg.getByTestId('cheque-due').fill('2030-02-01');
  await fillField(dlg.getByTestId('cheque-amount'), '800');
  await dlg.getByTestId('cheque-save').click();
  // رسالة الشيك الأول ممكن تكون لسه ظاهرة
  await expect(page.getByText('اتسجّل الشيك').first()).toBeVisible();
  await expect(scr.getByTestId('cheques-sum-out')).toContainText('800');
  await expect(scr.getByTestId('cheque-row')).toHaveCount(2);
  await noHorizontalScroll(page);

  // 3) شيك العميل اتصرف في البنك
  dlg = page.getByRole('dialog');
  await saveWaitsForBoxes(
    page,
    () => scr.getByTestId('cheque-row').filter({ hasText: '100200' }).getByTestId('cheque-clear').click(),
    dlg.getByTestId('cheque-act-save'),
    dlg.getByTestId('cheque-box'),
  );
  await dlg.getByTestId('cheque-act-save').click();
  await expect(page.getByText('اتسجّل صرف الشيك')).toBeVisible();
  await expect(scr.getByTestId('cheque-row')).toHaveCount(1);
  await expect(scr.getByTestId('cheques-sum-in')).toContainText('0');

  // 4) شيك المورد اترفض: من غير سبب مرفوض
  await scr.getByTestId('cheque-row').filter({ hasText: '777' }).getByTestId('cheque-bounce').click();
  dlg = page.getByRole('dialog');
  await dlg.getByTestId('cheque-act-save').click();
  await expect(dlg.getByText('لازم تكتب السبب')).toBeVisible();
  await fillField(dlg.getByTestId('cheque-reason'), 'اتلغى قبل الصرف');
  await dlg.getByTestId('cheque-act-save').click();
  await expect(page.getByText('اتسجّل رفض الشيك')).toBeVisible();
  await expect(scr.getByTestId('cheque-row')).toHaveCount(0);

  // 5) "الكل": الاتنين بحالاتهم
  await scr.getByTestId('cheques-filter').selectOption('all');
  await expect(scr.locator('[data-testid=cheque-row][data-status=cleared]')).toHaveCount(1);
  await expect(scr.locator('[data-testid=cheque-row][data-status=bounced]')).toHaveCount(1);
});

// 0109: شيك اتصرف بالغلط: فك القفل بيرجّع الخزنة والشيك، والزرار لصاحب المحل أو اللي معاه إذن التصحيح بس
test('فك قفل الشيك: الخزنة بترجع والشيك منتظر، والزرار بالإذن بس', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  await prefs(page, info);
  const email = uniq('unc');
  await registerShop(page, email, 'محل فك القفل');
  await seedParties(email);
  const recEmail = uniq('unc-rec');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const owner = (await db.query(`select id, shop_id from profiles where email = $1`, [email])).rows[0];
  const asOwner = async (sql: string, params: unknown[] = []) => {
    await db.query('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: owner.id, role: 'authenticated' })]);
    await db.query('set local role authenticated');
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  };
  const cash = async () => Number((await db.query(`select coalesce(sum(l.debit - l.credit), 0) b from journal_lines l join accounts a on a.id = l.account_id where a.shop_id = $1 and a.kind = 'cash'`, [owner.shop_id])).rows[0].b);
  try {
    const cust = (await db.query(`select id from customers where shop_id = $1`, [owner.shop_id])).rows[0].id;
    const bank = (await db.query(`select id from accounts where shop_id = $1 and code = 'cash_bank_transfer'`, [owner.shop_id])).rows[0].id;
    const [chq, main] = [randomUUID(), (await db.query(`select id from branches where shop_id = $1`, [owner.shop_id])).rows[0].id];
    await asOwner(`select cheque_receive($1, $2, '300400', null, '2030-01-15', 150000)`, [chq, cust]);
    await asOwner(`select cheque_clear($1, $2, $3)`, [randomUUID(), chq, bank]);
    expect(await cash()).toBe(150_000);
    await asOwner(`insert into staff_invites(shop_id, email, full_name, role, branch_ids) values (gen_random_uuid(), $1, 'استقبال', 'reception', $2)`, [recEmail, [main]]);

    // استقبال معاه "المالية: يشوف ويضيف" من غير إذن التصحيح: بيشوف الشيك ومفيش زرار
    const rec = await activateInvite(browser, info, recEmail);
    const recId = (await db.query(`select id from profiles where email = $1`, [recEmail])).rows[0].id;
    for (const op of ['view', 'add']) await asOwner(`select set_staff_override($1, 'finance', $2, true)`, [recId, op]);
    const cleared = (p: typeof page) => p.locator('[data-testid=cheque-row][data-status=cleared]');
    const openAll = async (p: typeof page) => {
      // التحميل الأول عشان الصلاحية الجديدة توصل. بالعكس، الصفحة بصلاحياتها القديمة ممكن ترجّع الرابط للرئيسية قبل التحميل
      await p.reload();
      await afterSplash(p);
      await p.goto('/#/finance/cheques');
      await p.getByTestId('cheques-filter').selectOption('all');
      await expect(cleared(p)).toHaveCount(1);
    };
    await openAll(rec.page);
    await expect(rec.page.getByTestId('cheque-unclear')).toHaveCount(0);
    await asOwner(`select set_can_correct($1, true)`, [recId]);
    await openAll(rec.page);
    await expect(rec.page.getByTestId('cheque-unclear')).toHaveCount(1);
    await rec.ctx.close();

    // صاحب المحل: من غير سبب مرفوض، وبالسبب الشيك بيرجع منتظر (دوسة مرتين = مرة)
    await openAll(page);
    await page.getByTestId('cheque-unclear').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByTestId('cheque-act-save').click();
    await expect(dlg.getByText('لازم تكتب السبب')).toBeVisible();
    await fillField(dlg.getByTestId('cheque-reason'), 'اتصرف بالغلط');
    await page.screenshot({ path: `test-results/screens/${info.project.name}-cheque-unlock.png` });
    await dlg.getByTestId('cheque-act-save').dblclick();
    await expect(dlg).toHaveCount(0);
    await expect(page.locator('[data-testid=cheque-row][data-status=pending]')).toHaveCount(1);
    await expect(page.getByTestId('cheque-unclear')).toHaveCount(0);
    await expect(page.getByTestId('cheques-sum-in')).toContainText('1,500');
    expect(await cash()).toBe(0);
    expect((await db.query(`select count(*)::int n from journal_entries where shop_id = $1 and source_type = 'reversal'`, [owner.shop_id])).rows[0].n).toBe(1);
    await noHorizontalScroll(page);
  } finally {
    await db.end();
  }
});
