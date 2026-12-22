import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMe } from './auth';
import { usePerms } from './perms';
import { useLoad } from './useLoad';
import { rpc, type CustomerMoney } from './ledgerApi';
import { useFormat } from '../i18n/format';
import { Alert } from '../ui/Feedback';

/**
 * العميل عليه فلوس: تنبيه بس (مش منع) في الاستلام وملف العميل. داخلي بس، عمره ما بيظهر في صفحة التتبع العامة.
 * الرقم من customer_money (0093): الدين الفعلي من القيود (العربون على جهاز لسه عندنا مش بيتطرح). للاستقبال وصاحب المحل بس، والفني ما بيسألش أصلًا
 * (grant هنا نفس grant_require على السيرفر). لو السؤال فشل (من غير نت مثلًا): ما فيش تنبيه، والاستلام يكمّل عادي.
 * لازم يتحط بـ key={customerId}: عميل جديد = تنبيه جديد، عشان رقم العميل اللي قبله ما يفضلش ظاهر.
 */
export function CustomerDebtBanner({ customerId, detailsTo }: { customerId: string; detailsTo: string | null }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useMe();
  const { grant } = usePerms();
  const allowed = grant('customers');
  // الدين الفعلي من customer_money (0093): العربون على جهاز لسه عندنا ما بيقللش الدين
  const { data } = useLoad(async () => (allowed ? Number((await rpc<CustomerMoney[]>('customer_money', { p_customer: customerId }))[0]?.debt ?? 0) : 0), [customerId, allowed]);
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
