import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Truck } from 'lucide-react';
import { rpc, type StockRow } from './ledgerApi';
import { purchaseSuggestions, type StockItem } from '../lib/localHints';
import { useFormat } from '../i18n/format';
import { Button } from '../ui/Button';
import { Panel, PanelHeader } from '../ui/Panel';

type Lines = { supplier: string; lines: { item: string; qty: number }[] };

/** المخزون: اقتراحات الشراء من الحد الأدنى وبيع آخر 30 يوم. الزرار بيفتح فاتورة الشراء متملية، والحفظ بإيدك */
export function PurchaseHints({ items, onApply }: { items: StockRow[]; onApply: (p: Lines) => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [sold, setSold] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    void rpc<{ item_id: string; qty: number }[]>('items_sold30')
      .then((r) => live && setSold(new Map(r.map((x) => [x.item_id, Number(x.qty)]))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const stock: StockItem[] = items.map((i) => ({ id: i.id, name: i.name, qty: Number(i.qty), min_qty: i.min_qty ?? 0, sold30: sold.get(i.id) ?? 0, supplier_id: i.supplier_id ?? null }));
  const local = purchaseSuggestions(stock);
  const apply = (lines: { item: StockItem; qty: number }[]) => onApply({ supplier: lines.find((l) => l.item.supplier_id)?.item.supplier_id ?? '', lines: lines.map((l) => ({ item: l.item.id, qty: l.qty })) });
  if (!items.length) return null;

  return (
    <Panel className="mb-3">
      <PanelHeader title={t('purchaseHints.title')} />
      <div className="flex flex-col gap-1.5 p-4" data-testid="purchase-hints">
        <div className="text-2xs text-fg-3">{t('purchaseHints.local')}</div>
        {local.length === 0 ? (
          <p className="text-xs text-fg-3">{t('purchaseHints.none')}</p>
        ) : (
          <>
            <ul className="text-sm">
              {local.slice(0, 8).map((l) => (
                <li key={l.item.id} className="flex justify-between gap-2 py-0.5">
                  <span className="text-fg">{l.item.name}</span>
                  <span className="num text-fg-2">
                    +{f.number(l.qty)} <span className="text-2xs text-fg-3">({t('purchaseHints.have', { n: f.number(l.item.qty), s: f.number(l.item.sold30 ?? 0) })})</span>
                  </span>
                </li>
              ))}
            </ul>
            <Button size="sm" className="self-start" icon={<Truck className="size-4" />} onClick={() => apply(local.slice(0, 8))} data-testid="purchase-hints-apply">
              {t('purchaseHints.apply')}
            </Button>
          </>
        )}
      </div>
    </Panel>
  );
}
