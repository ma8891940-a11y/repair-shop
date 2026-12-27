/** خانة رقم في ملخص العدّ (المتوقع، والمعدود، والفرق) */
export function CountCell({ label, value, tone = 'text-fg' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md border border-glass-border bg-sunken/40 px-2 py-2">
      <div className="readout-label">{label}</div>
      <div className={`num mt-0.5 text-sm font-semibold ${tone}`}>{value}</div>
    </div>
  );
}
