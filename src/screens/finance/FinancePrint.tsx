import { Fragment, useEffect, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useBackground } from '../../app/stage';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../app/auth';
import { usePerms } from '../../app/perms';
import { useLoad, must } from '../../app/useLoad';
import { loadLink } from '../../app/finance/PartyLink';
import type { ShiftReport } from '../../app/finance/shifts';
import { rpc, useAccountName, type DayCash, type Position, type Statement, type StatementKind } from '../../app/ledgerApi';
import { usePeriod } from '../../app/finance/PeriodFilter';
import { supabase } from '../../lib/supabase';
import { cairoDayEnd, cairoDayStart } from '../../lib/dates';
import { useFormat } from '../../i18n/format';
import { ErrorState, Skeleton } from '../../ui/Feedback';
import { ColorHeader, useBranding } from '../../app/brand/branding';
import { useBranch } from '../../app/branch';
import { defaultBlocks, normalizeBlocks, type Block, type BlockKey, type Size } from '../../lib/printTemplate';
import { cn } from '../../ui/cn';
import { blockStyle, type PagePlan } from '../../lib/printEngine';
import { FlowBg, FreePage, Offset, PageStyle, loadForPrint, useDocPlan } from '../../app/print/engine';
import { VOUCHER_SOURCES } from '../../lib/ledger';
import { SAMPLE_ID, sampleSale, sampleStatement, sampleVoucher } from '../../app/print/sample';
import i18n from 'i18next';

export function PrintFrame({ ready, children, plan, bgUrl = null, free = false, error, onRetry }: { ready: boolean; children: React.ReactNode; plan?: PagePlan; bgUrl?: string | null; free?: boolean; error?: string | null; onRetry?: () => void }) {
  useBackground('off');
  const { t } = useTranslation();
  const navigate = useNavigate();
  // U5: معاينة مصمم الطباعة (جوه إطار): من غير نافذة طباعة ومن غير الشريط
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const embed = params.get('embed') === '1';
  useEffect(() => {
    if (!ready || preview) return;
    const tm = setTimeout(() => window.print(), 350);
    return () => clearTimeout(tm);
  }, [ready, preview]);
  return (
    <div className="min-h-dvh bg-white text-black">
      {plan ? <PageStyle plan={plan} /> : <style>{'@page { size: A4; margin: 12mm; }'}</style>}
      <div className={`flex flex-wrap items-center gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-3 print:hidden${embed ? ' hidden' : ''}`}>
        <button type="button" disabled={!ready} onClick={() => window.print()} className="h-9 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent disabled:opacity-50">
          {t('print.print')}
        </button>
        <button type="button" onClick={() => navigate(-1)} className="h-9 rounded-md border border-neutral-300 px-4 text-sm">
          {t('print.back')}
        </button>
        <span className="text-xs text-neutral-600">{t('fin.pdfHint')}</span>
      </div>
      <article className="mx-auto max-w-[190mm] p-[8mm] text-[12px] print:max-w-none print:p-0">{!ready ? (
          error ? (
            // الورقة بيضا دايمًا، فالرسالة بألوان الوضع الفاتح
            <div data-theme="light">
              <ErrorState message={error} onRetry={onRetry} />
            </div>
          ) : (
            <Skeleton className="h-40 w-full" />
          )
        ) : plan && !free ? (
          <Offset plan={plan}>
            <div style={{ position: 'relative' }}>
              <FlowBg plan={plan} bgUrl={bgUrl} />
              <div style={{ position: 'relative' }}>{children}</div>
            </div>
          </Offset>
        ) : (
          children
        )}</article>
    </div>
  );
}

type Frozen = { name?: string; phone?: string | null; address?: string | null; logo_color?: string | null; logo_thermal?: string | null } | undefined;
function useShopFor(fz?: Record<string, unknown>) {
  const { shop } = useMe();
  const branding = useBranding();
  const b = branding.data ?? null;
  const z = fz as Frozen;
  return {
    shop: z ? { ...shop, name: z.name ?? shop.name, phone: z.phone ?? '', address: z.address ?? '' } : shop,
    b: z && b ? { ...b, logo_color: z.logo_color ?? null, logo_thermal: z.logo_thermal ?? null } : b,
  };
}

export function PrintHeader({ title, sub, fz }: { title: string; sub: string; fz?: Record<string, unknown> }) {
  const { shop, b } = useShopFor(fz);
  return (
    <div className="mb-4">
      <ColorHeader shop={shop} b={b} title={title} sub={sub} />
    </div>
  );
}

