import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { rpc } from './ledgerApi';

/**
 * إثبات العميل في الاستلام والتسليم: واحد بالظبط من تلات طرق (0106 و0107).
 * الموقع بيتنشر قبل ما ملفات SQL تتشغّل، فكل الشاشات بتسأل proof_caps الأول وما بتبعتش غير اللي القاعدة تعرفه.
 */
export type ProofKind = 'typed' | 'drawn' | 'remote';
export type ProofEvent = 'intake' | 'delivery';
export interface ProofValue {
  signature: string | null;
  kind: ProofKind;
  name: string;
  /** علامة الموافقة جنب الاسم المكتوب (في الشاشة بس) */
  agreed: boolean;
}
export const EMPTY_PROOF: ProofValue = { signature: null, kind: 'drawn', name: '', agreed: false };

export function proofReady(p: ProofValue): boolean {
  if (p.kind !== 'typed') return !!p.signature;
  const n = p.name.trim().length;
  return p.agreed && n >= 2 && n <= 120;
}

export interface ProofCaps {
  schema: boolean;
  rpc: boolean;
  remote: boolean;
}
const NO_CAPS: ProofCaps = { schema: false, rpc: false, remote: false };
const KEY = 'proof-caps';
const missing = (e: unknown) => (e as { code?: string } | null)?.code === 'PGRST202';
const says = (e: unknown, code: string) => String((e as { message?: string } | null)?.message ?? '').includes(code);

// آخر رد معروف محفوظ على الجهاز: من غير نت الاسم المكتوب لازم يفضل شغال
function saved(): ProofCaps {
  try {
    return { ...NO_CAPS, ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ProofCaps> | null) };
  } catch {
    return NO_CAPS;
  }
}
let asked: Promise<ProofCaps> | null = null;
const watchers = new Set<(c: ProofCaps) => void>();

/** سؤال واحد لكل تحميل للبرنامج، وfresh بيسأل تاني (بعد أي PGRST202) */
export function probeProof(fresh = false): Promise<ProofCaps> {
  if (!asked || fresh)
    asked = (async () => {
      const { data, error } = await supabase.rpc('proof_caps');
      if (error && !missing(error)) {
        asked = null; // نت مقطوع مثلًا: السؤال بيتعاد في الشاشة الجاية
        return saved();
      }
      const caps = error ? NO_CAPS : { ...NO_CAPS, ...(data as Partial<ProofCaps>) };
      try {
        localStorage.setItem(KEY, JSON.stringify(caps));
      } catch {
        /* التخزين مقفول */
      }
      watchers.forEach((w) => w(caps));
      return caps;
    })();
  return asked;
}

export function useProofCaps(): ProofCaps {
  const [caps, setCaps] = useState(saved);
  useEffect(() => {
    let live = true;
    watchers.add(setCaps);
    void probeProof().then((c) => live && setCaps(c));
    return () => {
      live = false;
      watchers.delete(setCaps);
    };
  }, []);
  return caps;
}

/** أعمدة الإثبات للحفظ المباشر. قبل 0106: الصورة بس */
export function proofColumns(ev: ProofEvent, p: ProofValue, caps: ProofCaps): Record<string, string | null> {
  const typed = p.kind === 'typed';
  const sig = { [`${ev}_signature`]: typed ? null : p.signature };
  return caps.schema ? { ...sig, [`${ev}_attestation`]: p.kind, [`${ev}_attestation_name`]: typed ? p.name.trim() : null } : sig;
}
/** اللي بيتسجل في الطابور من غير نت: كامل دايمًا مهما كان المحفوظ عن القاعدة، وقاعدة أقدم من 0106 بيتعامل معاها runItem */
export const queuedProof = (ev: ProofEvent, p: ProofValue) => proofColumns(ev, p, { ...NO_CAPS, schema: true });
const proofArgs = (p: ProofValue | null) =>
  p ? { p_signature: p.kind === 'typed' ? null : p.signature, p_attestation: p.kind, p_name: p.kind === 'typed' ? p.name.trim() : null } : {};

/** الدالة لسه ما ظهرتش لـ PostgREST: محاولة تانية بعد ثانيتين */
async function twice(call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (e) {
    if (!missing(e)) throw e;
    void probeProof(true);
    await new Promise((ok) => setTimeout(ok, 2000));
    await call();
  }
}

/** قبل 0107: التسليم الأول وبعده الإثبات. لو الإثبات ما اتحفظش: E_PROOF_UNSAVED، ونفس الزرار بيكمّله */
async function saveProof(id: string, p: ProofValue, caps: ProofCaps): Promise<void> {
  const { error } = await supabase.from('devices').update(proofColumns('delivery', p, caps)).eq('id', id);
  if (error) {
    console.warn('delivery proof not saved:', error.message);
    throw { message: 'E_PROOF_UNSAVED' };
  }
}

/** التسليم العادي. proof = null: الجهاز عليه إثبات من تسليم قديم وما بيتغيّرش */
export async function deliverDevice(id: string, proof: ProofValue | null, caps: ProofCaps): Promise<void> {
  if (caps.rpc) {
    try {
      return await twice(() => rpc('deliver_device', { p_device: id, ...proofArgs(proof) }));
    } catch (e) {
      if (!missing(e)) throw e;
    }
    const { error } = await supabase.from('devices').update({ status: 'delivered', ...(proof ? proofColumns('delivery', proof, caps) : {}) }).eq('id', id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from('devices').update({ status: 'delivered' }).eq('id', id);
  if (error) {
    // 0107 اتشغّل والبرنامج مفتوح: بنسأل تاني ونكمّل بالطريقة الجديدة
    if (says(error, 'E_SIGNATURE_REQUIRED')) {
      const now = await probeProof(true);
      if (now.rpc) return deliverDevice(id, proof, now);
    }
    throw error;
  }
  if (proof) await saveProof(id, proof, caps);
}

/** التسليم بالآجل. delivered = الجهاز اتسلّم في محاولة قبل كده والإثبات بس اللي ناقص */
export async function deliverOnCredit(id: string, proof: ProofValue | null, caps: ProofCaps, delivered: boolean): Promise<void> {
  if (caps.rpc && !delivered) {
    try {
      return await twice(() => rpc('deliver_on_credit', { p_device: id, ...proofArgs(proof) }));
    } catch (e) {
      throw missing(e) ? { message: 'E_RELOAD_PAGE' } : e;
    }
  }
  if (!delivered) {
    try {
      await rpc('deliver_on_credit', { p_device: id });
    } catch (e) {
      if (says(e, 'E_SIGNATURE_REQUIRED')) {
        const now = await probeProof(true);
        if (now.rpc) return deliverOnCredit(id, proof, now, false);
      }
      throw e;
    }
  }
  if (proof) await saveProof(id, proof, caps);
}
