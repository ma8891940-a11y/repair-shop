import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Send } from 'lucide-react';
import { useMe } from './auth';
import { useBranch } from './branch';
import { must } from './useLoad';
import { rpc, type DayCash, type Position } from './ledgerApi';
import { supabase } from '../lib/supabase';
import { cairoDay, cairoDayEnd, cairoDayStart } from '../lib/dates';
import { onBranch, type DashboardDevice } from '../lib/dashboard';
import { daySummaryText, readExtras, waShareUrl } from '../lib/extras';
import { errorMessage } from '../lib/errors';
import { useFormat } from '../i18n/format';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';

/**
 * ملخص اليوم على واتساب (لصاحب المحل): عدد الأجهزة اللي دخلت واتسلّمت والجاهزة، والإيراد والمصروف والمقبوض بكل طريقة.
 * أرقام بس، من غير أي اسم أو رقم عميل. واتساب بيفتح من غير رقم، وصاحب المحل بيختار يبعته لمين.
 */
export function DaySummaryButton() {
  const { t } = useTranslation();
  const f = useFormat();
  const { profile, shop } = useMe();
  const br = useBranch();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (profile.role !== 'owner' || !readExtras(shop.extras).day_summary) return null;

  async function share() {
    setBusy(true);
    try {
      const day = cairoDay(new Date());
      const from = cairoDayStart(day).toISOString();
      const to = cairoDayEnd(day).toISOString();
      // B: الفرع المختار بس، بنفس قاعدة كروت لوحة التحكم (كل الفروع = عدد القاعدة نفسها)
      // shortcut: القاعدة بترجّع 1000 صف بالكتير، فلو المحل كله فيه أكتر من 1000 جاهز رقم الفرع يقل. ساعتها نحمّل على دفعات
      const count = async (q: PromiseLike<{ data: Pick<DashboardDevice, 'branch_id' | 'transfer_to'>[] | null; count: number | null; error: unknown }>) => {
        const r = await q;
        const rows = must(r);
        return br.filter ? rows.filter((d) => onBranch(d, br.filter)).length : (r.count ?? 0);
      };
      const devices = () => supabase.from('devices').select('branch_id, transfer_to', { count: 'exact' }).is('deleted_at', null);
      const [p, cash, received, ready] = await Promise.all([
        rpc<Position>('financial_position', { p_from: from, p_to: to, p_branch: br.filter }),
        rpc<DayCash>('day_cash_report', { p_from: from, p_to: to, p_branch: br.filter }),
        count(devices().gte('received_at', from).lt('received_at', to)),
        count(devices().eq('status', 'ready')),
      ]);
      const text = daySummaryText(
        shop.name,
        f.dateLong(new Date()),
        { received, delivered: p.delivered, ready, revenue: p.revenue, expenses: p.expenses, byMethod: Object.fromEntries(cash.collections.map((c) => [c.method, Number(c.total)])) },
        {
          title: t('extras.summary.title'),
          received: t('extras.summary.received'),
          delivered: t('extras.summary.delivered'),
          ready: t('extras.summary.ready'),
          revenue: t('fin.revenue'),
          expenses: t('fin.expenses'),
          profit: t('extras.summary.profit'),
          collected: t('extras.summary.collected'),
          currency: f.currency(shop.currency),
        },
        (m) => t(`payments.${m}`, { defaultValue: m }),
      );
      window.open(waShareUrl(text), '_blank', 'noopener');
    } catch (e) {
      toast({ tone: 'danger', title: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="secondary" loading={busy} disabled={!br.ready} icon={<Send className="size-4" />} tip={t('extras.summary.tip')} onClick={() => void share()}>
      {t('extras.summary.button')}
    </Button>
  );
}
