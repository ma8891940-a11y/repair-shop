/**
 * WORKBOARD R4: بعد ديبلوي جديد، ملف شاشة قديم (اسمه فيه hash) ممكن يكون اتشال من السيرفر وكاش الـ Service Worker،
 * فالتاب المفتوح من قبل الديبلوي لما يفتح شاشة ما اتحملتش بيقع (import() بيفشل) والصفحة كانت بتفضى.
 * الحل: إعادة تحميل مرة واحدة (بتجيب النسخة الجديدة كلها)، ولو وقع تاني في نفس الدقيقة: رسالة بدل التحميل ورا بعض.
 */
const KEY = 'chunk-reload-at';
const WINDOW_MS = 30_000;

/** خطأ تحميل ملف شاشة (Chrome / Firefox / Safari / Vite) */
export function isChunkError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '');
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading (?:CSS )?chunk [\w-]+ failed|Unable to preload CSS/i.test(m);
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** إعادة تحميل مرة واحدة بس في 30 ثانية (حماية من التحميل ورا بعض). true = بيعيد التحميل دلوقتي */
export function reloadOnce(store: Store | null = safeSession(), reload: () => void = () => window.location.reload(), now: number = Date.now()): boolean {
  if (!store) return false;
  try {
    const last = Number(store.getItem(KEY) ?? 0);
    if (Number.isFinite(last) && now - last < WINDOW_MS) return false;
    store.setItem(KEY, String(now));
  } catch {
    // التخزين مقفول (وضع خاص مثلًا): من غير إعادة تحميل تلقائي، عشان ما نعملش لفّة
    return false;
  }
  reload();
  return true;
}

function safeSession(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
