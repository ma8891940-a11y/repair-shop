import { useTranslation } from 'react-i18next';
import type { DeviceStatus } from '../lib/status';
import { STATUS_TAG } from './statusTag';
import { cn } from './cn';

/** علامة الحالة: خلفية وكلام من نفس المجموعة (تباين >= 7 في كل وضع)، من غير توهج ولا نبض */
export function StatusBadge({ status, size = 'md', className }: { status: DeviceStatus; size?: 'sm' | 'md'; className?: string }) {
  const { t } = useTranslation();
  const tag = STATUS_TAG[status];
  return (
    <span
      className={cn('inline-flex items-center whitespace-nowrap rounded-card font-semibold', size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm', className)}
      style={{ color: `var(--tag-${tag})`, backgroundColor: `var(--tag-${tag}-bg)` }}
      data-status={status}
    >
      {t(`status.${status}`)}
    </span>
  );
}