/** طباعة كشف حساب (خزنة / عميل / مورد / موظف) للفترة. "حفظ كـ PDF" من نافذة الطباعة */
export function StatementPrint() {
  const { kind = 'cashbox', id = '' } = useParams();
  const f = useFormat();
  const accName = useAccountName();
  const { range } = usePeriod();
  const br = useBranch();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const previewV = params.get('v');
  const { data } = useLoad(async () => {
    // 50.7د: كشف تجريبي ثابت (المعاينة من غير حركات)
    const sample = id === SAMPLE_ID;
    const st = sample ? sampleStatement() : await rpc<Statement>('statement', { p_kind: kind, p_id: id, p_from: range.from.toISOString(), p_to: range.to.toISOString() });
    let name = '';
    if (sample) name = i18n.t('printTest.sample.party');
    else if (kind === 'linked') {
      const li = await loadLink('link', id);
      name = li ? `${li.customer} ⇄ ${li.supplier}` : '';
    } else {
      const table = kind === 'cashbox' ? 'accounts' : kind === 'customer' ? 'customers' : kind === 'supplier' ? 'suppliers' : kind === 'partner' ? 'partners' : 'profiles';
      const row = must(await supabase.from(table).select('*').eq('id', id).maybeSingle()) as Record<string, string | null> | null;
      name = kind === 'cashbox' ? accName(row as { code: string | null; name: string | null }) : (row?.name ?? row?.full_name ?? '');
    }
    // U5: قالب "كشف الحساب" الافتراضي (قالب الفرع الشغال يكسب قالب المحل)، أو مسودة المصمم في المعاينة
    const tmpl = await loadForPrint('statement', br.working?.id, undefined, preview);
    const tpl = tmpl?.blocks != null ? normalizeBlocks('statement', tmpl.blocks) : null;
    return { st, name, tpl, tmpl };
  }, [kind, id, range.from.getTime(), range.to.getTime(), br.working?.id, preview, previewV]);
  // 50.6: المقاس والإزاحة والخلفية من القالب وطابعته، ونصوص الكشف بلغة القالب
  const { plan, bgUrl, bgReady, t } = useDocPlan('statement', data?.tmpl);
  const last = data?.st.moves.at(-1);
  const blocks = data ? (data.tpl ?? defaultBlocks('statement')) : [];
  // نفس مقاسات الكشف من غير قالب: العادي 12 والكبير 14 (الرصيد الختامي)
  const fs: Record<Size, string> = { sm: 'text-[11px]', md: 'text-[12px]', lg: 'text-[14px]' };
  const cls = (x: Block) => cn(fs[x.size], x.bold && 'font-bold', x.align === 'center' ? 'text-center' : x.align === 'end' ? 'text-end' : 'text-start');
  const shown = (k: BlockKey) => blocks.some((x) => x.key === k && x.show);
  const period = `${f.date(range.from)} - ${f.date(new Date(range.to.getTime() - 1))}`;
  const title = `${t('fin.statement')} · ${t(`fin.kinds.${kind as StatementKind}`)}`;
  // الرصيد الافتتاحي والحركات والختامي جدول واحد (زي الكشف من غير قالب)، في مكان أول واحد فيهم
  const TABLE: BlockKey[] = ['opening', 'moves', 'closing'];
  const tableAt = blocks.findIndex((x) => TABLE.includes(x.key) && x.show);
  const table = (rows: Block[]) => (
    <table key="table" className="w-full border-collapse">
      {rows.some((x) => x.key === 'moves') && (
        <thead>
          <tr className="[&_th]:border-b [&_th]:border-black [&_th]:px-1 [&_th]:py-1 [&_th]:text-start">
            <th>{t('fin.cols.time')}</th>
            <th>{t('fin.cols.desc')}</th>
            <th>{t('fin.cols.source')}</th>
            <th className="!text-end">{t('fin.cols.amount')}</th>
            <th className="!text-end">{t('fin.cols.balance')}</th>
          </tr>
        </thead>
      )}
      <tbody className="[&_td]:border-b [&_td]:border-dotted [&_td]:border-neutral-400 [&_td]:px-1 [&_td]:py-1">
        {rows.map((x) =>
          x.key === 'opening' ? (
            <tr key="opening" className={cls(x)} style={blockStyle(x)} data-block="opening">
              <td colSpan={4} className={x.bold ? 'font-bold' : 'font-semibold'}>
                {t('fin.opening')}
              </td>
              <td className="text-end font-mono" dir="ltr" data-testid="statement-opening">
                {f.money(data!.st.opening)}
              </td>
            </tr>
          ) : x.key === 'moves' ? (
            data!.st.moves.map((m) => (
              <tr key={`${m.entry_id}-${m.account}`} className={cn(fs[x.size], x.bold && 'font-bold', m.reversed && 'text-neutral-500 line-through')} data-testid="statement-moves">
                <td className="whitespace-nowrap font-mono">{f.dateTime(m.at)}</td>
                <td>
                  {t(`fin.src.${m.source_type}`)}
                  {m.memo ? ` - ${m.memo}` : ''}
                </td>
                <td className="font-mono" dir="ltr">
                  {m.order_no ?? ''}
                </td>
                <td className="text-end font-mono" dir="ltr">
                  {f.money(m.amount)}
                </td>
                <td className="text-end font-mono" dir="ltr">
                  {f.money(m.balance)}
                </td>
              </tr>
            ))
          ) : (
            <tr key="closing" className={cls(x)} style={blockStyle(x)} data-block="closing">
              <td colSpan={4} className="!border-t-2 !border-solid !border-black">
                {t('fin.closingBalance')}
              </td>
              <td className="!border-t-2 !border-solid !border-black text-end font-mono" dir="ltr" data-testid="statement-closing">
                {f.money(last ? last.balance : data!.st.opening)}
              </td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
  const render = (x: Block, i: number): ReactNode => {
    if (!x.show) return null;
    if (TABLE.includes(x.key)) return i === tableAt ? table(blocks.filter((b) => TABLE.includes(b.key) && b.show)) : null;
    switch (x.key) {
      case 'header':
        // اسم المحل ولوجوه، والعنوان والاسم والفترة جوه الرأس زي الكشف من غير قالب (كل واحد بيتخفي لوحده)
        return (
          <PrintHeader
            key="header"
            title={shown('title') ? title : ''}
            sub={[shown('party') ? data!.name : '', shown('period') ? period : ''].filter(Boolean).join(' · ')}
          />
        );
      case 'title':
        return shown('header') ? null : (
          <div key="title" className={cn('mb-1', cls(x))} style={blockStyle(x)} data-block="title">
            {title}
          </div>
        );
      case 'party':
        return shown('header') ? (
          <span key="party" className="hidden" data-testid="statement-party">
            {data!.name}
          </span>
        ) : (
          <div key="party" className={cls(x)} style={blockStyle(x)} data-block="party" data-testid="statement-party">
            <bdi>{data!.name}</bdi>
          </div>
        );
      case 'period':
        return shown('header') ? null : (
          <div key="period" className={cn('mb-2', cls(x))} style={blockStyle(x)} data-block="period">
            {period}
          </div>
        );
      case 'signature':
        return (
          <div key="signature" className={cn('mt-6', cls(x))} style={blockStyle(x)} data-block="signature">
            {t('print.sign')}: ..............................
          </div>
        );
      case 'thanks':
        return (
          <div key="thanks" className={cn('mt-2 text-neutral-600', cls(x))} style={blockStyle(x)} data-block="thanks">
            {t('print.thanks')}
          </div>
        );
      case 'text':
        return x.text ? (
          <p key={`text-${i}`} className={cn('mt-2 whitespace-pre-wrap', cls(x))} style={blockStyle(x)} data-block="text">
            {x.text}
          </p>
        ) : null;
      default:
        return null;
    }
  };
  return (
    // نستنى الفروع كمان، عشان الطباعة ما تبدأش بقالب المحل قبل ما قالب الفرع يوصل
    <PrintFrame ready={!!data && br.ready && bgReady} plan={plan} bgUrl={bgUrl}>
      {data && <div data-testid="print-statement" dir={plan.lang === 'en' ? 'ltr' : 'rtl'} lang={plan.lang}>{blocks.map(render)}</div>}
    </PrintFrame>
  );
}

/**
 * U5: سند قبض أو صرف لقيد واحد (A4) بقالب من مصمم الطباعة.
 * المبلغ = حركة الخزنة في القيد نفسه (من غير أي حساب جديد)، والطرف التاني من سطور القيد.
 */
export function VoucherPrint() {
  const { id = '' } = useParams();
  const f = useFormat();
  const accName = useAccountName();
  const br = useBranch();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const previewV = params.get('v');
  const { data, error } = useLoad(async () => {
    // 50.7د: سند تجريبي ثابت، من غير قراية من القاعدة ولا تجميد وثيقة
    if (id === SAMPLE_ID) {
      const tmpl = await loadForPrint('voucher', br.working?.id, undefined, preview);
      return { ...sampleVoucher(i18n.t.bind(i18n)), fromOverage: 0, tpl: tmpl?.mode === 'flow' && tmpl.blocks != null ? normalizeBlocks('voucher', tmpl.blocks) : null, tmpl };
    }
    const e = must(await supabase.from('journal_entries').select('id, entry_no, occurred_at, source_type, memo, branch_id').eq('id', id).maybeSingle()) as
      | { id: string; entry_no: number; occurred_at: string; source_type: string; memo: string | null; branch_id: string | null }
      | null;
    if (!e || !VOUCHER_SOURCES.includes(e.source_type)) throw new Error('E_NOT_FOUND');
    const lines = (must(await supabase.from('journal_lines').select('account_id, party_type, party_id, debit, credit').eq('entry_id', id)) ?? []) as {
      account_id: string;
      party_type: string | null;
      party_id: string | null;
      debit: number;
      credit: number;
    }[];
    const accs = (must(await supabase.from('accounts').select('id, code, name, kind').in('id', [...new Set(lines.map((l) => l.account_id))])) ?? []) as {
      id: string;
      code: string | null;
      name: string | null;
      kind: string;
    }[];
    const cashIds = new Set(accs.filter((a) => a.kind === 'cash').map((a) => a.id));
    const cashLine = lines.find((l) => cashIds.has(l.account_id));
    // صرف شيك العميل (0065) بيسجل دفعة برضه
    const pay = e.source_type === 'payment' || e.source_type === 'cheque_clear' ? (must(await supabase.from('payments').select('method, amount, cashbox_id').eq('entry_id', id).maybeSingle()) as { method: string; amount: number; cashbox_id: string } | null) : null;
    // 0110: الدفعة المتأخرة ممكن تتسدد كلها أو جزء منها من زيادة القفلة، فمبلغها من الدفعة نفسها مش من سطر الخزنة
    if (!cashLine && !pay) throw new Error('E_NOT_FOUND');
    const receipt = !!pay || Number(cashLine?.debit) > 0;
    const amount = pay ? Number(pay.amount) : Number(receipt ? cashLine?.debit : cashLine?.credit);
    const fromOverage = pay ? amount - Number(cashLine?.debit ?? 0) : 0;
    // الطرف التاني: عميل أو مورد أو موظف، أو بند المصروف
    const pl = lines.find((l) => l.party_type && l.party_id);
    let party = '';
    if (pl) {
      // كل نوع طرف من جدوله (الموظف في profiles، والشريك في partners)
      const src = { customer: ['customers', 'name'], supplier: ['suppliers', 'name'], partner: ['partners', 'name'], employee: ['profiles', 'full_name'] }[pl.party_type as string] as [string, string] | undefined;
      if (src) {
        const row = must(await supabase.from(src[0]).select(src[1]).eq('id', pl.party_id as string).maybeSingle()) as Record<string, string | null> | null;
        party = row?.[src[1]] ?? '';
      }
    } else {
      const other = lines.find((l) => !cashIds.has(l.account_id));
      const a = accs.find((x) => x.id === other?.account_id);
      party = a ? accName(a) : '';
    }
    const cash =
      accs.find((a) => a.id === cashLine?.account_id) ??
      (must(await supabase.from('accounts').select('id, code, name, kind').eq('id', pay!.cashbox_id).single()) as (typeof accs)[number]);
    // القيد اتلغى بقيد عكسي: السند بيتطبع عليه "ملغي" عشان الورقة تفضل مطابقة للدفتر
    const rev = must(await supabase.from('journal_entries').select('entry_no').eq('reverses_id', id).maybeSingle()) as { entry_no: number } | null;
    const tmpl = await loadForPrint('voucher', e.branch_id ?? br.working?.id, params.get('test') === '1' ? undefined : id, preview);
    const tpl = tmpl?.mode === 'flow' && tmpl.blocks != null ? normalizeBlocks('voucher', tmpl.blocks) : null;
    return { e, receipt, amount, fromOverage, party, cashbox: accName(cash), method: pay?.method ?? null, tpl, tmpl, cancelledBy: rev?.entry_no ?? null };
  }, [id, preview, previewV, br.working?.id]);
  const { plan, free, fields, bgUrl, bgReady, t } = useDocPlan('voucher', data?.tmpl);
  const sf = useShopFor(data?.tmpl?.shop);
  const blocks = data ? (data.tpl ?? defaultBlocks('voucher')) : [];
  const fs: Record<Size, string> = { sm: 'text-[12px]', md: 'text-[14px]', lg: 'text-[20px]' };
  const cls = (x: Block) => cn(fs[x.size], x.bold && 'font-bold', x.align === 'center' ? 'text-center' : x.align === 'end' ? 'text-end' : 'text-start');
  const title = data ? t(data.receipt ? 'voucher.receipt' : 'voucher.payment') : '';
  const row = (x: Block, label: ReactNode, value: ReactNode, testid?: string, mono = false) => (
    <div key={x.key} className={cn('flex gap-2 border-b border-dotted border-neutral-400 px-1 py-1.5', fs[x.size], x.bold && 'font-bold', x.align === 'center' && 'justify-center', x.align === 'end' && 'justify-end')} style={blockStyle(x)} data-block={x.key}>
      <span className="w-[30%] shrink-0 font-semibold">{label}</span>
      <span className={cn('min-w-0', mono && 'font-mono')} dir={mono ? 'ltr' : undefined} data-testid={testid}>
        {value}
      </span>
    </div>
  );
  const render = (x: Block, i: number): ReactNode => {
    if (!x.show || !data) return null;
    switch (x.key) {
      case 'header':
        return <PrintHeader key="header" fz={data.tmpl?.shop} title={blocks.some((b) => b.key === 'title' && b.show) ? title : ''} sub={blocks.some((b) => b.key === 'entryNo' && b.show) ? `#${data.e.entry_no}` : ''} />;
      case 'title':
        return blocks.some((b) => b.key === 'header' && b.show) ? null : (
          <div key="title" className={cn('mb-2', cls(x))} style={blockStyle(x)} data-block="title">
            {title}
          </div>
        );
      case 'entryNo':
        return blocks.some((b) => b.key === 'header' && b.show) ? null : row(x, t('voucher.no'), `#${data.e.entry_no}`, undefined, true);
      case 'date':
        return row(x, t('print.date'), f.dateTime(data.e.occurred_at));
      case 'party':
        return data.party ? row(x, t(data.receipt ? 'voucher.from' : 'voucher.to'), <bdi>{data.party}</bdi>, 'voucher-party') : null;
      case 'amount':
        return (
          <div key="amount">
            {row(x, t('voucher.amount'), `${f.money(data.amount)} ${f.currency()}`, 'voucher-amount', true)}
            {data.fromOverage > 0 && (
              <div className="px-1 py-1 text-[12px]" data-testid="voucher-overage">
                {t('voucher.fromOverage', { amount: `${f.money(data.fromOverage)} ${f.currency()}` })}
              </div>
            )}
          </div>
        );
      case 'method':
        return data.method ? row(x, t('voucher.method'), t(`payments.${data.method}`, { defaultValue: data.method })) : null;
      case 'cashbox':
        return row(x, t('voucher.cashbox'), data.cashbox, 'voucher-cashbox');
      case 'memo':
        return row(x, t('voucher.memo'), `${t(`fin.src.${data.e.source_type}`)}${data.e.memo ? ` - ${data.e.memo}` : ''}`);
      case 'sign':
        return (
          <div key="sign" className={cn('mt-8 grid grid-cols-2 gap-6', cls(x))} style={blockStyle(x)} data-block="sign">
            <div>{t('voucher.signReceiver')}: ..............................</div>
            <div>{t('voucher.signCashier')}: ..............................</div>
          </div>
        );
      case 'thanks':
        return (
          <div key="thanks" className={cn('mt-3 text-neutral-600', cls(x))} style={blockStyle(x)} data-block="thanks">
            {t('print.thanks')}
          </div>
        );
      case 'text':
        return x.text ? (
          <p key={`text-${i}`} className={cn('mt-2 whitespace-pre-wrap', cls(x))} style={blockStyle(x)} data-block="text">
            {x.text}
          </p>
        ) : null;
      default:
        return null;
    }
  };
  if (error) return <p className="p-6 text-sm text-red-700">{error}</p>;
  return (
    <PrintFrame ready={!!data && br.ready && bgReady} plan={plan} bgUrl={bgUrl} free={free}>
      {data && (
        <div className="relative" data-testid="print-voucher" data-kind={data.receipt ? 'receipt' : 'payment'} data-cancelled={data.cancelledBy ? 'true' : 'false'} dir={plan.lang === 'en' ? 'ltr' : 'rtl'} lang={plan.lang}>
          {data.cancelledBy != null && (
            <div className={cn('border-2 border-black bg-white px-3 py-2 text-center text-[18px] font-extrabold', free ? 'absolute inset-x-0 top-0 z-10' : 'mb-3')} data-testid="voucher-cancelled">
              {t('voucher.cancelled', { no: data.cancelledBy })}
            </div>
          )}
          {free ? (
            <FreePage
              plan={plan}
              fields={fields}
              bgUrl={bgUrl}
              values={{
                ...shopValues(sf),
                entryNo: <span dir="ltr">#{data.e.entry_no}</span>,
                date: f.dateTime(data.e.occurred_at),
                party: <bdi>{data.party}</bdi>,
                amount: <span className="num" dir="ltr">{f.money(data.amount)} {f.currency()}</span>,
                method: data.method ? t(`payments.${data.method}`, { defaultValue: data.method }) : '',
                memo: `${t(`fin.src.${data.e.source_type}`)}${data.e.memo ? ` - ${data.e.memo}` : ''}`,
              }}
            />
          ) : (
            blocks.map(render)
          )}
        </div>
      )}
    </PrintFrame>
  );
}

interface SaleInvoice {
  entry_no: number;
  at: string;
  memo: string | null;
  branch_id: string | null;
  lines: { name: string; qty: number; price: number | null; amount: number | null }[];
  legacy: boolean;
  total: number;
  /** R5: الضريبة جوه الإجمالي (0 لو المحل مش مسجّل أو البيع قبل ما تتفتح) */
  vat?: number;
  net?: number;
  vat_no?: string | null;
  paid: number;
  due: number;
  customer: string | null;
  phone: string | null;
  cancelled_by: number | null;
}

/**
 * 6ب: فاتورة بيع (A4) لقيد بيع، بقالب من مصمم الطباعة.
 * الإجمالي والمدفوع والباقي من الدفتر (sale_invoice)، وسطور الأصناف زي ما اتباعت بالظبط. البيع القديم من غير سعر كل صنف.
 */
export function SaleInvoicePrint() {
  const { id = '' } = useParams();
  const f = useFormat();
  const br = useBranch();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const previewV = params.get('v');
  const { data, error } = useLoad(async () => {
    // 50.7د: بيع تجريبي ثابت، من غير قراية من القاعدة ولا تجميد وثيقة
    const sample = id === SAMPLE_ID;
    const inv = sample ? (sampleSale(i18n.t.bind(i18n)) as SaleInvoice) : ((await rpc('sale_invoice', { p_entry: id })) as SaleInvoice);
    const tmpl = await loadForPrint('sale', inv.branch_id ?? br.working?.id, sample || params.get('test') === '1' ? undefined : id, preview);
    const tpl = tmpl?.mode === 'flow' && tmpl.blocks != null ? normalizeBlocks('sale', tmpl.blocks) : null;
    return { inv, tpl, tmpl };
  }, [id, preview, previewV, br.working?.id]);
  const { plan, free, fields, bgUrl, bgReady, t } = useDocPlan('sale', data?.tmpl);
  const sf = useShopFor(data?.tmpl?.shop);
  const blocks = data ? (data.tpl ?? defaultBlocks('sale')) : [];
  const fs: Record<Size, string> = { sm: 'text-[12px]', md: 'text-[14px]', lg: 'text-[20px]' };
  const cls = (x: Block) => cn(fs[x.size], x.bold && 'font-bold', x.align === 'center' ? 'text-center' : x.align === 'end' ? 'text-end' : 'text-start');
  const shown = (k: BlockKey) => blocks.some((b) => b.key === k && b.show);
  const money = (v: number) => `${f.money(Number(v))} ${f.currency()}`;
  const row = (x: Block, label: ReactNode, value: ReactNode, testid?: string, mono = false) => (
    <div key={x.key} className={cn('flex gap-2 border-b border-dotted border-neutral-400 px-1 py-1.5', fs[x.size], x.bold && 'font-bold', x.align === 'center' && 'justify-center', x.align === 'end' && 'justify-end')} style={blockStyle(x)} data-block={x.key}>
      <span className="w-[30%] shrink-0 font-semibold">{label}</span>
      <span className={cn('min-w-0', mono && 'font-mono')} dir={mono ? 'ltr' : undefined} data-testid={testid}>
        {value}
      </span>
    </div>
  );
  const render = (x: Block, i: number): ReactNode => {
    if (!x.show || !data) return null;
    const v = data.inv;
    switch (x.key) {
      case 'header':
        return <PrintHeader key="header" fz={data.tmpl?.shop} title={shown('title') ? t('saleInv.title') : ''} sub={shown('entryNo') ? `#${v.entry_no}` : ''} />;
      case 'title':
        return shown('header') ? null : (
          <div key="title" className={cn('mb-2', cls(x))} style={blockStyle(x)} data-block="title">
            {t('saleInv.title')}
          </div>
        );
      case 'entryNo':
        return shown('header') ? null : row(x, t('saleInv.no'), `#${v.entry_no}`, undefined, true);
      case 'date':
        return row(x, t('print.date'), f.dateTime(v.at));
      case 'customer':
        return v.customer ? row(x, t('print.customer'), <bdi>{v.customer}</bdi>, 'sale-customer') : null;
      case 'phone':
        return v.phone ? row(x, t('print.phone'), v.phone, undefined, true) : null;
      case 'lines':
        return (
          <table key="lines" className={cn('mt-2 w-full border-collapse', fs[x.size])} style={blockStyle(x)} data-block="lines">
            <thead>
              <tr className="[&_th]:border-b [&_th]:border-black [&_th]:px-1 [&_th]:py-1 [&_th]:text-start">
                <th>{t('saleInv.item')}</th>
                <th className="!text-end">{t('saleInv.qty')}</th>
                {!v.legacy && <th className="!text-end">{t('saleInv.price')}</th>}
                {!v.legacy && <th className="!text-end">{t('saleInv.amount')}</th>}
              </tr>
            </thead>
            <tbody className="[&_td]:border-b [&_td]:border-dotted [&_td]:border-neutral-400 [&_td]:px-1 [&_td]:py-1">
              {v.lines.map((l, j) => (
                <tr key={j} data-testid="sale-line">
                  <td>
                    <bdi>{l.name}</bdi>
                  </td>
                  <td className="text-end font-mono" dir="ltr">
                    {f.number(Number(l.qty))}
                  </td>
                  {!v.legacy && (
                    <td className="text-end font-mono" dir="ltr">
                      {f.money(Number(l.price))}
                    </td>
                  )}
                  {!v.legacy && (
                    <td className="text-end font-mono" dir="ltr" data-testid="sale-line-amount">
                      {f.money(Number(l.amount))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'total':
        // R5: لو فيه ضريبة: الصافي، والضريبة، والإجمالي الشامل، ورقم التسجيل الضريبي
        return Number(v.vat ?? 0) > 0 ? (
          <Fragment key="total">
            {row({ ...x, key: 'net' as BlockKey, bold: false }, t('vat.net'), money(Number(v.net)), 'sale-net', true)}
            {row({ ...x, key: 'vat' as BlockKey, bold: false }, t('vat.line'), money(Number(v.vat)), 'sale-vat', true)}
            {row(x, t('vat.totalIncl'), money(v.total), 'sale-total', true)}
            {v.vat_no && row({ ...x, key: 'vatNo' as BlockKey, bold: false }, t('vat.reg'), v.vat_no, 'sale-vat-no', true)}
          </Fragment>
        ) : (
          row(x, t('fin.total'), money(v.total), 'sale-total', true)
        );
      case 'paid':
        return row(x, t('print.paid'), money(v.paid), 'sale-paid', true);
      case 'remaining':
        return Number(v.due) > 0 ? row(x, t('saleInv.due'), money(v.due), 'sale-due', true) : null;
      case 'memo':
        return v.memo ? row(x, t('voucher.memo'), v.memo) : null;
      case 'sign':
        return (
          <div key="sign" className={cn('mt-8', cls(x))} style={blockStyle(x)} data-block="sign">
            {t('print.sign')}: ..............................
          </div>
        );
      case 'thanks':
        return (
          <div key="thanks" className={cn('mt-3 text-neutral-600', cls(x))} style={blockStyle(x)} data-block="thanks">
            {t('print.thanks')}
          </div>
        );
      case 'text':
        return x.text ? (
          <p key={`text-${i}`} className={cn('mt-2 whitespace-pre-wrap', cls(x))} style={blockStyle(x)} data-block="text">
            {x.text}
          </p>
        ) : null;
      default:
        return null;
    }
  };
  if (error) return <p className="p-6 text-sm text-red-700">{error}</p>;
  return (
    <PrintFrame ready={!!data && br.ready && bgReady} plan={plan} bgUrl={bgUrl} free={free}>
      {data && (
        <div className="relative" dir={plan.lang === 'en' ? 'ltr' : 'rtl'} lang={plan.lang} data-testid="print-sale" data-legacy={data.inv.legacy ? 'true' : 'false'} data-cancelled={data.inv.cancelled_by != null ? 'true' : 'false'}>
          {data.inv.cancelled_by != null && (
            <div className={cn('border-2 border-black bg-white px-3 py-2 text-center text-[18px] font-extrabold', free ? 'absolute inset-x-0 top-0 z-10' : 'mb-3')} data-testid="sale-cancelled">
              {t('voucher.cancelled', { no: data.inv.cancelled_by })}
            </div>
          )}
          {free ? (
            <FreePage
              plan={plan}
              fields={fields}
              bgUrl={bgUrl}
              values={{
                ...shopValues(sf),
                entryNo: <span dir="ltr">#{data.inv.entry_no}</span>,
                date: f.dateTime(data.inv.at),
                customer: data.inv.customer ? <bdi>{data.inv.customer}</bdi> : '',
                phone: data.inv.phone ? <span dir="ltr">{data.inv.phone}</span> : '',
                lines: data.inv.lines.map((l) => `${l.name} × ${f.number(Number(l.qty))}`).join(t('common.sep')),
                price: <span className="num" dir="ltr">{money(data.inv.total)}</span>,
                paid: <span className="num" dir="ltr">{money(data.inv.paid)}</span>,
                remaining: <span className="num" dir="ltr">{money(data.inv.due)}</span>,
                terms: sf.shop.receipt_terms.split('\n').map((x) => x.trim()).filter(Boolean).join(' - '),
              }}
            />
          ) : (
            blocks.map(render)
          )}
          {data.inv.legacy && !free && <p className="mt-2 text-[11px] text-neutral-600">{t('saleInv.legacy')}</p>}
        </div>
      )}
    </PrintFrame>
  );
}

/** ملخص وردية (A4): الأرقام من القاعدة. الوردية لسه مفتوحة: من غير المعدود والفرق */
export function ShiftPrint() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  const accName = useAccountName();
  const br = useBranch();
  const { data: s, error, reload } = useLoad(() => rpc<ShiftReport>('shift_report', { p_shift: id }), [id]);
  const money = (v: number | null) => `${f.money(Number(v))} ${f.currency()}`;
  const diff = Number(s?.difference ?? 0);
  const rows: [string, string, boolean?][] = s
    ? [
        [t('shift.openedBy'), s.opened_by ?? ''],
        [t('shift.openedAt'), f.dateTime(s.opened_at)],
        ...(s.closed_at
          ? ([
              [t('shift.closedBy'), s.closed_by ?? ''],
              [t('shift.closedAt'), f.dateTime(s.closed_at)],
            ] as [string, string][])
          : []),
        [t('shift.opening'), money(s.opening_count)],
        [t('shift.in'), money(s.cash_in)],
        [t('shift.out'), money(s.cash_out)],
        [t('shift.moves'), f.number(Number(s.moves))],
        ...(Number(s.late_count) > 0
          ? ([
              [
                t('shift.late'),
                t('shift.lateLine', { count: Number(s.late_count), amount: money(s.late_amount), overage: money(s.late_from_overage), rest: money(Number(s.late_amount) - Number(s.late_from_overage)) }),
              ],
            ] as [string, string][])
          : []),
        [t('fin.expected'), money(s.closed_at ? s.expected : Number(s.opening_count) + Number(s.cash_in) - Number(s.cash_out)), true],
        ...(s.closed_at
          ? ([
              [t('fin.counted'), money(s.closing_count), true],
              [diff < 0 ? t('fin.shortage') : diff > 0 ? t('fin.overage') : t('fin.diff'), money(diff), true],
            ] as [string, string, boolean][])
          : []),
        ...(s.notes ? ([[t('audit.fields.notes'), s.notes]] as [string, string][]) : []),
      ]
    : [];
  return (
    <PrintFrame ready={!!s && br.ready} error={error} onRetry={reload}>
      {s && (
        <div data-testid="print-shift">
          <PrintHeader title={t(s.closed_at ? 'shift.report' : 'shift.reportOpen')} sub={accName(s.cashbox)} />
          <table className="w-full border-collapse text-[13px]">
            <tbody className="[&_td]:border-b [&_td]:border-dotted [&_td]:border-neutral-400 [&_td]:px-1 [&_td]:py-1.5">
              {rows.map(([label, value, bold]) => (
                <tr key={label} className={bold ? 'font-bold' : ''}>
                  <td className="w-[35%]">{label}</td>
                  <td>
                    <bdi className="whitespace-pre-wrap">{value}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-10 grid grid-cols-2 gap-6">
            <div>{t('voucher.signCashier')}: ..............................</div>
            <div>{t('shift.signOwner')}: ..............................</div>
          </div>
        </div>
      )}
    </PrintFrame>
  );
}

/** تقرير اليوم: الإيرادات والمصروفات والربح، والدفعات بكل طريقة، والأجهزة المسلّمة، وتقفيلات الدرج */
export function DayReportPrint() {
  const { day = '' } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  const accName = useAccountName();
  const br = useBranch();
  const full = usePerms().grant('private_finance');
  const { data, error, reload } = useLoad(async () => {
    const from = cairoDayStart(day).toISOString();
    const to = cairoDayEnd(day).toISOString();
    const [p, pl, cash] = await Promise.all([
      rpc<Position>('financial_position', { p_from: from, p_to: to, p_branch: br.filter }),
      rpc<{ account_id: string; code: string | null; name: string | null; type: 'revenue' | 'expense'; amount: number }[]>('pl_breakdown', { p_from: from, p_to: to, p_branch: br.filter }),
      rpc<DayCash>('day_cash_report', { p_from: from, p_to: to, p_branch: br.filter }),
    ]);
    return { p, pl, cash, key: `${day}|${br.filter}` };
  }, [day, br.filter]);
  // الطباعة بتبدأ لوحدها: نستنى الفروع (ولو تحميلها فشل ما نطبعش)، وأرقام اليوم والفرع المختارين نفسهم، عشان ما تطلعش بأرقام المحل كله
  const ready = br.ready && br.all.length > 0 && !!data && data.key === `${day}|${br.filter}`;
  const failed = !!error || (br.ready && br.all.length === 0);
  // الورقة لازم تقول هي لأنهي فرع. محل بفرع واحد: زي ما هي. موظف بفرع واحد: مفيش فلتر عنده، فبيتكتب فرعه
  const scope = br.all.length > 1 ? (br.filter ? br.name(br.filter) : br.multi ? t('branch.all') : br.working?.name) : null;
  const Line = ({ label, value, bold }: { label: string; value: string; bold?: boolean }) => (
    <tr className={bold ? 'font-bold' : ''}>
      <td className="py-0.5">{label}</td>
      <td className="py-0.5 text-end font-mono" dir="ltr">
        {value}
      </td>
    </tr>
  );
  return (
    <PrintFrame
      ready={ready}
      error={failed ? [t('fin.dayReportFailed'), error].filter(Boolean).join(' ') : null}
      onRetry={() => {
        void br.reload();
        reload();
      }}
    >
      {data && (
        <>
          <PrintHeader title={[t('fin.dayReport'), scope].filter(Boolean).join(' · ')} sub={f.dateLong(cairoDayStart(day))} />
          {!full && <p className="mb-2 text-xs">{t('fin.privateNote')}</p>}
          {/* أضيق من 640px (موبايل): عمود واحد. الكمبيوتر وورقة A4 (703px): عمودين */}
          <div className="grid gap-6 sm:grid-cols-2">
            <section>
              <h2 className="mb-1 border-b border-black font-semibold">{t('fin.revenue')}</h2>
              <table className="w-full">
                <tbody>
                  {data.pl
                    .filter((r) => r.type === 'revenue')
                    .map((r) => (
                      <Line key={r.account_id} label={accName(r)} value={f.money(Number(r.amount))} />
                    ))}
                  <Line label={t('fin.total')} value={f.money(data.p.revenue)} bold />
                </tbody>
              </table>
              <h2 className="mb-1 mt-4 border-b border-black font-semibold">{t('fin.expenses')}</h2>
              <table className="w-full">
                <tbody>
                  {data.pl
                    .filter((r) => r.type === 'expense')
                    .map((r) => (
                      <Line key={r.account_id} label={accName(r)} value={f.money(Number(r.amount))} />
                    ))}
                  <Line label={t('fin.total')} value={f.money(data.p.expenses)} bold />
                </tbody>
              </table>
              <div className="mt-3 border-t-2 border-black pt-1">
                <table className="w-full">
                  <tbody>
                    <Line label={t('fin.kpi.profit')} value={f.money(data.p.profit)} bold />
                  </tbody>
                </table>
              </div>
            </section>
            <section>
              {/* بند 1 (qa-37): التحصيل كله، صيانة + بيع، مش دفعات الصيانة بس */}
              <h2 className="mb-1 border-b border-black font-semibold">{t('fin.dayCash.collections')}</h2>
              <table className="w-full" data-testid="day-collections">
                {/* الست أعمدة ما بيكفوش على الموبايل: كل طريقة دفع تحت بعضها، والعنوان جنب رقمه */}
                <thead className="max-sm:hidden">
                  <tr className="text-start text-xs">
                    <th className="text-start font-normal">{t('fin.dayCash.method')}</th>
                    <th className="text-end font-normal">{t('fin.dayCash.repairs')}</th>
                    <th className="text-end font-normal">{t('fin.dayCash.sales')}</th>
                    <th className="text-end font-normal">{t('fin.dayCash.cheques')}</th>
                    <th className="text-end font-normal">{t('fin.dayCash.refunds')}</th>
                    <th className="text-end font-normal">{t('fin.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.cash.collections.map((c) => (
                    <tr key={c.method} data-method={c.method} className="max-sm:mb-2 max-sm:block">
                      <td className="py-0.5 max-sm:block max-sm:font-semibold">{t(`payments.${c.method}`, { defaultValue: c.method })}</td>
                      {(
                        [
                          ['repairs', c.payments],
                          ['sales', c.sales],
                          ['cheques', c.cheques],
                          ['refunds', -c.refunds],
                          ['total', c.total],
                        ] as const
                      ).map(([k, v]) => (
                        <td key={k} className={cn('py-0.5 text-end font-mono max-sm:flex max-sm:justify-between max-sm:rtl:flex-row-reverse', k === 'total' && 'font-bold')} dir="ltr" data-col={k === 'total' ? k : undefined}>
                          <span className="font-sans sm:hidden">{k === 'total' ? t('fin.total') : t(`fin.dayCash.${k}`)}</span>
                          <span>{f.money(v)}</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                  {data.cash.collections.length === 0 && <Line label={t('fin.noMoves')} value="" />}
                </tbody>
              </table>
              <p className="mt-1 text-xs">{t('fin.dayCash.collectionsHint')}</p>
              <h2 className="mb-1 mt-4 border-b border-black font-semibold">{t('fin.dayCash.reconcile')}</h2>
              {data.cash.cashboxes.map((c) => (
                <div key={c.id} className="mb-3 break-inside-avoid" data-testid="day-box" data-box={c.id}>
                  <p className="font-semibold">{accName(c)}</p>
                  <table className="w-full">
                    <tbody>
                      <Line label={t('fin.dayCash.opening')} value={f.money(c.opening)} />
                      <Line label={t('fin.dayCash.in')} value={`+ ${f.money(c.in)}`} />
                      <Line label={t('fin.dayCash.out')} value={`- ${f.money(c.out)}`} />
                      <Line label={t('fin.dayCash.closing')} value={f.money(c.closing)} bold />
                    </tbody>
                  </table>
                  {c.entries.length > 0 && (
                    <ul className="mt-1 text-xs">
                      {c.entries.map((e) => (
                        <li key={e.entry_id + (e.in ? 'd' : 'c')} className={cn('flex justify-between gap-2', e.cancelled && 'line-through')}>
                          <a href={e.source_type === 'private' ? undefined : `#/finance/entry/${e.entry_id}`} className={e.source_type === 'private' ? undefined : 'underline'}>
                            #{e.entry_no} · {t(`fin.src.${e.source_type}`, { defaultValue: e.source_type })}
                          </a>
                          <span className="font-mono" dir="ltr">
                            {e.in ? `+ ${f.money(e.in)}` : `- ${f.money(e.out)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {data.cash.cashboxes.length === 0 && <p>{t('fin.noMoves')}</p>}
              <h2 className="mb-1 mt-4 border-b border-black font-semibold">{t('fin.closings')}</h2>
              <table className="w-full">
                <tbody>
                  {data.p.closings.map((c, i) => (
                    <Line key={i} label={`${c.by ?? ''} · ${f.dateTime(c.at)}`} value={`${f.money(Number(c.counted))} (${f.money(Number(c.diff))})`} />
                  ))}
                  {data.p.closings.length === 0 && <Line label={t('fin.noClosings')} value="" />}
                </tbody>
              </table>
              <p className="mt-4">
                {t('fin.deliveredCount')}: <b className="font-mono">{f.number(Number(data.p.delivered))}</b>
              </p>
            </section>
          </div>
        </>
      )}
    </PrintFrame>
  );
}

function shopValues({ shop, b }: ReturnType<typeof useShopFor>): Partial<Record<string, ReactNode>> {
  const logo = b?.logo_color ?? b?.logo_thermal ?? null;
  return {
    shopName: shop.name,
    shopPhone: shop.phone,
    shopAddress: shop.address,
    logo: logo ? <img src={logo} alt={shop.name} style={{ height: '100%', width: 'auto', maxWidth: '100%', objectFit: 'contain' }} /> : null,
  };
}
