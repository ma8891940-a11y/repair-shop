// أيقونات قطع الغيار: من items.item_type لصورة من src/assets/parts
// النوع بيتخزن عربي حتى في الواجهة الإنجليزي، فبنوحّد العربي والإنجليزي بنفس normalize بتاعة البحث.
// أي نوع مش في الخريطة (زي الأنواع اللي صاحب المحل بيضيفها) بيرجع لأيقونة 01.
// الخريطة نفسها في src/data/partIcons.json (نص عربي زي بقية قوايم الأصناف).
import itemLists from '../data/itemLists.json';
import partIconMap from '../data/partIcons.json';
import { normalize } from './itemSearch';

/** الوضع اللي التطبيق شغال بيه (نفس usePrefs().theme) */
export type PartIconTheme = 'dark' | 'light';
/** 48 لأيقونة القائمة (بتتعرض 24)، و96 لخانة الصورة في نافذة الصنف (بتتعرض 80) */
export type PartIconSize = 48 | 96;

/** أيقونة أي نوع تاني (الأنواع اللي بيضيفها المحل بنفسه) */
export const FALLBACK_TILE: string = partIconMap.fallback;

/** الاسم الإنجليزي للعرض بس (itemLists.en)، فبنستخدمه كمرادف تاني للنوع */
const EN = itemLists.en as Record<string, string>;

const BY_TYPE = new Map<string, string>();
for (const { tile, types } of partIconMap.tiles) {
  for (const ty of types) {
    BY_TYPE.set(normalize(ty), tile);
    const en = EN[ty];
    if (en) BY_TYPE.set(normalize(en), tile);
  }
}

// الصور بتتستورد (مش مسار من الجذر) عشان base: './' يفضل شغال في نسخة الحزمة،
// وVite هو اللي بيطلع الروابط الصح، وvite.config.ts بيحطها في كاش الـ PWA.
const URLS = import.meta.glob('../assets/parts/*.png', { eager: true, query: '?url&no-inline', import: 'default' }) as Record<string, string>;
const BY_FILE = new Map<string, string>();
for (const [path, url] of Object.entries(URLS)) BY_FILE.set(path.slice(path.lastIndexOf('/') + 1), url);

/** رقم الأيقونة لنوع الصنف (01 لو مش معروف أو فاضي) */
export function partTile(itemType?: string | null): string {
  return BY_TYPE.get(normalize(itemType ?? '')) ?? FALLBACK_TILE;
}

/**
 * رابط صورة الأيقونة للنوع في الوضع الحالي.
 * في الوضع الغامق بنستخدم النسخة الغامقة لو موجودة، وإلا الصورة العادية.
 */
export function partIcon(itemType: string | null | undefined, theme: PartIconTheme = 'light', size: PartIconSize = 96): string {
  const tile = partTile(itemType);
  const suffix = size === 48 ? '-48' : '';
  const dark = theme === 'dark' ? BY_FILE.get(`tile-${tile}-dark${suffix}.png`) : undefined;
  return dark ?? BY_FILE.get(`tile-${tile}${suffix}.png`) ?? BY_FILE.get(`tile-${FALLBACK_TILE}${suffix}.png`) ?? '';
}
