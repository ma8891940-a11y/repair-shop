// فحص صحة بسيط: هل القاعدة بترد؟ بيرجع 200 لما بترد، و503 لما ما بتردش.
// من غير تسجيل دخول، ومن غير أي بيانات محل، ومن غير أي مفاتيح في الرد أو في اللوج.

type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

const TIMEOUT_MS = 5000;

export default async function handler(_req: unknown, res: Res) {
  res.setHeader('cache-control', 'no-store');

  const url = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    res.status(503).json({ ok: false, db: 'unknown', reason: 'not_configured' });
    return;
  }

  try {
    // أرخص نداء بيلمس Postgres فعلًا: دالة بترجع null، ومتاحة للـ anon.
    // مفيش أي قراءة لبيانات محل، ومفيش كتابة.
    const r = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/current_shop_id`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) {
      res.status(503).json({ ok: false, db: 'down', status: r.status });
      return;
    }
    res.status(200).json({ ok: true, db: 'up' });
  } catch {
    // الشبكة أو المهلة: القاعدة مش بترد
    res.status(503).json({ ok: false, db: 'down' });
  }
}
