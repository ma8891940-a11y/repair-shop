import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText, Search, Trash2, Upload } from 'lucide-react';
import { Button } from '../ui/Button';
import { useLoad, must } from '../app/useLoad';
import { PageHeader, useLiveRefresh } from '../app/AppShell';
import { WhatsAppButton, WhatsAppDialog, type MessageTarget } from '../app/messaging';
import { supabase } from '../lib/supabase';
import { allRows, byIds } from '../lib/allRows';
import { MoreRows } from '../ui/MoreRows';
import { buildSearchFilter } from '../lib/search';
import { suggestCategory, type CustomerCategory } from '../lib/customers';
import { sumPiasters } from '../lib/money';
import type { DeviceListRow } from '../lib/types';
import type { DeviceStatus } from '../lib/status';
import { useFormat } from '../i18n/format';
import { useMe } from '../app/auth';
import { Panel, PanelHeader } from '../ui/Panel';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState, ErrorState, Skeleton } from '../ui/Feedback';
import { Select } from '../ui/Field';
import { Checkbox } from '../ui/Checkbox';
import { useToast } from '../ui/Toast';
import { errorMessage } from '../lib/errors';
import { cn } from '../ui/cn';
import { DeleteDialog } from '../app/DeleteDialog';
import { useCanCorrect } from '../app/correct';
import { ExportMenu } from '../app/exporting';
import { PortalPanel } from '../app/portal/PortalPanel';
import { CustomersImportDialog } from '../app/CustomersImportDialog';
import { usePerms } from '../app/perms';
import { rpc } from '../app/ledgerApi';
import { CustomerDebtBanner } from '../app/CustomerDebtBanner';

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  area: string | null;
  category: CustomerCategory;
  marketing_ok: boolean;
}
const CATS: CustomerCategory[] = ['new', 'regular', 'vip', 'late'];
const catTone: Record<CustomerCategory, string> = {
  new: 'text-fg-2 border-line-strong',
  regular: 'text-accent border-[rgb(var(--accent-rgb)/0.4)]',
  vip: 'text-warn border-[color-mix(in_srgb,var(--warn)_45%,transparent)]',
  late: 'text-danger border-[color-mix(in_srgb,var(--danger)_45%,transparent)]',
};

export function CategoryBadge({ c }: { c: CustomerCategory }) {
  const { t } = useTranslation();
  return <span className={cn('inline-flex h-5 items-center rounded-full border px-2 text-2xs font-medium', catTone[c])}>{t(`customers.categories.${c}`)}</span>;
}

const PAGE = 200;
const NONE = { devices: 0, spent: 0, last: null as string | null };
function statsOf(devices: Pick<DeviceListRow, 'customer_id' | 'final_cost' | 'status' | 'received_at'>[]) {
  const m = new Map<string, typeof NONE>();
  for (const d of devices) {
    const s = m.get(d.customer_id) ?? { ...NONE };
    s.devices++;
    if (d.status === 'delivered' && d.final_cost != null) s.spent = sumPiasters([s.spent, d.final_cost]);
    if (!s.last || d.received_at > s.last) s.last = d.received_at;
    m.set(d.customer_id, s);
  }
  return m;
}

