import { expect, test, type Page } from '@playwright/test';
import { afterSplash, prefs } from './helpers';

const uid = '00000000-0000-4000-8000-000000000001';
const shopId = '00000000-0000-4000-8000-000000000002';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** محل لسه بيتسجّل وواقف على خطوة البلد. كل ردود السيرفر هنا وهمية: الاختبار بيقيس تبديل الخطوات بس */
async function openAtRegion(page: Page) {
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'wizard@test.local', factors: [], user_metadata: {}, app_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp, aal: 'aal1', amr: [] })}.eA`, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
  const rows: Record<string, object> = {
    profiles: { id: uid, shop_id: shopId, full_name: 'محمود حسن', email: user.email, role: 'owner', deleted_at: null, can_correct: false },
    shops: { id: shopId, name: 'محل تجريبي', country: 'EG', currency: 'EGP', payment_methods: ['cash'], theme: 'dark', locale: 'ar', setup_completed_at: null },
  };
  await page.route(/\/(auth|rest)\/v1\//, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (r.request().method() === 'PATCH') return r.fulfill({ status: 204 });
    return r.fulfill({ json: path.endsWith('/user') ? user : (rows[path.split('/').pop()!] ?? null) });
  });
  await page.addInitScript((s) => {
    localStorage.setItem('sb-127-auth-token', s);
    sessionStorage.removeItem('reg-draft');
    // حفظ طرق الدفع بيرد في نفس اللحظة اللي خطوة البلد بتخلّص فيها خروجها: دي اللحظة اللي كانت بتعلّق المعالج
    const real = window.fetch;
    window.fetch = async (...a) => {
      const res = await real(...a);
      if (typeof a[1]?.body === 'string' && a[1].body.includes('payment_methods')) {
        // القراية نفسها هي اللي بتستنى، عشان الرد يوصل للشاشة في نفس الإطار من غير تأخير
        res.text = () =>
          new Promise((ok) => {
            const tick = () => {
              const old = document.querySelector('form [role=radiogroup]')?.parentElement;
              if (!old || getComputedStyle(old).opacity === '0') ok('');
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
      }
      return res;
    };
  }, JSON.stringify(session));
}

test('معالج التسجيل: الخطوة الجديدة بتظهر حتى لو "التالي" اتداس بسرعة', async ({ page }, info) => {
  await prefs(page, info);
  await openAtRegion(page);
  const next = page.getByRole('button', { name: 'التالي' });
  await page.goto('/#/register');
  for (let i = 0; i < 5; i++) {
    await page.reload();
    await afterSplash(page);
    await expect(page.getByRole('radiogroup', { name: 'البلد' })).toBeVisible();
    await next.click();
    await expect(page.getByRole('heading', { name: 'طرق الدفع' })).toBeVisible();
    await next.click();
    await expect(page.getByRole('heading', { name: 'شكل شغلك' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /محل ليه فروع/ }), `المحاولة ${i + 1}`).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /كاش في الدرج/ })).toHaveCount(0);
  }
});
