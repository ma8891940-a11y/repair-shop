import { useEffect, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { dmyToIso, isoToDmy, typeDmy } from '../lib/datetime';
import { localeTag } from '../i18n/format';
import type { Lang } from '../i18n';
import { Input } from './Field';
import { Dialog } from './Dialog';
import { cn } from './cn';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * تاريخ بيتكتب ويتعرض dd/mm/yyyy (زي الإيصال) مهما كانت لغة الجهاز (خانة date بتاعة المتصفح بتعرض mm/dd/yyyy على أجهزة كتير).
 * value وonChange بـ yyyy-mm-dd زي الأول؛ والكتابة الناقصة أو الغلط بتطلع زي ما هي (فالتحقق اللي برا بيرفضها)، والفاضي = ''.
 * جنبها زرار نتيجة بيفتح شهر تختار منه (onPick: بعد الاختيار من النتيجة، للخانات اللي بتتحفظ لما تسيبها).
 */
export function DateInput({ value, onChange, onPick, ...rest }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void; onPick?: (iso: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(() => isoToDmy(value));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (value === '') setText('');
    else if (ISO.test(value)) setText((x) => (dmyToIso(x) === value ? x : isoToDmy(value)));
    else setText(typeDmy(value)); // كتابة ناقصة راجعة من مسودة الاستلام
  }, [value]);
  const testid = (rest as { 'data-testid'?: string })['data-testid'];
  return (
    <>
      <Input
        {...rest}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        maxLength={10}
        placeholder="dd/mm/yyyy"
        value={text}
        onChange={(e) => {
          const x = typeDmy(e.target.value);
          setText(x);
          onChange(x === '' ? '' : (dmyToIso(x) ?? x));
        }}
        leading={
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={rest.disabled}
            aria-label={t('common.pickDate')}
            title={t('common.pickDate')}
            className="grid size-11 shrink-0 place-items-center rounded-control border border-line-strong bg-surface text-fg-2 transition-colors duration-150 hover:border-fg-2 hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--accent-soft)] disabled:opacity-60"
            data-testid={testid ? `${testid}-cal` : undefined}
          >
            <CalendarDays className="size-4" aria-hidden />
          </button>
        }
      />
      <Dialog open={open} onOpenChange={setOpen} title={t('common.pickDate')} guard={false} className="max-w-[22rem]">
        {open && (
          <MonthGrid
            selected={ISO.test(value) ? value : null}
            onPick={(iso) => {
              setText(isoToDmy(iso));
              onChange(iso);
              setOpen(false);
              onPick?.(iso);
            }}
          />
        )}
      </Dialog>
    </>
  );
}

/** شهر واحد (الأسبوع بيبدأ السبت)، وأسهم للشهر اللي فات والجاي. السنين من 2000 لـ 2099 بس (زي التحقق) */
function MonthGrid({ selected, onPick }: { selected: string | null; onPick: (iso: string) => void }) {
  const { t, i18n } = useTranslation();
  const tag = localeTag((i18n.language === 'en' ? 'en' : 'ar') as Lang);
  const now = new Date();
  const today = isoOf(now.getFullYear(), now.getMonth(), now.getDate());
  const start = selected ?? today;
  const [ym, setYm] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const move = (d: number) => setYm(({ y, m }) => ({ y: y + Math.floor((m + d) / 12), m: (((m + d) % 12) + 12) % 12 }));
  const first = new Date(Date.UTC(ym.y, ym.m, 1));
  const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 1) % 7; // السبت = 0
  const wd = new Intl.DateTimeFormat(tag, { weekday: 'narrow', timeZone: 'UTC' });
  const heads = Array.from({ length: 7 }, (_, i) => wd.format(new Date(Date.UTC(2026, 0, 3 + i)))); // 3 يناير 2026 سبت
  const title = new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const canPrev = ym.y > 2000 || ym.m > 0;
  const canNext = ym.y < 2099 || ym.m < 11;
  const arrow = 'grid size-11 place-items-center rounded-control text-fg-2 hover:bg-sunken hover:text-fg disabled:opacity-40';
  return (
    <div className="flex flex-col gap-2" data-testid="date-picker">
      <div className="flex items-center justify-between">
        {/* في العربي "اللي فات" يمين: السهم بيشاور ناحية اتجاه القراية */}
        <button type="button" className={arrow} onClick={() => move(-1)} disabled={!canPrev} aria-label={t('common.prevMonth')} data-testid="date-picker-prev">
          <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
        </button>
        <div className="text-sm font-semibold text-fg" data-testid="date-picker-month">
          {title}
        </div>
        <button type="button" className={arrow} onClick={() => move(1)} disabled={!canNext} aria-label={t('common.nextMonth')} data-testid="date-picker-next">
          <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="grid">
        {heads.map((h, i) => (
          <div key={i} className="py-1 text-2xs text-fg-3" aria-hidden>
            {h}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`e${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const iso = isoOf(ym.y, ym.m, i + 1);
          const on = iso === selected;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onPick(iso)}
              aria-label={isoToDmy(iso)}
              aria-pressed={on}
              className={cn(
                'num h-11 rounded-control text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--accent-soft)]',
                on ? 'bg-accent font-semibold text-on-accent' : 'text-fg hover:bg-sunken',
                !on && iso === today && 'border border-accent',
              )}
              data-testid={`date-picker-day-${iso}`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
