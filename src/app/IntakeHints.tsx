import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { intakeHints, type IssueHint, type PastDevice } from '../lib/localHints';
import { useFormat } from '../i18n/format';

/** الاستلام: أكتر أعطال الموديل ده في المحل ومتوسط تكلفتها. الاقتراح بيتحط في الفورم بدوسة بس */
export function IntakeHints({ brand, model, onApply }: { brand: string; model: string; onApply: (v: { issue: string; cost: number | null }) => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [hints, setHints] = useState<IssueHint[]>([]);
  useEffect(() => {
    if (!brand || model.trim().length < 2) return setHints([]);
    let live = true;
    const tm = setTimeout(async () => {
      // العطل من جدول الأجهزة، والتكلفة النهائية من القايمة (نفس اللي الاستقبال بيشوفه)
      const { data: devs } = await supabase.from('devices').select('id, brand, model, issue').is('deleted_at', null).ilike('model', model.trim()).limit(300);
      const rows = (devs ?? []) as { id: string; brand: string; model: string; issue: string | null }[];
      const { data: costs } = rows.length ? await supabase.from('devices_list').select('id, final_cost').in('id', rows.map((r) => r.id)) : { data: [] };
      const cost = new Map(((costs ?? []) as { id: string; final_cost: number | null }[]).map((c) => [c.id, c.final_cost == null ? null : Number(c.final_cost)]));
      const past: PastDevice[] = rows.map((r) => ({ brand: r.brand, model: r.model, issue: r.issue, final_cost: cost.get(r.id) ?? null }));
      if (live) setHints(intakeHints(past, brand, model));
    }, 350);
    return () => {
      live = false;
      clearTimeout(tm);
    };
  }, [brand, model]);
  if (!brand || model.trim().length < 2 || !hints.length) return null;

  return (
    <div className="flex flex-col gap-1.5" data-testid="intake-hints">
      <div className="flex items-center gap-1.5 text-2xs text-fg-3">
        <History className="size-3.5" aria-hidden /> {t('intake.hints')}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {hints.map((h) => (
          <button
            key={h.issue}
            type="button"
            onClick={() => onApply({ issue: h.issue, cost: h.cost })}
            className="h-7 rounded-sm border border-line px-2.5 text-xs text-fg-2 transition-[border-color,color] hover:border-accent hover:text-fg"
            data-testid="intake-hint"
          >
            {h.issue}
            <span className="ms-1.5 text-fg-3">
              ×{f.number(h.count)}
              {h.cost != null && ` · ${f.money(h.cost)}`}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
