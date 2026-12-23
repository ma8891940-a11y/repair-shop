import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageUp, Trash2 } from 'lucide-react';
import { useMe } from '../../app/auth';
import { useBgUrl } from '../../app/print/engine';
import { supabase } from '../../lib/supabase';
import { errorMessage } from '../../lib/errors';
import { prepareBackground } from '../../lib/printBackground';
import type { PrintLayout } from '../../lib/printLayout';
import { Button } from '../../ui/Button';
import { Alert } from '../../ui/Feedback';
import { cn } from '../../ui/cn';

type Bg = NonNullable<PrintLayout['bg']>;

/**
 * 50.7ب: تصميم من بره (صورة الستيكر أو الفاتورة): PNG أو JPG بس.
 * المتصفح بيتأكد من محتوى الملف (مش الاسم) ومن إن أبعاده بنسبة الورقة، وبيعيد رسمه (أي حاجة مخفية بتتشال).
 * والسيرفر: المكان (print-backgrounds) بيقبل image/png وimage/jpeg بس ولحد 2 ميجا، وفحص القالب (0089) بيرفض صورة مش بنسبة الورقة.
 * "ورق مطبوع جاهز" = الصورة للمعاينة بس والطابعة بتطبع البيانات، و"ورق فاضي" = الصورة والبيانات مع بعض.
 */
export function BackgroundPicker({ paper, bg, onChange, full = false }: { paper: { w: number; h: number } | null; bg: Bg | null | undefined; onChange: (bg: Bg | null) => void; /** «تصميم كامل» (الستيكر بس) */ full?: boolean }) {
  const { t } = useTranslation();
  const { shop } = useMe();
  const url = useBgUrl(shop.id, bg?.file);
  const input = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  // النتيجة بتتجاهل لو القالب اتغيّر وقت الرفع (الشاشة بتتعمل من جديد لكل قالب بـ key)
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  async function pick(file: File) {
    if (lock.current || !paper) return;
    lock.current = true;
    setBusy(true);
    setErr(null);
    try {
      const p = await prepareBackground(file, paper);
      const name = `${crypto.randomUUID()}.${p.type}`;
      const { error } = await supabase.storage.from('print-backgrounds').upload(`${shop.id}/${name}`, p.blob, { contentType: p.type === 'png' ? 'image/png' : 'image/jpeg', upsert: false });
      if (error) throw error;
      if (!alive.current) return;
      onChange({ file: name, stock: bg?.stock ?? 'blank', w: p.w, h: p.h });
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof Error ? e.message : '';
      // المقاس المطلوب في الرسالة (بالمللي ومثال بالبكسل)
      setErr(code === 'E_BG_RATIO' ? t('printers.bg.ratio', { w: paper.w, h: paper.h, pw: paper.w * 10, ph: paper.h * 10 }) : errorMessage(e));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 rounded-md border border-glass-border p-2" data-testid="tpl-bg">
      <legend className="px-1 text-xs text-fg-2">{t('printers.bg.title')}</legend>
      <p className="text-2xs text-fg-3" data-testid="tpl-bg-hint">{paper ? t('printers.bg.hint', { w: paper.w, h: paper.h }) : t('printers.bg.needPaper')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" tabIndex={-1} onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])} data-testid="tpl-bg-file" aria-label={t('printers.bg.upload')} />
        <Button size="sm" variant="ghost" icon={<ImageUp className="size-4" />} needsNet loading={busy} disabled={!paper} onClick={() => input.current?.click()} data-testid="tpl-bg-upload">
          {bg ? t('printers.bg.replace') : t('printers.bg.upload')}
        </Button>
        {bg && (
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => onChange(null)} data-testid="tpl-bg-remove">
            {t('printers.bg.remove')}
          </Button>
        )}
      </div>
      {bg && (
        <div className="flex flex-wrap items-center gap-3">
          {url ? <img src={url} alt="" className="h-16 w-auto rounded border border-line bg-white" data-testid="tpl-bg-thumb" /> : <span className="h-16 w-12 rounded border border-line" />}
          <div className="flex flex-col gap-1 text-sm" role="radiogroup" aria-label={t('printers.bg.stock')}>
            {((full ? ['blank', 'preprinted', 'full'] : ['blank', 'preprinted']) as Bg['stock'][]).map((k) => (
              <label key={k} className={cn('flex cursor-pointer items-center gap-2', bg.stock === k ? 'text-fg' : 'text-fg-2')}>
                <input type="radio" name="bg-stock" checked={bg.stock === k} onChange={() => onChange({ ...bg, stock: k })} data-testid={`tpl-bg-${k}`} />
                {t(`printers.bg.${k}`)}
              </label>
            ))}
          </div>
        </div>
      )}
      {bg?.stock === 'full' && (
        <div data-testid="tpl-bg-full-warn">
          <Alert tone="warn">{t('printers.bg.fullWarn')}</Alert>
        </div>
      )}
      {err && (
        <div data-testid="tpl-bg-error">
          <Alert tone="danger">{err}</Alert>
        </div>
      )}
    </fieldset>
  );
}
