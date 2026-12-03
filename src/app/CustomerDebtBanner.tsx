import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMe } from './auth';
import { usePerms } from './perms';
import { useLoad } from './useLoad';
import { rpc } from './ledgerApi';
import { useFormat } from '../i18n/format';
import { Alert } from '../ui/Feedback';

/**
 * العميل عليه فلوس: تنبيه بس (مش منع) في الاستلام وملف العميل. داخلي بس، عمره ما بيظهر في صفحة التتبع العامة.
 * الرقم من customer_debt (0092): رصيد الذمم من القيود، نفس كشف الحساب. للاستقبال وصاحب المحل بس، والفني ما بيسألش أصلًا
 * (grant هنا نفس grant_require على السيرفر). لو السؤال فشل (من غير نت مثلًا): ما فيش تنبيه، والاستلام يكمّل عادي.
 * لازم يتحط بـ key={customerId}: عميل جديد = تنبيه جديد، عشان رقم العميل اللي قبله ما يفضلش ظاهر.
 */
export function CustomerDebtBanner({ customerId, detailsTo }: { customerId: string; detailsTo: string | null }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useMe();
  const { grant } = usePerms();
  const allowed = grant('customers');
  const { data } = useLoad(async () => (allowed ? Number(await rpc<number>('customer_debt', { p_customer: customerId })) : 0), [customerId, allowed]);
  if (!allowed || !data || data <= 0) return null;
  return (
    <div className="mb-3" data-testid="customer-debt" role="status">
      <Alert tone="warn" title={t('customerDebt.title')}>
        <span>
          {t('customerDebt.body')}{' '}
          <span className="num font-semibold text-fg" dir="ltr" data-testid="customer-debt-amount">
            {f.money(data)}
          </span>{' '}
          {f.currency(shop.currency)}
        </span>
        {detailsTo && (
          <>
            {' · '}
            <Link to={detailsTo} className="font-medium text-accent underline-offset-2 hover:underline" data-testid="customer-debt-link">
              {t('customerDebt.details')}
            </Link>
          </>
        )}
      </Alert>
    </div>
  );
}
