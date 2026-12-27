import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import type { Device } from '../../lib/types';
import type { ProofEvent } from '../proof';

export type ProofNames = Partial<Record<ProofEvent, string>>;

/** الأسماء المكتوبة في جدول لوحدها (صاحب المحل والاستقبال بس). ما بنسألش عنها غير لو الجهاز عليه اسم مكتوب */
export async function loadProofNames(d: Pick<Device, 'id' | 'intake_attestation' | 'delivery_attestation'>): Promise<ProofNames> {
  if (d.intake_attestation !== 'typed' && d.delivery_attestation !== 'typed') return {};
  const { data, error } = await supabase.from('device_proof_names').select('kind, name').eq('device_id', d.id);
  // الورقة ما تتطبعش ناقصة الاسم في سكوت: الشاشة بتعرض الخطأ
  if (error) throw error;
  return Object.fromEntries(((data ?? []) as { kind: ProofEvent; name: string }[]).map((x) => [x.kind, x.name]));
}

export const hasProof = (d: Device, ev: ProofEvent) => !!(d[`${ev}_signature`] || d[`${ev}_attestation`]);

/** إثبات العميل على الورق: الصورة وتحتها الطريقة، أو سطر بالاسم. التوقيعات القديمة (من غير طريقة): الصورة بس زي ما كانت */
export function ProofMark({ d, event, names, imgClass }: { d: Device; event: ProofEvent; names: ProofNames; imgClass: string }) {
  const { t } = useTranslation();
  const route = d[`${event}_attestation`];
  const sig = d[`${event}_signature`];
  if (route === 'typed')
    return (
      <div className="mt-1" data-testid={`proof-${event}`}>
        {/* اللي مالوش صلاحية يشوف الاسم: السطر من غيره */}
        {names[event] ? t(`proof.print.${event}`, { name: names[event] }) : t(`proof.print.${event}NoName`)}
      </div>
    );
  return (
    <div data-testid={`proof-${event}`}>
      {sig && <img src={sig} alt="" className={imgClass} />}
      {route && <div className="text-[10px]">{t(`proof.print.${route}`)}</div>}
    </div>
  );
}
