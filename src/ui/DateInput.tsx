import { useEffect, useState, type ComponentProps } from 'react';
import { dmyToIso, isoToDmy, typeDmy } from '../lib/datetime';
import { Input } from './Field';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * تاريخ بيتكتب ويتعرض dd/mm/yyyy (زي الإيصال) مهما كانت لغة الجهاز (خانة date بتاعة المتصفح بتعرض mm/dd/yyyy على أجهزة كتير).
 * value وonChange بـ yyyy-mm-dd زي الأول؛ والكتابة الناقصة أو الغلط بتطلع زي ما هي (فالتحقق اللي برا بيرفضها)، والفاضي = ''.
 */
export function DateInput({ value, onChange, ...rest }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(() => isoToDmy(value));
  useEffect(() => {
    if (value === '') setText('');
    else if (ISO.test(value)) setText((t) => (dmyToIso(t) === value ? t : isoToDmy(value)));
    else setText(typeDmy(value)); // كتابة ناقصة راجعة من مسودة الاستلام
  }, [value]);
  return (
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
        const t = typeDmy(e.target.value);
        setText(t);
        onChange(t === '' ? '' : (dmyToIso(t) ?? t));
      }}
    />
  );
}
