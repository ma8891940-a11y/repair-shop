import { useTranslation } from 'react-i18next';
import { useFormat } from '../i18n/format';
import { Button } from './Button';

/** آخر القايمة: معروض كام من كام، وزرار الباقي. القايمة عمرها ما تقف من غير ما تقول إن فيه باقي */
export function MoreRows({ shown, total, onMore, busy }: { shown: number; total: number; onMore: () => void; busy?: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  if (shown >= total) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 py-3 text-sm text-fg-3" data-testid="more-rows">
      <span>{t('common.shownOf', { n: f.number(shown), total: f.number(total) })}</span>
      <Button size="sm" variant="outline" loading={busy} onClick={onMore}>
        {t('common.more')}
      </Button>
    </div>
  );
}