/** قائمة العملاء: كل عميل بعدد أجهزته، وإجمالي الأجهزة اللي اتسلّمت، واللي عليه (لصاحب صلاحية العملاء، زي تنبيه "عليه فلوس")، وتصنيفه */
export function CustomersScreen() {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop } = useMe();
  const { can, grant } = usePerms();
  const seesOwed = grant('customers');
  const [importing, setImporting] = useState(false);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => {
    const tm = setTimeout(() => setDeb(q), 220);
    return () => clearTimeout(tm);
  }, [q]);

  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [deb]);
  // العملاء على دفعات (الأحدث الأول)، وأجهزة المعروضين بس
  const fetchCustomers = async (max: number) => {
    const c = await allRows<CustomerRow>(
      (a, b) => {
        let cq = supabase.from('customers').select('id, name, phone, area, category, marketing_ok', { count: 'exact' }).is('deleted_at', null);
        const sf = buildSearchFilter(deb, ['name', 'phone', 'area']);
        if (sf) cq = cq.or(sf);
        return cq.order('created_at', { ascending: false }).order('id').range(a, b);
      },
      (r) => r.id,
      max,
    );
    const devices = await byIds(c.rows.map((x) => x.id), async (ids) =>
      (
        await allRows<Pick<DeviceListRow, 'id' | 'customer_id' | 'final_cost' | 'status' | 'received_at'>>(
          (a, b) => supabase.from('devices_list').select('id, customer_id, final_cost, status, received_at', { count: 'exact' }).in('customer_id', ids).is('deleted_at', null).order('id').range(a, b),
          (r) => r.id,
        )
      ).rows,
    );
    return { q: deb, limit: max, customers: c.rows, total: c.total, stats: statsOf(devices) };
  };
  const { data: loaded, error, reload } = useLoad(() => fetchCustomers(limit), [deb, limit]);
  const data = loaded?.q === deb ? loaded : undefined;
  // الدين الفعلي من الدفتر (customers_owed، نفس حساب تنبيه "عليه فلوس")، مرة واحدة للقايمة كلها. لو فشل: "—" مش صفر
  const { data: owed, reload: reloadOwed } = useLoad(async () => (seesOwed ? new Map((await rpc<{ customer_id: string; debt: number }[]>('customers_owed')).map((m) => [m.customer_id, Number(m.debt)])) : null), [seesOwed]);
  useLiveRefresh(() => {
    reload();
    reloadOwed();
  });

  return (
    <div>
      <PageHeader
        title={t('customers.title')}
        sub={t('customers.sub')}
        actions={
          <div className="flex items-center gap-2">
            {can('customers', 'add') && (
              <Button icon={<Upload className="size-4" />} onClick={() => setImporting(true)} data-testid="customers-import">
                {t('custImport.button')}
              </Button>
            )}
            <ExportMenu
              testid="customers-export"
              disabled={!data}
              table={async () => {
                const all = data!.customers.length < data!.total ? await fetchCustomers(Infinity) : data!;
                return {
                  title: t('customers.title'),
                  meta: deb ? [t('export.search', { v: deb })] : [],
                  columns: [
                    { header: t('customers.cols.name') },
                    { header: t('customers.cols.phone') },
                    { header: t('customers.cols.area') },
                    { header: t('customers.cols.category') },
                    { header: t('customers.cols.devices'), type: 'int', total: true },
                    { header: t('customers.cols.spent'), type: 'money', total: true },
                    { header: t('customers.cols.last'), type: 'date' },
                  ],
                  rows: all.customers.map((c) => {
                    const s = all.stats.get(c.id) ?? NONE;
                    return [c.name, c.phone, c.area, t(`customers.categories.${c.category}`), s.devices, s.spent, s.last];
                  }),
                };
              }}
            />
          </div>
        }
      />
      <CustomersImportDialog open={importing} onOpenChange={setImporting} onDone={reload} />
      <Panel className="mb-3 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('customers.search')}
            aria-label={t('customers.search')}
            className="h-9 w-full rounded-md border border-line bg-sunken/60 pe-3 ps-9 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none"
          />
        </div>
      </Panel>
      {error ? (
        <Panel>
          <ErrorState message={error} onRetry={reload} />
        </Panel>
      ) : !data ? (
        <Panel className="flex flex-col gap-2 p-3">
          {[0, 1, 2, 3].map((k) => (
            <Skeleton key={k} className="h-12 w-full" />
          ))}
        </Panel>
      ) : data.customers.length === 0 ? (
        <Panel>
          <EmptyState line="shield" title={t('customers.empty')}>
            {t('customers.emptyText')}
          </EmptyState>
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          <ul className="divide-y divide-glass-border">
            {data.customers.map((c, i) => {
              const s = data.stats.get(c.id) ?? NONE;
              const debt = owed && (owed.get(c.id) ?? 0);
              return (
                <motion.li key={c.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 15) * 0.015 }}>
                  <button type="button" onClick={() => navigate(`/customers/${c.id}`)} className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-start text-sm transition-colors hover:bg-raised/50 sm:grid-cols-[minmax(0,1.4fr)_120px_80px_120px_110px]', seesOwed && 'lg:grid-cols-[minmax(0,1.4fr)_110px_48px_120px_120px_100px]')}>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-fg">
                        <bdi>{c.name}</bdi>
                      </div>
                      <div className="truncate text-2xs text-fg-3">
                        <span className="num" dir="ltr">
                          {c.phone}
                        </span>
                        {c.area && ` · ${c.area}`}
                      </div>
                    </div>
                    <CategoryBadge c={c.category} />
                    <span className="num hidden text-fg-2 sm:block">{f.number(s.devices)}</span>
                    {/* الموبايل: سطر تاني فيه الرقمين. وسط: فوق بعض في نفس العمود. الكمبيوتر: كل رقم في عمود */}
                    <span className="col-span-2 grid grid-cols-2 gap-x-3 gap-y-1 sm:col-span-1 sm:grid-cols-1 lg:contents">
                      <Amount label={t('customers.cols.spent')} value={f.money(s.spent)} currency={f.currency(shop.currency)} testid="customer-delivered" />
                      {seesOwed && <Amount label={t('customers.cols.owed')} value={debt == null ? t('common.none') : f.money(debt)} currency={debt == null ? '' : f.currency(shop.currency)} tone={debt ? 'text-warn' : undefined} testid="customer-owed" />}
                    </span>
                    <span className="hidden text-xs text-fg-3 sm:block">{s.last ? f.date(s.last) : t('common.none')}</span>
                  </button>
                </motion.li>
              );
            })}
          </ul>
          <MoreRows shown={data.customers.length} total={data.total} busy={data.limit < limit} onMore={() => setLimit((n) => n + PAGE)} />
        </Panel>
      )}
    </div>
  );
}

