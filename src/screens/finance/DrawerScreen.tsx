import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Lock, LockOpen, Printer } from 'lucide-react';
import { PageHeader, useLiveRefresh } from '../../app/AppShell';
import { useLoad, must } from '../../app/useLoad';
import { useMe } from '../../app/auth';
import { useAccountName } from '../../app/ledgerApi';
import { CloseDrawerDialog } from '../../app/finance/CloseDrawerDialog';
import { ShiftDialog } from '../../app/finance/ShiftDialog';
import { loadDrawers, type DrawerRow } from '../../app/finance/shifts';
import { supabase } from '../../lib/supabase';
import { useFormat } from '../../i18n/format';
import { Panel, PanelHeader } from '../../ui/Panel';
import { FitText } from '../../ui/viz';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState, Skeleton } from '../../ui/Feedback';
import { cn } from '../../ui/cn';

/**
 * الدرج: الخزن اللي الموظف مسؤول عنها، وورديتها (فتح وقفل)، وتقفيلها من غير وردية.
 * الاستقبال بيكتب العدّ الأول، وبعدها بيشوف المتوقع والفرق قبل التأكيد. وصاحب المحل بيشوف المتوقع على طول.
 */
export function DrawerScreen() {
  const { t } = useTranslation();
  const f = useFormat();
  const { profile, shop } = useMe();
  const owner = profile.role === 'owner';
  const accName = useAccountName();
  const [closing, setClosing] = useState<DrawerRow | null>(null);
  const [shiftFor, setShiftFor] = useState<DrawerRow | null>(null);
  const { data, error, loading, reload } = useLoad(async () => {
    const drawers = await loadDrawers();
    const closings = must(await supabase.from('drawer_closings').select('id, cashbox_id, expected, counted, diff, created_at').order('created_at', { ascending: false }).limit(20)) as { id: string; cashbox_id: string; expected: number; counted: number; diff: number; created_at: string }[];
    const shifts = new Map(((await supabase.from('shifts').select('id, closing_id').in('closing_id', closings.map((c) => c.id))).data ?? []).map((s: { id: string; closing_id: string }) => [s.closing_id, s.id]));
    return { drawers, closings, shifts };
  }, []);
  useLiveRefresh(reload);
  const cur = f.currency(shop.currency);
  const nameOf = (id: string) => accName(data?.drawers.find((d) => d.id === id) ?? null);
  return (
    <div className="max-w-4xl">
      <PageHeader title={t('drawer.title')} sub={owner ? t('drawer.subOwner') : t('drawer.sub')} />
      {error ? (
        <Panel>
          <ErrorState message={error} onRetry={reload} />
        </Panel>
      ) : loading || !data ? (
        <Skeleton className="h-32 w-full" />
      ) : data.drawers.length === 0 ? (
        <Panel>
          <EmptyState line="wallet" title={t('drawer.none')}>
            {t('drawer.noneText')}
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.drawers.map((d) => (
            <Panel key={d.id} className="flex flex-wrap items-center gap-3 p-4" data-testid="drawer-card">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-fg">{accName(d)}</div>
                <div className="text-2xs text-fg-3">{t(`payments.${d.method}`, { defaultValue: d.method })}</div>
                {owner && (
                  <div className={cn('num mt-1 text-md', Number(d.expected) < 0 ? 'text-danger' : 'text-fg')} data-testid="drawer-expected">
                    {f.money(Number(d.expected))} <span className="font-sans text-2xs text-fg-3">{cur}</span>
                  </div>
                )}
                {/* الخطوة 4: رصيد بالسالب = قيود غلط، والتقفيل ممنوع لحد ما تتصلح (القاعدة بترفضه كمان) */}
                {owner && Number(d.expected) < 0 && (
                  <p className="mt-1 text-2xs text-danger" data-testid="drawer-negative">
                    {t('drawer.negative')}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {!d.shift && (
                  <Button size="sm" variant={d.shift === undefined ? 'primary' : 'secondary'} icon={<Lock className="size-4" />} onClick={() => setClosing(d)} disabled={owner && Number(d.expected) < 0 && !d.allow_negative}>
                    {t('fin.closeDrawer')}
                  </Button>
                )}
                {d.shift !== undefined && (
                  <Button size="sm" variant="primary" icon={d.shift ? <Lock className="size-4" /> : <LockOpen className="size-4" />} onClick={() => setShiftFor(d)} disabled={owner && Number(d.expected) < 0 && !d.allow_negative}>
                    {t(d.shift ? 'shift.close' : 'shift.open')}
                  </Button>
                )}
              </div>
              {d.over_limit && (
                <p className="flex basis-full items-center gap-1.5 text-xs text-warn" data-testid="drawer-over">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  {t('shift.over', { limit: f.money(Number(d.cash_limit)) })}
                </p>
              )}
              {d.shift && (
                <div className="basis-full border-t border-glass-border pt-3" data-testid="shift-current">
                  <p className="text-xs text-fg-2">{t('shift.openBy', { by: d.shift.opened_by ?? '', at: f.dateTime(d.shift.opened_at) })}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        ['opening', f.money(Number(d.shift.opening_count))],
                        ['in', f.money(Number(d.shift.cash_in))],
                        ['out', f.money(Number(d.shift.cash_out))],
                        ['moves', f.number(Number(d.shift.moves))],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-2xs text-fg-3">{t(`shift.${k}`)}</dt>
                        <dd className="num @container text-sm text-fg" data-testid={`shift-${k}`}>
                          <FitText>{v}</FitText>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}
      {data && data.closings.length > 0 && (
        <Panel className="mt-4">
          <PanelHeader title={t('drawer.history')} />
          <ul className="divide-y divide-glass-border text-sm">
            {data.closings.map((c) => (
              <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto_2rem] items-center gap-3 px-4 py-2">
                <span className="min-w-0 truncate text-fg">
                  {nameOf(c.cashbox_id)} <span className="text-2xs text-fg-3">· {f.dateTime(c.created_at)}</span>
                </span>
                <span className="num text-fg-2">{f.money(Number(c.counted))}</span>
                <span className={cn('num w-24 text-end', Number(c.diff) < 0 ? 'text-danger' : Number(c.diff) > 0 ? 'text-warn' : 'text-ok')}>{f.money(Number(c.diff))}</span>
                {data.shifts.has(c.id) && (
                  <Link to={`/print/shift/${data.shifts.get(c.id)}`} aria-label={t('shift.print')} title={t('shift.print')} className="grid size-8 place-items-center rounded-sm text-fg-2 hover:bg-raised hover:text-fg">
                    <Printer className="size-4" aria-hidden />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <CloseDrawerDialog open={!!closing} onOpenChange={(v) => !v && setClosing(null)} cashboxId={closing?.id ?? ''} name={accName(closing)} onDone={reload} />
      <ShiftDialog drawer={shiftFor} onClose={() => setShiftFor(null)} onDone={reload} />
    </div>
  );
}
