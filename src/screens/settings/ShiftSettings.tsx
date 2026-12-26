import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../app/auth';
import { rpc, useAccountName, type Cashbox } from '../../app/ledgerApi';
import { saveExtras } from '../../app/shopExtras';
import { must, useLoad } from '../../app/useLoad';
import { readShift } from '../../lib/extras';
import { errorMessage } from '../../lib/errors';
import { formatPounds, parsePounds } from '../../lib/money';
import { supabase } from '../../lib/supabase';
import { useFormat } from '../../i18n/format';
import { Panel, PanelHeader } from '../../ui/Panel';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Field, Input } from '../../ui/Field';
import { Alert, Skeleton } from '../../ui/Feedback';
import { useToast } from '../../ui/Toast';

type Row = Cashbox & { cash_limit: number | null };

/** 0104: إلزام الوردية قبل الكاش (مفتوح افتراضيًا)، وحد فلوس كل خزنة (تنبيه، أو منع لو المحل اختار) */
export function ShiftSettings() {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const accName = useAccountName();
  const { shop, refresh } = useMe();
  const cur = readShift(shop.extras);
  const [required, setRequired] = useState(cur.required);
  const [block, setBlock] = useState(cur.limit_block);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, reload } = useLoad(async () => {
    const r = await supabase.from('accounts').select('id, code, name, method, branch_id, cash_limit').eq('kind', 'cash').eq('active', true).is('deleted_at', null).order('created_at');
    // القاعدة لسه من غير 0104 (الموقع بيتنشر قبل ملف SQL): القسم ما يظهرش
    return r.error?.code === '42703' ? 'old' : (must(r) as Row[]);
  }, []);
  useEffect(() => {
    setRequired(cur.required);
    setBlock(cur.limit_block);
  }, [cur.required, cur.limit_block]);
  const text = (a: Row) => limits[a.id] ?? (a.cash_limit == null ? '' : formatPounds(Number(a.cash_limit)));

  if (data === 'old') return null;
  const rows = data;

  async function save() {
    setErr(null);
    const changed: { id: string; v: number | null }[] = [];
    for (const a of rows ?? []) {
      const s = text(a).trim();
      const v = s ? parsePounds(s) : null;
      if (s && !v) return setErr(`${accName(a)}: ${t('fin.errAmount')}`);
      if (v !== (a.cash_limit == null ? null : Number(a.cash_limit))) changed.push({ id: a.id, v });
    }
    setBusy(true);
    try {
      for (const c of changed) await rpc('set_cash_limit', { p_cashbox: c.id, p_limit: c.v });
      const { error: e } = await saveExtras({ shift: { required, limit_block: block } });
      if (e) throw e;
      await refresh();
      setLimits({});
      toast({ tone: 'ok', title: t('settings.saved') });
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <Panel data-testid="shift-settings">
      <PanelHeader title={t('shift.settings.title')} />
      <div className="flex flex-col gap-3 p-4">
        <Checkbox checked={required} onChange={setRequired} label={t('shift.settings.required')} />
        <p className="text-xs text-fg-3">{t('shift.settings.requiredHint')}</p>
        {error ? (
          <Alert tone="danger">{error}</Alert>
        ) : !rows ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((a) => (
              <Field key={a.id} label={t('shift.settings.limit', { name: accName(a) })}>
                <Input mono dir="ltr" inputMode="decimal" value={text(a)} onChange={(e) => setLimits((l) => ({ ...l, [a.id]: e.target.value }))} placeholder={t('shift.settings.noLimit')} suffix={f.currency(shop.currency)} />
              </Field>
            ))}
          </div>
        )}
        <Checkbox checked={block} onChange={setBlock} label={t('shift.settings.block')} />
        {err && <Alert tone="danger">{err}</Alert>}
        <div>
          <Button variant="primary" loading={busy} needsNet disabled={!rows} onClick={() => void save()} data-testid="shift-save">
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
