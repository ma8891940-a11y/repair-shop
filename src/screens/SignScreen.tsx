import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Check, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import type { ProofEvent } from '../app/proof';
import { useFormat } from '../i18n/format';
import { LangToggle, ThemeToggle } from '../ui/ThemeToggle';
import { SigningArea } from '../ui/SignatureFullScreen';
import { Alert, Skeleton } from '../ui/Feedback';

interface Page {
  shop_name: string;
  kind: ProofEvent;
  expires_at: string;
  signed: boolean;
}

/** العميل بيوقّع من موبايله (رابط 5 دقايق ومرة واحدة). اسم المحل ونوع التوقيع بس: من غير أي بيانات عن الجهاز أو العميل أو الفلوس */
export function SignScreen() {
  const { token = '' } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  // undefined = بيحمّل، null = الرابط انتهى أو مش معروف
  const [s, setS] = useState<Page | null | undefined>(undefined);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void supabase.rpc('sign_page', { p_token: token }).then(({ data, error }) => {
      if (!live) return;
      if (error) setErr(errorMessage(error));
      const p = ((data ?? []) as Page[])[0];
      setS(p && !p.signed ? p : null);
    });
    return () => {
      live = false;
    };
  }, [token]);

  async function send(png: string) {
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase.rpc('sign_submit', { p_token: token, p_image: png });
    setBusy(false);
    if (data === true) setDone(true);
    else if (!error || /E_SIGN_(EXPIRED|USED)/.test(error.message)) setS(null);
    else setErr(errorMessage(error));
  }

  return (
    <div className="relative min-h-dvh">
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4 pb-6">
        <header className="flex items-center justify-between gap-3 py-4">
          <div className="min-w-0 truncate text-lg font-bold text-fg">{s?.shop_name ?? t('proof.legend')}</div>
          <div className="flex shrink-0 items-center gap-1">
            <LangToggle />
            <ThemeToggle />
          </div>
        </header>
        {s === undefined ? (
          <Skeleton className="mt-2 h-64 w-full rounded-2xl" />
        ) : done ? (
          <div className="mt-2" data-testid="sign-page-thanks">
            <Alert tone="ok">
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-4" aria-hidden /> {t('proof.page.done')}
              </span>
            </Alert>
          </div>
        ) : s === null ? (
          <div className="mt-2" data-testid="sign-page-expired">
            <Alert tone="danger">{err ?? t('proof.page.expired')}</Alert>
          </div>
        ) : (
          <section className="glass edge-glow shadow-3 relative flex flex-1 flex-col gap-3 rounded-2xl p-4" data-testid="sign-page">
            <h1 className="text-xl font-semibold text-fg">{t(`proof.page.${s.kind}`)}</h1>
            <SigningArea className="min-h-[260px] flex-1" testid="sign-page" busy={busy} onDone={(png) => void send(png)} />
            {err && <Alert tone="danger">{err}</Alert>}
            <p className="flex items-center gap-1.5 text-2xs text-fg-3">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden /> {t('proof.until', { time: f.time(s.expires_at) })}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
