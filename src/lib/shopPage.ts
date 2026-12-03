/**
 * "رابط صفحة المحل" (اختياري): صفحة المحل على فيسبوك أو واتساب. الـ QR على استيكر التسليم بيفتحه، ولو فاضي الـ QR بيختفي.
 * بيتحفظ في shops.extras.shop_page. مسموح https بس، وعلى فيسبوك أو واتساب بس (عشان الـ QR ما يوديش العميل أي مكان تاني).
 */
const HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'wa.me', 'whatsapp.com'];

export type ShopPageProblem = 'invalid' | 'https' | 'host';

export function shopPageProblem(raw: string): ShopPageProblem | null {
  const v = raw.trim();
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return 'invalid';
  }
  if (u.protocol !== 'https:') return 'https';
  const host = u.hostname.toLowerCase();
  if (!HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'host';
  if (u.username || u.password) return 'invalid';
  return null;
}

/** الرابط المحفوظ لو سليم، وإلا null (أي قيمة قديمة غلط ما بتتطبعش) */
export function readShopPage(extras: unknown): string | null {
  const v = (extras as { shop_page?: unknown } | null)?.shop_page;
  // الـ QR بيتعمل من الشكل المظبوط (href)، نفس اللي اتفحص بالظبط
  return typeof v === 'string' && v.trim() && !shopPageProblem(v) ? new URL(v.trim()).href : null;
}
