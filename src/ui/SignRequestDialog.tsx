import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabase';
import { appBase, cleanBase } from '../lib/publicUrl';
import { errorMessage } from '../lib/errors';
import { useAuth } from '../app/auth';
import { probeProof, type ProofEvent } from '../app/proof';
import { useFormat } from '../i18n/format';
import { useOnline } from './useOnline';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Alert, Skeleton } from './Feedback';

const LIFE = 5 * 60_000;

/** العميل بيوقّع من موبايله: كود برابط 5 دقايق، والشاشة بتسأل كل ثانيتين وهي مفتوحة، وبتاخد التوقيع أول ما يوصل */
export function SignRequestDialog({ open, deviceId, event, onClose, onSigned }: { open: boolean; deviceId: string; event: ProofEvent; onClose: () => void; onSigned: (png: string) => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useAuth();
  const online = useOnline();
  const [round, setRound] = useState(0);
  const [req, setReq] = useState<{ id: string; url: string; qr: string; until: number } | null>(null);
  const [left, setLeft] = useState(LIFE);
  const [expired, setExpired] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const signed = useRef(onSigned);
  signed.current = onSigned;
  const base = appBase(shop?.extras, window.location.href);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setReq(null);
    setErr(null);
    setExpired(false);
    setLeft(LIFE);
    void (async () => {
      const { data, error } = await supabase.rpc('signature_request_start', { p_device: deviceId, p_kind: event });
      if (!live) return;
      if (error) {
        if (error.code === 'PGRST202') void probeProof(true);
        return setErr(error.code === 'PGRST202' ? t('proof.remoteOff') : errorMessage(error));
      }
      const row = ((data ?? []) as { id: string; token: string }[])[0];
      const url = `${cleanBase(base)}/#/s/${row.token}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
      // العداد بساعة الجهاز من لحظة الفتح، والسيرفر هو اللي بيقرر الانتهاء
      if (live) setReq({ id: row.id, url, qr, until: Date.now() + LIFE });
    })();
    return () => {
      live = false;
    };
  }, [open, round, deviceId, event, base, t]);

  useEffect(() => {
    if (!open || !req || expired) return;
    let live = true;
    let asking = false;
    const clock = setInterval(() => {
      const ms = req.until - Date.now();
      setLeft(Math.max(0, ms));
      // ثواني زيادة لآخر سؤال (العميل ممكن يكون وقّع في آخر لحظة)، وتوقيع في السكة ما بيترميش
      if (ms <= -5000 && !asking) setExpired(true);
    }, 1000);
    const poll = setInterval(async () => {
      if (asking || !navigator.onLine) return;
      asking = true;
      try {
        const { data } = await supabase.rpc('signature_request_state', { p_id: req.id });
        const state = ((data ?? []) as { state: string }[])[0]?.state;
        if (!live) return;
        if (state === 'expired' || state === 'used') return setExpired(true);
        if (state !== 'signed') return;
        const r = await supabase.rpc('signature_request_take', { p_id: req.id });
        if (!live) return;
        if (r.error) setErr(errorMessage(r.error));
        else signed.current(r.data as string);
      } finally {
        asking = false;
      }
    }, 2000);
    return () => {
      live = false;
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [open, req, expired]);

  const s = Math.ceil(left / 1000);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title={t('proof.qrTitle')} description={t('proof.qrSub')} guard={false}>
      <div className="flex flex-col items-center gap-3" data-testid="sign-qr">
        {!online && <Alert tone="warn">{t('proof.offline')}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        {expired ? (
          <Alert tone="warn">{t('proof.expired')}</Alert>
        ) : req ? (
          <>
            <img src={req.qr} alt={t('proof.qrTitle')} className="size-56 rounded-lg bg-white p-2" />
            <span className="max-w-full select-all break-all text-center text-2xs text-fg-2" dir="ltr" tabIndex={0} data-testid="sign-qr-link">
              {req.url}
            </span>
            <p className="text-xs text-fg-2">
              {t('proof.until', { time: f.time(new Date(req.until).toISOString()) })}{' '}
              <span className="num" dir="ltr">
                {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
              </span>
            </p>
          </>
        ) : (
          !err && <Skeleton className="size-56 rounded-lg" />
        )}
        {(expired || err) && (
          <Button variant="primary" needsNet onClick={() => setRound((n) => n + 1)} data-testid="sign-qr-new">
            {t('proof.newCode')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
