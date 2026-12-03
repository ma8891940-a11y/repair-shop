import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../app/auth';
import { saveExtras } from '../../app/shopExtras';
import { errorMessage } from '../../lib/errors';
import { readShopPage, shopPageProblem } from '../../lib/shopPage';
import { Panel, PanelHeader } from '../../ui/Panel';
import { Field, Input } from '../../ui/Field';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';

/** "رابط صفحة المحل" (اختياري): الـ QR على استيكر التسليم بيفتحه. فاضي = من غير QR */
export function ShopPagePanel() {
  const { t } = useTranslation();
  const { shop, refresh } = useMe();
  const toast = useToast();
  const saved = readShopPage(shop.extras) ?? '';
  const [v, setV] = useState(saved);
  const [busy, setBusy] = useState(false);
  const problem = v.trim() ? shopPageProblem(v) : null;
  async function save() {
    if (problem || busy) return;
    setBusy(true);
    const { error } = await saveExtras({ shop_page: v.trim() ? new URL(v.trim()).href : null });
    setBusy(false);
    if (error) return toast({ tone: 'danger', title: errorMessage(error) });
    await refresh();
    toast({ tone: 'ok', title: t('settings.saved') });
  }
  return (
    <Panel data-testid="shop-page">
      <PanelHeader title={t('shopPage.title')} />
      <div className="flex flex-col gap-3 p-4">
        <p className="text-xs text-fg-3">{t('shopPage.hint')}</p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label={t('shopPage.label')} error={problem ? t(`shopPage.problem.${problem}`) : undefined} className="min-w-[260px] flex-1">
            <Input value={v} onChange={(e) => setV(e.target.value)} placeholder="https://wa.me/2010..." dir="ltr" inputMode="url" maxLength={300} data-testid="shop-page-input" />
          </Field>
          <Button type="submit" variant="primary" needsNet loading={busy} disabled={!!problem || v.trim() === saved} data-testid="shop-page-save">
            {t('shopPage.save')}
          </Button>
        </form>
      </div>
    </Panel>
  );
}
