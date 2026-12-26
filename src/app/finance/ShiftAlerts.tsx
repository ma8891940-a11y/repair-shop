import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { readShift } from '../../lib/extras';
import { useFormat } from '../../i18n/format';
import { useToast } from '../../ui/Toast';
import { cn } from '../../ui/cn';
import { useLiveRefresh } from '../AppShell';
import { useMe } from '../auth';
import { useAccountName } from '../ledgerApi';
import { useLoad } from '../useLoad';
import { loadDrawers } from './shifts';

/** لوحة التحكم: حالة وردية كل خزنة كاش المستخدم مسؤول عنها (مفتوحة من مين، أو لسه، أو عدّت الحد)، وكل سطر بيفتح الدرج */
export function ShiftCards() {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useMe();
  const accName = useAccountName();
  const { data, reload } = useLoad(loadDrawers, []);
  useLiveRefresh(reload);
  const required = readShift(shop.extras).required;
  const rows = (data ?? []).filter((d) => d.shift !== undefined && (d.shift || d.over_limit || (required && d.method === 'cash')));
  if (!rows.length) return null;
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2" data-testid="shift-cards">
      {rows.map((d) => {
        const warn = !d.shift || d.over_limit;
        return (
          <Link key={d.id} to="/drawer" className={cn('glass lift flex items-center gap-3 rounded-lg px-4 py-3', warn && 'border-[color-mix(in_srgb,var(--warn)_40%,var(--glass-border))]')}>
            <Wallet className={cn('size-5 shrink-0', warn ? 'text-warn' : 'text-fg-3')} aria-hidden />
            <span className="min-w-0 flex-1 text-sm text-fg">
              <span className="block truncate">{accName(d)}</span>
              <span className={cn('block text-xs', warn ? 'text-warn' : 'text-fg-3')}>
                {d.over_limit ? t('shift.over', { limit: f.money(Number(d.cash_limit)) }) : d.shift ? t('shift.openBy', { by: d.shift.opened_by ?? '', at: f.dateTime(d.shift.opened_at) }) : t('shift.none')}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/** تنبيه مرة واحدة لحظة ما خزنة تعدّي الحد، في أي شاشة. من غير حدود متسجلة: استعلام خفيف بس */
export function CashLimitWatch() {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const accName = useAccountName();
  const known = useRef<Set<string> | null>(null);
  const { data, reload } = useLoad(async () => {
    const { data: limited } = await supabase.from('accounts').select('id').eq('kind', 'cash').not('cash_limit', 'is', null).limit(1);
    return limited?.length ? (await loadDrawers()).filter((d) => d.over_limit) : [];
  }, []);
  useLiveRefresh(reload);
  useEffect(() => {
    if (!data) return;
    const before = known.current;
    known.current = new Set(data.map((d) => d.id));
    // أول تحميل: لوحة التحكم والدرج بيعرضوا اللي عدّى من قبل كده
    if (!before) return;
    for (const d of data) if (!before.has(d.id)) toast({ tone: 'warn', title: accName(d), description: t('shift.over', { limit: f.money(Number(d.cash_limit)) }) });
  }, [data, toast, accName, t, f]);
  return null;
}
