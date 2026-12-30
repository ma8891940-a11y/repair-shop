import { Fragment, forwardRef, useImperativeHandle, useRef, useState, useSyncExternalStore, type KeyboardEvent, type SelectHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './cn';

type Opt = { value: string; text: string; disabled: boolean; group: string; divider: boolean };
export type SelectMenuProps = SelectHTMLAttributes<HTMLSelectElement> & {
  /** خانة بحث جوه القايمة لو الاختيارات أكتر من العدد ده */
  searchOver?: number;
  wrapClassName?: string;
  /** السهم: من غيره لو جنبه أيقونة بتقول إنه بيتختار (مبدّل الفروع)، والمكان ضيق */
  chevron?: boolean;
};

// الموبايل: قايمة الموبايل نفسها لحد ما قايمة التطبيق من تحت تتجرب على موبايل حقيقي (كانت بتزحزح الشاشة الظاهرة في الاختبارات)
const PHONE = '(max-width: 639px)';
const onPhoneChange = (cb: () => void) => {
  const m = window.matchMedia(PHONE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const isPhone = () => window.matchMedia(PHONE).matches;

const readOptions = (s: HTMLSelectElement): Opt[] =>
  [...s.options].map((o) => ({
    value: o.value,
    text: o.text,
    disabled: o.disabled,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : '',
    divider: o.dataset.divider === 'true',
  }));

/**
 * قايمة الاختيار بشكل التطبيق في كل الشاشات. الـ select الأصلي فاضل (القيمة والعنوان وقارئ الشاشة والفورم)،
 * والقايمة نفسها Radix بألوان الثيم بدل قايمة المتصفح. على الموبايل: قايمة الموبايل نفسها.
 * `data-divider` على option = خط بعده.
 */
export const SelectMenu = forwardRef<HTMLSelectElement, SelectMenuProps>(function SelectMenu({ className, wrapClassName, searchOver = Infinity, chevron = true, children, onKeyDown, ...rest }, ref) {
  const { t, i18n } = useTranslation();
  const sel = useRef<HTMLSelectElement>(null);
  useImperativeHandle(ref, () => sel.current!);
  const [opts, setOpts] = useState<Opt[] | null>(null);
  const [q, setQ] = useState('');
  const phone = useSyncExternalStore(onPhoneChange, isPhone);
  const close = () => {
    setOpts(null);
    setQ('');
  };
  const open = () => {
    const s = sel.current!;
    if (s.matches(':disabled')) return;
    setOpts(readOptions(s));
  };
  const pick = (v: string) => {
    const s = sel.current!;
    if (s.value === v || ![...s.options].some((o) => o.value === v)) return;
    s.value = v;
    // input كمان: الـ Dialog بيعرف منه إن فيه تعديل ما اتحفظش
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const keys = (e: KeyboardEvent<HTMLSelectElement>) => {
    onKeyDown?.(e);
    if (e.key === 'Enter') {
      // بعد enterNav (على document): لو محدش خد Enter، القايمة بتاعتنا تفتح مش قايمة المتصفح
      const last = (ev: globalThis.KeyboardEvent) => {
        if (ev.defaultPrevented || ev.target !== sel.current) return;
        ev.preventDefault();
        open();
      };
      window.addEventListener('keydown', last, { once: true });
      // لو حد وقّف الحدث قبل window: ما يفضلش مستني ويفتح القايمة مع أول زرار بعدين
      setTimeout(() => window.removeEventListener('keydown', last), 0);
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || ![' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) return;
    e.preventDefault();
    open();
  };
  if (phone)
    return (
      <div className={cn('relative', wrapClassName ?? 'inline-block max-w-full')}>
        <select ref={sel} className={cn('appearance-none truncate', className)} onKeyDown={onKeyDown} {...rest}>
          {children}
        </select>
        {chevron && <ChevronDown className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden />}
      </div>
    );
  const searchable = !!opts && opts.length > searchOver;
  const needle = q.trim().toLowerCase();
  const shown = (opts ?? []).filter((o) => !needle || o.text.toLowerCase().includes(needle));
  return (
    <Menu.Root open={!!opts} onOpenChange={(v) => !v && close()} dir={i18n.dir() as 'rtl' | 'ltr'}>
      <div className={cn('relative cursor-pointer', wrapClassName ?? 'inline-block max-w-full')} title={rest.title} onClick={(e) => e.target !== sel.current && open()}>
        <Menu.Trigger asChild disabled>
          <span className="pointer-events-none absolute inset-0" aria-hidden />
        </Menu.Trigger>
        {/* اللمسة والضغطة للغلاف، فقايمة المتصفح ما بتفتحش */}
        <select ref={sel} className={cn('pointer-events-none appearance-none truncate', className)} onKeyDown={keys} aria-haspopup="menu" aria-expanded={!!opts} {...rest}>
          {children}
        </select>
        {chevron && <ChevronDown className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden />}
      </div>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          // الضغطة جوه القايمة ما توصلش للغلاف (React بيطلّع الأحداث من الـ Portal)
          onClick={(e) => e.stopPropagation()}
          // Esc بيقفل القايمة دايمًا: لو فيه tooltip مفتوح فوقها، Radix بيقفل الأعلى بس (الـ tooltip) والقايمة كانت بتفضل
          onKeyDown={(e) => e.key === 'Escape' && close()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            sel.current?.focus({ preventScroll: true });
          }}
          ref={(el: HTMLDivElement | null) => {
            if (!el || el.dataset.ready) return;
            el.dataset.ready = '1';
            // على اللمس: من غير تركيز على البحث عشان الكيبورد ما يفتحش لوحده
            const search = window.matchMedia('(pointer: fine)').matches ? el.querySelector<HTMLElement>('[data-select-search]') : null;
            // من غير تمرير: القايمة على الموبايل في آخر الصفحة، والتمرير للعنصر بيزحزح الشاشة الظاهرة وما بترجعش (الضغطات بتقع تحت مكانها)
            requestAnimationFrame(() => {
              const item = el.querySelector<HTMLElement>('[data-state=checked]');
              if (item) el.scrollTop = item.offsetTop - el.clientHeight / 2;
              (search ?? item)?.focus({ preventScroll: true });
            });
          }}
          aria-label={rest['aria-label'] ?? sel.current?.labels?.[0]?.textContent ?? undefined}
          className="select-menu z-[70] max-h-[min(60dvh,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[92vw] overflow-y-auto rounded-control border border-line-strong bg-overlay p-1 text-fg shadow-2"
          data-testid={rest['data-testid' as keyof typeof rest] ? `${String(rest['data-testid' as keyof typeof rest])}-menu` : 'select-menu'}
        >
          {searchable && (
            <input
              data-select-search
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  e.currentTarget.parentElement?.querySelector<HTMLElement>('[role=menuitemradio]')?.focus();
                }
                if (e.key === 'Enter' && shown[0]) {
                  e.preventDefault();
                  const first = shown.find((o) => !o.disabled);
                  if (first) pick(first.value);
                  close();
                }
                // الكتابة ما تتاخدش كبحث سريع من القايمة
                if (e.key !== 'Escape') e.stopPropagation();
              }}
              placeholder={t('nav.search')}
              aria-label={t('nav.search')}
              className="mb-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_var(--accent)]"
            />
          )}
          <Menu.RadioGroup value={sel.current?.value ?? ''} onValueChange={pick}>
            {shown.map((o, i) => (
              <Fragment key={`${o.value}-${i}`}>
                {o.group && o.group !== shown[i - 1]?.group && <Menu.Label className="px-2.5 py-1 text-xs text-fg-3">{o.group}</Menu.Label>}
                <Menu.RadioItem
                  value={o.value}
                  disabled={o.disabled}
                  // مع البحث: حركة الماوس ما تسرقش التركيز من الخانة
                  onPointerMove={(e) => searchable && e.preventDefault()}
                  onPointerLeave={(e) => searchable && e.preventDefault()}
                  className="flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 text-base text-fg outline-none hover:bg-accent-soft data-[disabled]:cursor-default data-[highlighted]:bg-accent-soft data-[state=checked]:font-semibold data-[disabled]:opacity-50 sm:min-h-8 sm:text-sm"
                >
                  <span className="flex size-4 shrink-0 items-center">
                    <Menu.ItemIndicator>
                      <Check className="size-4 text-accent" aria-hidden />
                    </Menu.ItemIndicator>
                  </span>
                  <span className="min-w-0 break-words">{o.text}</span>
                </Menu.RadioItem>
                {o.divider && !needle && <Menu.Separator className="my-1 h-px bg-line" />}
              </Fragment>
            ))}
          </Menu.RadioGroup>
          {!shown.length && <p className="px-2.5 py-2 text-sm text-fg-3">{t('lists.noMatch')}</p>}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
});
