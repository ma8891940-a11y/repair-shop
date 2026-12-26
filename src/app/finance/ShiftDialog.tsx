import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Printer } from 'lucide-react';
import { parsePounds } from '../../lib/money';
import { errorMessage } from '../../lib/errors';
import { useFormat } from '../../i18n/format';
import { useMe } from '../auth';
import { opId, rpc, useAccountName } from '../ledgerApi';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Input, Textarea } from '../../ui/Field';
import { Alert } from '../../ui/Feedback';
import { useToast } from '../../ui/Toast';
import { CountCell } from './CountCell';
import { loadDrawers, type DrawerRow } from './shifts';

interface Counted {
  expected: number;
  counted: number;
  diff: number;
}

/**
 * فتح أو قفل وردية على خزنة: الموظف بيعدّ ويكتب الأول، وبعدها يشوف المتوقع والفرق قبل ما يأكد.
 * المتوقع بيتقرا من القاعدة لحظة المراجعة، والرقم النهائي اللي بيتسجل من القاعدة لحظة القفل.
 */
export function ShiftDialog({ drawer, onClose, onDone }: { drawer: DrawerRow | null; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useMe();
  const toast = useToast();
  const accName = useAccountName();
  const shift = drawer?.shift ?? null;
  const [id, setId] = useState(opId);
  const [count, setCount] = useState('');
  const [note, setNote] = useState('');
  const [review, setReview] = useState<Counted | null>(null);
  const [closed, setClosed] = useState<Counted | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const target = drawer && `${drawer.id}:${shift?.id ?? ''}`;
  useLayoutEffect(() => {
    if (!target) return;
    setId(opId());
    setCount('');
    setNote('');
    setReview(null);
    setClosed(null);
    setErr(null);
  }, [target]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function next() {
    const c = parsePounds(count);
    if (c == null) return setErr(t('fin.errAmount'));
    void run(async () => {
      const now = (await loadDrawers()).find((d) => d.id === drawer!.id);
      if (!now) throw new Error('E_NOT_FOUND');
      setReview({ expected: Number(now.expected), counted: c, diff: c - Number(now.expected) });
    });
  }
  const confirm = () =>
    run(async () => {
      if (shift) {
        const r = await rpc<Counted>('close_shift', { p_shift: shift.id, p_closing_count: review!.counted, p_notes: note.trim() || null });
        setClosed(r);
        toast({ tone: r.diff === 0 ? 'ok' : 'warn', title: t('shift.closed') });
      } else {
        await rpc('open_shift', { p_id: id, p_cashbox: drawer!.id, p_opening_count: review!.counted });
        toast({ tone: 'ok', title: t('shift.opened') });
        onClose();
      }
      onDone();
    });

  const cur = f.currency(shop.currency);
  const shown = closed ?? review;
  return (
    <Dialog
      open={!!drawer}
      onOpenChange={(v) => !v && onClose()}
      guard={!closed}
      title={t(shift ? 'shift.close' : 'shift.open')}
      description={accName(drawer)}
      footer={
        closed ? (
          <>
            <Link to={`/print/shift/${shift!.id}`} className="glass inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm text-fg" data-testid="shift-print">
              <Printer className="size-4" aria-hidden />
              {t('shift.print')}
            </Link>
            <Button variant="primary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </>
        ) : review ? (
          <>
            <Button variant="ghost" onClick={() => setReview(null)} disabled={busy}>
              {t('shift.recount')}
            </Button>
            <Button variant="primary" needsNet loading={busy} onClick={() => void confirm()} data-testid="shift-confirm">
              {t(shift ? 'shift.confirmClose' : 'shift.confirmOpen')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" needsNet loading={busy} onClick={next} data-testid="shift-next">
              {t('common.next')}
            </Button>
          </>
        )
      }
    >
      {shown ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 text-center" data-testid={closed ? 'shift-result' : 'shift-review'}>
            <CountCell label={t('fin.expected')} value={`${f.money(shown.expected)} ${cur}`} />
            <CountCell label={t('fin.counted')} value={`${f.money(shown.counted)} ${cur}`} />
            <CountCell label={shown.diff < 0 ? t('fin.shortage') : shown.diff > 0 ? t('fin.overage') : t('fin.diff')} value={`${f.money(shown.diff)} ${cur}`} tone={shown.diff < 0 ? 'text-danger' : shown.diff > 0 ? 'text-warn' : 'text-ok'} />
          </div>
          {!closed && shown.diff !== 0 && <Alert tone="warn">{t(shift ? 'shift.diffClose' : 'shift.diffOpen')}</Alert>}
          {err && <Alert tone="danger">{err}</Alert>}
        </div>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) next();
          }}
        >
          <p className="text-sm text-fg-2">{t(shift ? 'shift.closeHint' : 'shift.openHint')}</p>
          <Field label={t('fin.counted')}>
            <Input autoFocus dir="ltr" inputMode="decimal" mono value={count} onChange={(e) => setCount(e.target.value)} placeholder="0" suffix={cur} className="text-start text-md" />
          </Field>
          {shift && (
            <Field label={t('fin.note')}>
              <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          {err && <Alert tone="danger">{err}</Alert>}
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  );
}
