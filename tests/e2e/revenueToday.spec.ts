import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { afterSplash, fillAmount, fillField, pickItem, prefs, quickIntake, registerShop, uniq } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const card = (page: Page, label: string) => page.locator('.glass').filter({ has: page.getByText(label, { exact: true }) });

// البند 5: «إيراد اليوم» من الدفتر: جهاز اتسلّم (1,400.75) + بيع من المخزون (150)، والربح = الإيراد − المصروفات
test('إيراد اليوم من الدفتر: الجهاز المسلّم والبيع مع بعض، ومن غير ما الجهاز يتحسب مرتين', async ({ page }, info) => {
  test.setTimeout(240_000);
  await prefs(page, info);
  const email = uniq('revenue');
  await registerShop(page, email, 'محل تجريبي');
  const shot = (name: string) => page.screenshot({ path: `test-results/screens/${info.project.name}-revenue-${name}.png`, animations: 'disabled' });

  // مخزون أولي: 5 جرابات تكلفة الواحد 90
  await page.goto('/#/opening');
  await afterSplash(page);
  await page.getByLabel('الصنف 1', { exact: true }).focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'جراب شفاف\tإكسسوار\t5\t90\t150');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.getByTestId('opening-save').click();
  await expect(page.getByText(/اتسجل المخزون الافتتاحي/)).toBeVisible();

  // جهاز بتكلفة نهائية 1,400.75، اتدفع واتسلّم
  await quickIntake(page, `010${String(Date.now()).slice(-8)}`, 'عميل تجريبي');
  for (const s of ['جاري الفحص', 'جاري الصيانة', 'تم الإصلاح', 'جاهز للاستلام']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.getByRole('button', { name: s, exact: true })).toHaveCount(0);
  }
  await page.getByLabel('التكلفة النهائية').fill('1,400.75');
  await page.getByRole('button', { name: 'حفظ التكلفة' }).click();
  await expect(page.getByText('اتحفظت التكلفة')).toBeVisible();
  await page.getByRole('button', { name: 'تسجيل دفعة' }).click();
  await fillAmount(page.getByRole('dialog'), '1400.75');
  await page.getByRole('dialog').getByRole('button', { name: 'سجّل' }).click();
  await expect(page.getByTestId('device-due')).toHaveText('0');
  await page.getByRole('button', { name: 'تم التسليم', exact: true }).click();
  await page.getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByRole('button', { name: 'تم التسليم', exact: true })).toHaveCount(0);

  // بيع جراب واحد بـ 150
  await page.goto('/#/inventory');
  await page.getByTestId('op-sale').click();
  const sale = page.getByRole('dialog');
  await pickItem(sale, 'جراب شفاف', { qty: 5 });
  await fillField(sale.getByRole('textbox', { name: 'سعر البيع', exact: true }), '150');
  await sale.getByRole('button', { name: 'سجّل', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // سطور الدفتر نفسها
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const lines = (
    await db.query(
      `select e.id, e.source_type, a.kind, a.type, sum(l.debit)::int debit, sum(l.credit)::int credit
         from journal_lines l join accounts a on a.id = l.account_id join journal_entries e on e.id = l.entry_id
        where l.shop_id = (select shop_id from profiles where email = $1) and a.type in ('revenue', 'expense')
        group by 1, 2, 3, 4 order by 4 desc, 3`,
      [email],
    )
  ).rows as { id: string; source_type: string; kind: string; type: string; debit: number; credit: number }[];
  await db.end();
  const net = (type: string) => lines.filter((l) => l.type === type).reduce((s, l) => s + (type === 'revenue' ? l.credit - l.debit : l.debit - l.credit), 0);
  console.log('LEDGER', JSON.stringify(lines), 'revenue', net('revenue'), 'expenses', net('expense'));

  await page.goto('/#/');
  await page.reload(); // من غير تنبيهات البيع والتسليم فوق الكروت
  await afterSplash(page);
  const revenue = card(page, 'إيراد اليوم').locator('.num').first();
  const profit = card(page, 'ربح اليوم').locator('.num').first();
  await expect(profit).toContainText('1,460.75');
  await page.waitForTimeout(1500); // العدّاد بيوصل لآخر رقم
  console.log('CARDS revenue', await revenue.innerText(), '| profit', await profit.innerText());
  const size = page.viewportSize()!;
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await card(page, 'ربح اليوم').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    await shot(`cards-${w}`);
  }
  for (const l of lines.filter((x) => x.type === 'revenue')) {
    await page.goto(`/#/finance/entry/${l.id}`);
    await expect(page.getByTestId('entry-lines')).toBeVisible();
    await shot(`entry-${l.source_type}`);
  }
  await page.setViewportSize(size);

  expect(net('revenue')).toBe(140075 + 15000);
  expect(net('expense')).toBe(9000);
  await page.goto('/#/');
  await expect(revenue).toContainText('1,550.75');
  await expect(profit).toContainText('1,460.75');

  // لو الدفتر ما ردّش: الكارت يفضل فاضي، ومفيش رقم من الأجهزة بداله
  await page.route('**/rpc/financial_position', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"x"}' }));
  await page.reload();
  await afterSplash(page);
  await expect(card(page, 'متأخرة').locator('.num').first()).toHaveText('0');
  await expect(revenue).toHaveText('');
  await expect(profit).toHaveText('');
});
