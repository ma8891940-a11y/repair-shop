/** البلاد المدعومة: اختيار البلد بيملا العملة والمنطقة الزمنية وكود الموبايل تلقائيًا */
export const REGIONS = {
  EG: { currency: 'EGP', tz: 'Africa/Cairo', dial: '+20' },
  SA: { currency: 'SAR', tz: 'Asia/Riyadh', dial: '+966' },
  AE: { currency: 'AED', tz: 'Asia/Dubai', dial: '+971' },
  KW: { currency: 'KWD', tz: 'Asia/Kuwait', dial: '+965' },
  QA: { currency: 'QAR', tz: 'Asia/Qatar', dial: '+974' },
  JO: { currency: 'JOD', tz: 'Asia/Amman', dial: '+962' },
} as const;
export type Country = keyof typeof REGIONS;
/**
 * البلاد اللي بتظهر في التسجيل. الاستلام بيقبل أرقام مصر بس (src/lib/phone.ts)، والقروش خانتين،
 * فالباقي مخفي لحد ما ندعمه (K7). المحلات اللي مسجلة بيهم من قبل زي ما هي. الرجوع: زوّد الكود هنا.
 */
export const COUNTRIES: readonly Country[] = ['EG'];

export const PAYMENT_METHODS = ['cash', 'card', 'bank_transfer', 'wallet', 'instapay', 'installments'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
