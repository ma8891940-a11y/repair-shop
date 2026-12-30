// فك تشفير إشعار من ناحية الجهاز (RFC 8291 §3.4) بمفتاح الجهاز في مثال الـ RFC. للاختبارات بس
import { b64urlDecode, b64urlEncode } from '../../supabase/functions/_shared/webpush';

const UA_PUBLIC = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const UA_PRIVATE = 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94';
const UA_AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';
const enc = new TextEncoder();
const ab = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
const hmac = async (k: Uint8Array, d: Uint8Array) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', ab(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), ab(d)));
const hk = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => (await hmac(await hmac(s, ikm), new Uint8Array([...info, 1]))).slice(0, n);

export async function openPush(a: Uint8Array): Promise<string> {
  const asPub = a.slice(21, 21 + a[20]);
  const uaPub = b64urlDecode(UA_PUBLIC);
  const uaPriv = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64urlEncode(uaPub.slice(1, 33)), y: b64urlEncode(uaPub.slice(33)), d: UA_PRIVATE }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const asKey = await crypto.subtle.importKey('raw', ab(asPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPriv, 256));
  const ikm = await hk(b64urlDecode(UA_AUTH), shared, new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPub, ...asPub]), 32);
  const cek = await hk(a.slice(0, 16), ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hk(a.slice(0, 16), ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', ab(cek), 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(nonce) }, key, ab(a.slice(21 + a[20]))));
  // آخر بايت علامة نهاية الرسالة
  if (plain.at(-1) !== 2) throw new Error('bad record end');
  return new TextDecoder().decode(plain.slice(0, -1));
}
