import type { TFunction } from 'i18next';
import DB_DEFAULTS from '../data/dbDefaults.json';

/** U6: الأدوار الجاهزة بأسمائها الافتراضية (بالعربي من قاعدة البيانات) بتتترجم، لحد ما صاحب المحل يغيّر الاسم */
export const roleName = (t: TFunction, r: { name: string; preset: string | null }): string =>
  r.preset && r.name === (DB_DEFAULTS.presets as Record<string, string>)[r.preset] ? t(`perm.presets.${r.preset}`, { defaultValue: r.name }) : r.name;
