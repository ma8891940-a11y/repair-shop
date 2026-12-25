import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CircleHelp } from 'lucide-react';
import { Dialog } from '../ui/Dialog';

/** الشاشة الحالية من الرابط */
export function screenOf(pathname: string): string {
  const p = pathname.replace(/^\/+/, '');
  if (!p) return 'dashboard';
  if (p.startsWith('devices/')) return 'device';
  const first = p.split(/[/?]/)[0];
  if (first === 'finance' || first === 'drawer') return 'finance';
  if (first === 'opening') return 'inventory';
  return ['intake', 'devices', 'customers', 'inventory', 'reports', 'partners', 'settings', 'work'].includes(first) ? first : 'other';
}

/** الكمبيوتر (md وأكبر) ولا الموبايل */
function useWide(): boolean {
  const q = '(min-width: 768px)';
  const [wide, setWide] = useState(() => (typeof window.matchMedia === 'function' ? window.matchMedia(q).matches : true));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(q);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * زرار "?" في كل شاشة: شرح الشاشة دي (مكتوب جاهز، شغال من غير نت دايمًا).
 * placement: على الكمبيوتر زرار عايم تحت، وعلى الموبايل زرار في الشريط اللي فوق
 * (عشان ما يغطيش أزرار الصفحة اللي تحت، والشريط السفلي موجود أصلًا).
 */
export function ScreenHelp({ placement }: { placement: 'float' | 'header' }) {
  const wide = useWide();
  if ((placement === 'float') !== wide) return null;
  return <ScreenHelpInner placement={placement} />;
}

function ScreenHelpInner({ placement }: { placement: 'float' | 'header' }) {
  const { t } = useTranslation();
  const location = useLocation();
  const screen = screenOf(location.pathname);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('screenHelp.button')}
        title={t('screenHelp.button')}
        className={
          placement === 'float'
            ? 'glass fixed bottom-4 end-4 z-20 grid size-10 place-items-center rounded-full text-fg-2 shadow-2 transition-[color,transform] hover:text-accent active:scale-95 print:hidden'
            : 'grid size-9 place-items-center rounded-md text-fg-2 transition-colors hover:text-accent print:hidden'
        }
        data-testid="screen-help"
      >
        <CircleHelp className="size-5" aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen} title={t('screenHelp.title')} guard={false} description={t(`screenHelp.names.${screen}`)} className="w-[min(94vw,520px)]">
        <div className="whitespace-pre-wrap rounded-md border border-glass-border bg-sunken/40 p-3 text-sm text-fg-2" data-testid="screen-help-text" data-screen={screen}>
          {t(`screenHelp.help.${screen}`)}
        </div>
      </Dialog>
    </>
  );
}
