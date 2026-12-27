import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PenLine, QrCode } from 'lucide-react';
import { EMPTY_PROOF, proofReady, type ProofCaps, type ProofEvent, type ProofKind, type ProofValue } from '../app/proof';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { Field, Input } from './Field';
import { SignatureFullScreen } from './SignatureFullScreen';
import { SignRequestDialog } from './SignRequestDialog';
import { useOnline } from './useOnline';
import { cn } from './cn';

export interface ProofHandle {
  /** زرار الحفظ أو التسليم والتوقيع لسه مش موجود: بيفتح الشاشة المناسبة، وأول ما التوقيع يوصل بيكمّل لوحده (onProof) */
  start: () => void;
}

/** زرار الحفظ يتقفل إمتى: الاسم ناقص، أو التوقيع من الموبايل محتاج نت */
export function useProofBlocked(v: ProofValue): boolean {
  const online = useOnline();
  return !proofReady(v) && (v.kind === 'typed' || (v.kind === 'remote' && !online));
}

/** طريقة إثبات العميل: اسمه، أو توقيعه على الشاشة، أو من موبايله. نفس المكوّن في الاستلام والتسليم والتسليم بالآجل */
export const ProofPicker = forwardRef<ProofHandle, { event: ProofEvent; deviceId: string; caps: ProofCaps; value: ProofValue; onChange: (v: ProofValue) => void; onProof: (v: ProofValue) => void }>(function ProofPicker(
  { event, deviceId, caps, value, onChange, onProof },
  ref,
) {
  const { t } = useTranslation();
  const online = useOnline();
  const group = useId();
  const [screen, setScreen] = useState<'drawn' | 'remote' | null>(null);
  const auto = useRef(false);
  const open = (byButton: boolean) => {
    auto.current = byButton;
    if (value.kind !== 'typed') setScreen(value.kind);
  };
  useImperativeHandle(ref, () => ({ start: () => open(true) }));
  const got = (kind: ProofKind, signature: string) => {
    const v = { ...EMPTY_PROOF, kind, signature };
    setScreen(null);
    onChange(v);
    if (auto.current) onProof(v);
  };
  const title = t(event === 'intake' ? 'signature.title' : 'signature.delivery');
  const kinds = (['typed', 'drawn', 'remote'] as const).filter((k) => k !== 'remote' || caps.remote);

  return (
    <div className="flex flex-col gap-3" data-testid="proof-picker">
      {caps.schema && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs text-fg-2">{t('proof.legend')}</legend>
          {kinds.map((k) => (
            <label key={k} className={cn('flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm text-fg', value.kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong')}>
              <input type="radio" name={group} value={k} checked={value.kind === k} onChange={() => onChange({ ...EMPTY_PROOF, kind: k })} className="size-4 shrink-0 accent-accent" />
              {t(`proof.${k}`)}
            </label>
          ))}
        </fieldset>
      )}
      {value.kind === 'typed' ? (
        <div className="flex flex-col gap-2">
          <Field label={t('proof.name')} required>
            <Input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} autoComplete="off" maxLength={120} data-testid="proof-name-input" />
          </Field>
          <Checkbox checked={value.agreed} onChange={(agreed) => onChange({ ...value, agreed })} label={t(`proof.agree.${event}`)} />
          {!proofReady(value) && (
            <p className="text-xs text-fg-2" role="alert">
              {t('proof.typedMissing')}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          {value.signature && <img src={value.signature} alt={title} className="h-24 max-w-full rounded-md border border-line bg-white object-contain p-2" data-testid="proof-preview" />}
          {value.kind === 'drawn' ? (
            <Button icon={<PenLine className="size-4" />} onClick={() => open(false)} data-testid="sign-open">
              {t(value.signature ? 'proof.again' : 'proof.open')}
            </Button>
          ) : (
            <>
              <Button icon={<QrCode className="size-4" />} disabled={!online} title={online ? undefined : t('proof.needOnline')} onClick={() => open(false)} data-testid="sign-qr-open">
                {t(value.signature ? 'proof.again' : 'proof.showCode')}
              </Button>
              {!online && (
                <p className="text-xs text-warn" role="alert">
                  {t('proof.needOnline')}
                </p>
              )}
            </>
          )}
        </div>
      )}
      <SignatureFullScreen open={screen === 'drawn'} title={title} onDone={(png) => got('drawn', png)} onCancel={() => setScreen(null)} />
      <SignRequestDialog open={screen === 'remote'} deviceId={deviceId} event={event} onClose={() => setScreen(null)} onSigned={(png) => got('remote', png)} />
    </div>
  );
});
