import { normalizeEgyptPhone, toInternational } from './phone';

export const TEMPLATE_KEYS = ['received', 'status', 'approval', 'ready', 'reminder', 'delivered', 'debt', 'marketing'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export const PLACEHOLDERS = ['name', 'order', 'device', 'status', 'cost', 'link', 'shop', 'tech', 'days', 'warranty', 'balance', 'eta'] as const;
export type Vars = Partial<Record<(typeof PLACEHOLDERS)[number], string>>;

// علامات ترقيم مش كلام (بالرموز عشان فحص "مفيش عربي في الكود"): الفاصلة والفاصلة المنقوطة، وعلامة الاستفهام
const COMMAS = '\u060C,\u061B;';
const STOPS = '.!?\u061F';

/**
 * من غير مدة متوقعة أو من غير تكلفة: الجملة اللي فيها المتغير الفاضي بتتشال.
 * لو نفس الجملة فيها متغير تاني، بيتشال الجزء اللي بين الفواصل بس. والجزء اللي فيه {link} بيفضل (العميل محتاج الرابط) ومن غير مكان المتغير.
 */
function dropEmpty(body: string, key: 'eta' | 'cost'): string {
  const v = `{${key}}`;
  // التكلفة ساعات بتتفصل عن اللي جنبها بشرطة أو خط مش بفاصلة
  const seps = key === 'cost' ? `${COMMAS}|\u2022\u2013-` : COMMAS;
  const split = (text: string, ends: string) => text.match(new RegExp(`.+?(?:[${ends}]+(?=\\s|$)|$)\\s*`, 'g')) ?? [];
  const blank = (x: string) => x.replace(new RegExp(`\\s*\\(\\s*\\{${key}\\}\\s*\\)|\\s*\\{${key}\\}`, 'g'), '');
  const sentence = (s: string) => {
    if (!s.includes(v)) return s;
    // التكلفة: الكلام اللي بعد الفاصلة بيفضل حتى لو مفيش متغير تاني
    if (key === 'eta' && !/\{(?!eta\})\w+\}/.test(s)) return '';
    const parts = split(s, seps);
    const gone = (x: string) => x.includes(v) && !x.includes('{link}');
    const kept = blank(parts.filter((x) => !gone(x)).join(''));
    // آخر جزء اتشال: الفاصلة اللي قبله بتتشال، وعلامة آخر الجملة بتفضل
    return kept && gone(parts.at(-1)!) ? kept.replace(new RegExp(`[${seps}]\\s*$`), '') + new RegExp(`[${STOPS}]*\\s*$`).exec(s)![0] : kept;
  };
  const out = body
    .split(/\r?\n/)
    .flatMap((line) => (line.includes(v) ? split(line, STOPS).map(sentence).join('').trim() || [] : line))
    .join('\n');
  // القالب كله كان الجملة دي: ما نبعتش رسالة فاضية
  return out.trim() ? out : blank(body);
}

/** بيملا القالب: {name} و{order}... وأي متغير مش موجود بيتشال من غير ما يسيب أقواس */
export function fillTemplate(body: string, vars: Vars): string {
  // من غير رابط: السطر اللي فيه {link} بيختفي كله (إلا لو القالب كله سطر واحد: ما نبعتش رسالة فاضية)
  const noLink = vars.link ? '' : body.split('\n').filter((l) => !l.includes('{link}')).join('\n');
  const base = noLink.trim() ? noLink : body;
  const costed = vars.cost ? base : dropEmpty(base, 'cost');
  const filled = (vars.eta ? costed : dropEmpty(costed, 'eta'))
    .replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? (vars[k as keyof Vars] ?? '') : ''))
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return vars.link ? linkOnOwnLine(filled, vars.link) : filled;
}

/** البند 12: رابط التتبع في سطر لوحده (عشان واتساب يعرفه رابط ويتداس صح، وما يلزقش في كلمة) */
export function linkOnOwnLine(text: string, link: string): string {
  if (!link || !text.includes(link)) return text;
  return text
    .split(link)
    .map((part, i, a) => (i === 0 ? part.replace(/\s+$/, '') : i === a.length - 1 ? part.replace(/^\s+/, '') : part.trim()))
    .join(`\n${link}\n`)
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
    .trim();
}

/** رابط واتساب جاهز (wa.me) برقم العميل بالصيغة الدولية والرسالة */
export function waLink(phone: string, text: string): string | null {
  if (!normalizeEgyptPhone(phone)) return null;
  return `https://wa.me/${toInternational(phone)}?text=${encodeURIComponent(text)}`;
}

/** رابط التتبع اللي بيتحط في الرسايل والـ QR */
export function trackingUrl(base: string, token: string): string {
  return `${base.replace(/#.*$/, '').replace(/\/$/, '')}/#/t/${token}`;
}
