// إشعارات على الجهاز (Web Push) — Supabase Edge Function (Deno)
//
// - مجاني: خدمات الإشعارات بتاعة المتصفحات مجانية. التشفير والتوقيع بـ Web Crypto (../_shared/webpush.ts)، والمنطق في ../_shared/pushHandler.ts من غير أي مكتبة.
// - مفاتيح VAPID في أسرار Supabase بس: VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY و VAPID_SUBJECT (mailto:...).
//   بتتعمل مرة واحدة بـ: npm run push:keys
// - مفاتيح Supabase الجديدة بس (SUPABASE_PUBLISHABLE_KEYS و SUPABASE_SECRET_KEYS): موجودين تلقائي جوه الدالة، والسري ما بيطلعش برّه أبدًا.
//
// الطلبات:
// - GET: المفتاح العام (الواجهة محتاجاه عشان تشترك). لو مفيش مفاتيح: E_PUSH_DISABLED، ولو المفتاحين مش من نفس التوليدة: E_PUSH_KEY_PAIR.
// - POST {"test": true, "endpoint": "..."} بتوكن المستخدم: إشعار تجربة لأجهزته هو بس.
// - POST {} بالهيدر x-cron-secret = PUSH_CRON_SECRET: بيبعت الإشعارات الجديدة لكل الأجهزة (كل ساعة من Supabase Cron).
//   كل إشعار بيتبعت مرة واحدة بس، وفي الوقت اللي صاحب المحل محدده بس (push_due في قاعدة البيانات).
//
// النشر: supabase functions deploy push --no-verify-jwt
import { handlePush } from '../_shared/pushHandler.ts';
import { TEXTS } from './texts.ts';

Deno.serve((req) => handlePush(req, { get: (k) => Deno.env.get(k) ?? '', texts: TEXTS }));