/** مبلغ بعنوانه (القايمة من غير سطر عناوين) */
function Amount({ label, value, currency, tone = 'text-fg-2', testid }: { label: string; value: string; currency: string; tone?: string; testid: string }) {
  return (
    <span className="min-w-0" data-testid={testid}>
      <span className="block text-2xs text-fg-3">{label}</span>
      <span className={cn('num', tone)}>{value}</span> <span className="text-2xs text-fg-3">{currency}</span>
    </span>
  );
}

/** ملف العميل: بياناته، وتصنيفه، وأجهزته السابقة، وإجمالي الأجهزة اللي اتسلّمت */
export function CustomerProfileScreen() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  const { shop, profile } = useMe();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const canCorrect = useCanCorrect()('customers');
  const [del, setDel] = useState(false);
  const [wa, setWa] = useState(false);
  const { grant } = usePerms();
  const { data, error, loading, reload } = useLoad(async () => {
    const [c, d] = await Promise.all([
      supabase.from('customers').select('id, name, phone, area, category, marketing_ok').eq('id', id).maybeSingle(),
      supabase.from('devices').select('id, order_no, brand, model, status, received_at, delivered_at, tracking_token, warranty_until, est_minutes').eq('customer_id', id).is('deleted_at', null).order('received_at', { ascending: false }),
    ]);
    const devices = (must(d) ?? []) as { id: string; order_no: string; brand: string; model: string; status: DeviceStatus; received_at: string; delivered_at: string | null; tracking_token: string; warranty_until: string | null; est_minutes: number | null }[];
    const costs = devices.length ? must(await supabase.from('device_costs').select('device_id, final_cost').in('device_id', devices.map((x) => x.id))) : [];
    return { customer: must(c) as CustomerRow | null, devices, costs: (costs ?? []) as { device_id: string; final_cost: number | null }[] };
  }, [id]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton className="h-40 w-full" />;
  if (!data.customer) return <EmptyState line="scan" title={t('device.notFound')} />;
  const c = data.customer;
  const delivered = new Set(data.devices.filter((d) => d.status === 'delivered').map((d) => d.id));
  const spent = sumPiasters(data.costs.filter((x) => delivered.has(x.device_id)).map((x) => x.final_cost));
  const suggestion = suggestCategory({ devices: data.devices.length, spentMinor: spent });
  const last = data.devices[0];
  const target: MessageTarget | null = last
    ? { deviceId: last.id, customerId: c.id, customerName: c.name, phone: c.phone, orderNo: last.order_no, device: `${last.brand} ${last.model}`, status: last.status, token: last.tracking_token, cost: null, warrantyUntil: last.warranty_until, etaMinutes: last.est_minutes }
    : null;

  async function update(patch: Partial<CustomerRow>) {
    const { error: e } = await supabase.from('customers').update(patch).eq('id', c.id);
    if (e) return toast({ tone: 'danger', title: errorMessage(e) });
    toast({ tone: 'ok', title: t('customers.saved') });
    reload();
  }

  return (
    <div className="max-w-5xl">
      <button type="button" onClick={() => navigate('/customers')} className="mb-3 inline-flex items-center gap-1.5 text-sm text-fg-3 hover:text-fg">
        <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden /> {t('customers.title')}
      </button>
      <CustomerDebtBanner key={c.id} customerId={c.id} detailsTo={grant('finance') ? `/finance/customer/${c.id}` : null} />
      <Panel elevated glow className="mb-4 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="grid size-12 place-items-center rounded-lg border border-glass-border bg-raised text-lg font-semibold text-fg-2">{c.name.trim().charAt(0)}</div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold text-fg">
              <bdi>{c.name}</bdi>
            </h1>
            <div className="text-sm text-fg-3">
              <span className="num" dir="ltr">
                {c.phone}
              </span>
              {c.area && ` · ${c.area}`}
            </div>
          </div>
          {profile.role === 'owner' && (
            <Link to={`/finance/customer/${c.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-fg-2 hover:border-accent hover:text-fg">
              <FileText className="size-4" aria-hidden /> {t('fin.statement')}
            </Link>
          )}
          {target && <WhatsAppButton onClick={() => setWa(true)} />}
          {canCorrect && (
            <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setDel(true)} data-testid="customer-delete">
              {t('del.delete')}
            </Button>
          )}
        </div>
        <DeleteDialog target={del ? { kind: 'customer', id: c.id, name: c.name } : null} onOpenChange={setDel} onDone={() => navigate('/customers')} />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('customers.visits')} value={f.number(data.devices.length)} />
          <Stat label={t('customers.spent')} value={`${f.money(spent)} ${f.currency(shop.currency)}`} />
          <div className="col-span-2 flex flex-col gap-1.5 rounded-md border border-glass-border bg-sunken/40 px-3 py-2">
            <span className="readout-label">{t('customers.cols.category')}</span>
            <div className="flex items-center gap-2">
              <Select value={c.category} onChange={(e) => void update({ category: e.target.value as CustomerCategory })} aria-label={t('customers.cols.category')} className="h-8">
                {CATS.map((k) => (
                  <option key={k} value={k}>
                    {t(`customers.categories.${k}`)}
                  </option>
                ))}
              </Select>
              {suggestion !== c.category && <span className="shrink-0 text-2xs text-fg-3">{t('customers.suggested', { c: t(`customers.categories.${suggestion}`) })}</span>}
            </div>
          </div>
        </div>
        <Checkbox className="mt-3" checked={c.marketing_ok} onChange={(v) => void update({ marketing_ok: v })} label={t('customers.marketing')} />
      </Panel>
      {/* C8: بوابة عميل الجملة (اختياري) */}
      <PortalPanel customerId={c.id} phone={c.phone} />
      <Panel>
        <PanelHeader title={t('customers.history')} />
        <ul className="divide-y divide-glass-border">
          {data.devices.map((d) => (
            <li key={d.id}>
              <Link to={`/devices/${d.id}`} state={{ bg: location }} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-raised/50">
                <span className="num w-[86px] shrink-0 text-fg" dir="ltr">
                  {d.order_no}
                </span>
                <span className="min-w-0 flex-1 truncate text-fg">
                  {d.brand} {d.model}
                </span>
                <StatusBadge status={d.status} size="sm" />
                <span className="hidden w-24 text-end text-xs text-fg-3 sm:block">{f.date(d.received_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
      <WhatsAppDialog open={wa} onOpenChange={setWa} target={target} initial="status" />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-glass-border bg-sunken/40 px-3 py-2">
      <div className="readout-label">{label}</div>
      <div className="num mt-0.5 truncate text-md text-fg">{value}</div>
    </div>
  );
}
