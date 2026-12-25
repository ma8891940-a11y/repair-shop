import { useTranslation } from 'react-i18next';
import { PageHeader } from '../app/AppShell';
import { MarketingPanel } from '../app/MarketingPanel';

/** شاشة مدير التسويق الوحيدة (غير المظهر): نفس قايمة التذكيرات اللي في لوحة التحكم */
export function MarketingScreen() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('nav.marketing')} />
      <MarketingPanel />
    </div>
  );
}
