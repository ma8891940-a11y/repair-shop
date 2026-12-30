/**
 * مشروع Supabase اللي النسخة دي شغالة عليه، وتنضيف الجهاز من مشروع قديم (docs/NEW_DATABASE.md القسم 5).
 * الكود ده اسم قاعدة الجهاز (warsha-<الكود>): لو الموقع اتنقل لعنوان مخصص (custom domain)، الكود لازم يفضل هو هو، وإلا الشغل المستني هيستخبى.
 */
export function projectRef(url: string | undefined): string {
  try {
    const u = new URL(url ?? '');
    const m = /^([a-z0-9-]+)\.supabase\.(co|in|red)$/.exec(u.hostname);
    return m ? m[1] : u.host.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  } catch {
    return 'none';
  }
}
const URL_NOW = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const PROJECT_REF = projectRef(URL_NOW);

/** مفتاح جلسة Supabase على الجهاز (نفس تسمية supabase-js) */
export function sessionKey(url: string | undefined): string {
  try {
    return `sb-${new URL(url ?? '').hostname.split('.')[0]}-auth-token`;
  } catch {
    return '';
  }
}

const MARK = 'project-ref';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/**
 * الجهاز كان على مشروع تاني: جلسته وبياناته المحفوظة بتتشال، عشان محدش يفتح بيها. الشغل اللي ما اتبعتش ما بيتلمسش.
 * مشروع هو هو (تحديث عادي): مفيش حاجة بتتغيّر.
 */
export function dropOldProject(store: Store, url = URL_NOW): void {
  const own = sessionKey(url);
  if (!own) return;
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i) ?? '');
  for (const k of keys) if (/^sb-.+-auth-token/.test(k) && !k.startsWith(own)) store.removeItem(k);
  const ref = projectRef(url);
  if (store.getItem(MARK) === ref) return;
  if (!keys.includes(own)) for (const k of ['me', 'app-brand', 'proof-caps']) store.removeItem(k);
  store.setItem(MARK, ref);
}
