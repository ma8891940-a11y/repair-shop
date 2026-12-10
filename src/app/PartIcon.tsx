import { partIcon, type PartIconSize } from '../lib/partIcons';
import { usePrefs } from './prefs';

/** أيقونة قطعة الغيار حسب النوع والوضع الحالي (صورة للعرض بس، الاسم مكتوب جنبها) */
export function PartIcon({ type, size = 96, className }: { type?: string | null; size?: PartIconSize; className?: string }) {
  const { theme } = usePrefs();
  return <img src={partIcon(type, theme, size)} alt="" aria-hidden className={className} />;
}
