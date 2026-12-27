// قبل أي تشغيل لاختبارات قاعدة البيانات: قاعدة الاختبار المحلية بتتنضف (من غير محلات ولا مستخدمين)،
// عشان النتايج تفضل سريعة وما تتأثرش بداتا تشغيلات قديمة. على أي قاعدة مش محلية ما بيعملش حاجة.
// تقدر تقفله بـ TEST_DB_RESET=0 (مثلًا لو عايز تبص على الداتا بعد اختبار).
import pg from 'pg';
import { isLocalDb, purgeAll } from './purgeCore';

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!isLocalDb(url)) return;
  // 0104: الملفات القديمة بتحرّك كاش من غير وردية، فالإلزام مقفول لكل الجلسات هنا.
  // shifts.test.ts بيرجّعه في جلسته ويختبر السلوك الافتراضي الحقيقي.
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query(`do $$ begin execute format('alter database %I set app.no_shift = %L', current_database(), 'on'); end $$`);
  // 0107: ونفس الفكرة لإثبات العميل (تجهيزات الملفات القديمة مش عن التوقيع). checklists وspec وsignatureRequests بيرجّعوه في جلستهم
  await db.query(`do $$ begin execute format('alter database %I set app.no_proof = %L', current_database(), 'on'); end $$`);
  await db.end();
  if (process.env.TEST_DB_RESET === '0') return;
  await purgeAll(url);
}
