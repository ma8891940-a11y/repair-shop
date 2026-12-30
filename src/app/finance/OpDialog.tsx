import { useEffect, useMemo, useState, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { allRows } from '../../lib/allRows';
import { cacheSet, localDb } from '../../offline/outbox';
import { parsePounds } from '../../lib/money';
import { errorMessage, isOpChanged, overpayCap } from '../../lib/errors';
import { useFormat } from '../../i18n/format';
import { useMe } from '../auth';
import { useLoad } from '../useLoad';
import { cashboxesFor, loadAllCashboxes, opId, pickBox, rpc, useAccountName, type Account, type Cashbox } from '../ledgerApi';
import { useBranch } from '../branch';
import { ChipAdd, ChipRemove } from '../ChipEdit';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Input, Select, Textarea } from '../../ui/Field';
import { Alert } from '../../ui/Feedback';
import { Checkbox } from '../../ui/Checkbox';
import { useToast } from '../../ui/Toast';
import { shouldQueue, useSync } from '../../offline/sync';

/** العمليات اللي ليها فورم واحد بسيط (مبلغ + خزنة + طرف) */
export const OPS = ['payment', 'expense', 'transfer', 'capital', 'drawing', 'supplier_payment', 'salary', 'salary_payment', 'advance', 'advance_settle'] as const;
export type Op = (typeof OPS)[number];

type Need = 'cashbox' | 'to' | 'customer' | 'supplier' | 'employee' | 'expense';
const NEEDS: Record<Op, Need[]> = {
  payment: ['customer', 'cashbox'],
  expense: ['expense', 'cashbox'],
  transfer: ['cashbox', 'to'],
  capital: ['cashbox'],
  drawing: ['cashbox'],
  supplier_payment: ['supplier', 'cashbox'],
  salary: ['employee'],
  salary_payment: ['employee', 'cashbox'],
  advance: ['employee', 'cashbox'],
  advance_settle: ['employee'],
};

export interface OpFixed {
  customer?: { id: string; name: string };
  supplier?: { id: string; name: string };
  employee?: { id: string; name: string };
  device?: { id: string; label: string; branch?: string };
  cashbox?: string;
  amount?: number;
  /** الباقي على العميل (بالقروش). الدفعة اللي أكبر منه محتاجة تأكيد إن الزيادة رصيد للعميل */
  due?: number | null;
}

/** القوايم اللي الفورم محتاجها (الخزن، وأنواع المصروفات، والموردين، والموظفين) */
async function loadOpLists(op: Op, fixed: OpFixed) {
  const needs = NEEDS[op];
  const [cbs, exp, sup, emp] = await Promise.all([
    needs.includes('cashbox') || needs.includes('to') ? loadAllCashboxes() : Promise.resolve([] as Cashbox[]),
    needs.includes('expense') ? supabase.from('accounts').select('id, code, name, type, kind, method, holder_id, active').eq('kind', 'expense').eq('active', true).order('created_at') : Promise.resolve({ data: [] }),
    needs.includes('supplier') && !fixed.supplier ? allRows<{ id: string; name: string }>((a, z) => supabase.from('suppliers').select('id, name', { count: 'exact' }).is('deleted_at', null).order('name').order('id').range(a, z), (r) => r.id) : Promise.resolve({ rows: [] }),
    needs.includes('employee') && !fixed.employee ? supabase.from('profiles').select('id, full_name').is('deleted_at', null).order('full_name') : Promise.resolve({ data: [] }),
  ]);
  return { cbs, exp: (exp.data ?? []) as Account[], sup: sup.rows as { id: string; name: string }[], emp: (emp.data ?? []) as { id: string; full_name: string }[] };
}
const opListsKey = (op: Op, userId: string) => `op-lists:${op}:${userId}`;

/** بيحفظ قوايم الفورم على الجهاز والنت شغال، عشان الدفعة تتسجل بخزنة صح لو النت فصل بعدين */
export async function warmOpLists(op: Op, userId: string) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  await cacheSet(localDb(), opListsKey(op, userId), await loadOpLists(op, {}));
}

/** فورم عملية فلوس واحدة. كل عملية بتتسجل بدالة في قاعدة البيانات (قيد متوازن جوه transaction) */
export function OpDialog({ op, open, onOpenChange, fixed = {}, onDone }: { op: Op; open: boolean; onOpenChange: (v: boolean) => void; fixed?: OpFixed; onDone?: () => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const { shop, profile } = useMe();
  const toast = useToast();
  const accName = useAccountName();
  const needs = NEEDS[op];
  const [amount, setAmount] = useState('');
  const [chosen, setCashbox] = useState(fixed.cashbox ?? '');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const [expense, setExpense] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [id, setId] = useState(opId);
  const [overOk, setOverOk] = useState(false);
  // السقف اللي القاعدة رفضت بيه (فرع تاني، أو حد دفع وهي مفتوحة): بيبقى هو الباقي، فالتأكيد يظهر
  const [cap, setCap] = useState<number | null>(null);
  const sync = useSync();

  // نسخة على الجهاز (وهو مفتوح بس) عشان الدفعة تتسجل بخزنة صح والنت فاصل
  const lists = useLoad(async () => (open ? loadOpLists(op, fixed) : null), [open, op], { cacheKey: open ? opListsKey(op, profile.id) : undefined });

  // كل مرة الفورم يتفتح: عملية جديدة برقم جديد.
  // بند مصروف جديد: رقم ثابت لحد ما الإضافة تتأكد
  const [typeId, setTypeId] = useState(opId);
  // useLayoutEffect: القيم الأولية بتتحط قبل ما النافذة تترسم، فاللي المستخدم بيكتبه بسرعة ما يتمسحش (كان بيحصل على جهاز بطيء)
  // واللي المستخدم كتبه في المبلغ ما بيتكتبش فوقه أبدًا وهي مفتوحة (حتى لو التهيئة اتعادت لأي سبب)
  const typedAmount = useRef(false);
  useLayoutEffect(() => {
    if (!open) {
      typedAmount.current = false;
      return;
    }
    setId(opId());
    if (!typedAmount.current) setAmount(fixed.amount ? String(fixed.amount / 100) : '');
    setNote('');
    setErr(null);
    setOverOk(false);
    setTo('');
    setParty('');
    setExpense('');
    setCashbox(fixed.cashbox ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, op]);
  // B: خزن فرع الجهاز (أو الفرع الشغال). التحويل بين الخزن: "إلى" ممكن تكون في أي فرع
  const br = useBranch();
  const opBranch = fixed.device?.branch ?? (br.multi ? br.working?.id : null);
  const myCbs = useMemo(() => cashboxesFor(lists.data?.cbs ?? [], opBranch), [lists.data, opBranch]);
  useEffect(() => {
    const l = lists.data;
    if (!l) return;
    if (!expense && l.exp.length) setExpense(l.exp[0].id);
  }, [lists.data, expense]);
  // من القايمة المعروضة دايمًا، مش من اختيار متخزن من فتحة فاتت على فرع تاني
  const cashbox = fixed.cashbox ?? pickBox(myCbs, chosen);

  const amountMinor = useMemo(() => parsePounds(amount), [amount]);
  const partyId = fixed.customer?.id ?? fixed.supplier?.id ?? fixed.employee?.id ?? party;
  // 0109: دفعة على الحساب (من غير جهاز): الباقي = دين العميل من غير العربون، نفس رقم customer_money.
  // دفعة على جهاز لسه من غير سعر: عربون من غير حد، زي القاعدة
  const onAccount = op === 'payment' && !fixed.device && fixed.due == null;
  const owed = useLoad(async () => {
    if (!open || !onAccount || !partyId) return null;
    const rows = await rpc<{ debt: number }[]>('customer_money', { p_customer: partyId });
    return Number(rows[0]?.debt ?? 0);
  }, [open, onAccount, partyId]);
  const due = cap ?? fixed.due ?? (onAccount ? owed.data : null) ?? null;
  // دفعة أكبر من الباقي: متتسجلش غير بتأكيد. القيد نفسه زي ما هو (الذمم بتاخد المبلغ كله)، فالزيادة بتبقى رصيد للعميل مرة واحدة
  const extra = op === 'payment' && due != null && amountMinor != null && amountMinor > due ? amountMinor - due : 0;
  const blockedOver = extra > 0 && !overOk;
  const reasonNeeded = op === 'capital' || op === 'drawing';
  // الباقي اتغير وهي مفتوحة (دفعة من جهاز تاني مثلًا): التأكيد القديم ما يعديش زيادة أكبر
  useEffect(() => setOverOk(false), [due]);
  useEffect(() => setCap(null), [open, op, partyId]);

  async function submit() {
    setErr(null);
    // القوايم لسه بتتحمّل: ما نبعتش طلب ناقص
    if (!lists.data) return;
    if (!amountMinor || amountMinor <= 0) return setErr(t('fin.errAmount'));
    if (blockedOver) return setErr(t('fin.overTitle'));
    if ((needs.includes('cashbox') || needs.includes('to')) && !cashbox) return setErr(t('fin.errCashbox'));
    if (needs.includes('expense') && !expense) return setErr(t('fin.errExpense'));
    if ((needs.includes('supplier') || needs.includes('employee') || needs.includes('customer')) && !partyId) return setErr(t('fin.errParty'));
    if (needs.includes('to') && (!to || to === cashbox)) return setErr(t('fin.errTo'));
    const n = note.trim() || null;
    // رأس المال والسحب بيغيّروا فلوس صاحب المحل: لازم سبب (والقاعدة بترفض من غيره كمان)
    if (reasonNeeded && !n) return setErr(t('errors.db.E_REASON_REQUIRED'));
    const base = { p_id: id, p_amount: amountMinor };
    const calls: Record<Op, () => Promise<unknown>> = {
      payment: () => rpc('record_payment', payArgs),
      expense: () => rpc('record_expense', { ...base, p_account: expense, p_cashbox: cashbox, p_note: n }),
      transfer: () => rpc('transfer_cash', { ...base, p_from: cashbox, p_to: to, p_note: n }),
      capital: () => rpc('owner_capital', { ...base, p_cashbox: cashbox, p_note: n }),
      drawing: () => rpc('owner_drawing', { ...base, p_cashbox: cashbox, p_note: n }),
      supplier_payment: () => rpc('pay_supplier', { ...base, p_supplier: partyId, p_cashbox: cashbox, p_note: n }),
      salary: () => rpc('accrue_salary', { ...base, p_employee: partyId, p_note: n }),
      salary_payment: () => rpc('pay_salary', { ...base, p_employee: partyId, p_cashbox: cashbox, p_note: n }),
      advance: () => rpc('give_advance', { ...base, p_employee: partyId, p_cashbox: cashbox, p_note: n }),
      advance_settle: () => rpc('settle_advance', { ...base, p_employee: partyId, p_note: n }),
    };
    setBusy(true);
    // الدفعة بس بتتسجل بدون نت (من المواصفات)، وبنفس رقم العملية فما تتكررش
    // الموافقة على الزيادة بتتبعت لما تتعلّم بس: قاعدة أقدم من 0109 ما تعرفش المعامل، والدفعة العادية لازم تفضل شغالة عليها
    const payArgs = { ...base, p_customer: partyId, p_cashbox: cashbox, p_device: fixed.device?.id ?? null, p_note: n, ...(overOk ? { p_allow_overpay: true } : {}) };
    const queueIt = async () => {
      await sync.queue('payment', id, payArgs);
      toast({ tone: 'warn', title: t('sync.queued'), description: `${f.money(amountMinor)} ${f.currency(shop.currency)}` });
      onOpenChange(false);
      onDone?.();
    };
    if (op === 'payment' && !navigator.onLine) {
      await queueIt();
      setBusy(false);
      return;
    }
    try {
      await calls[op]();
      toast({ tone: 'ok', title: t('fin.done'), description: `${f.money(amountMinor)} ${f.currency(shop.currency)}` });
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      if (op === 'payment' && shouldQueue(e)) await queueIt();
      else {
        const over = overpayCap(e);
        if (over != null) setCap(over);
        setErr(errorMessage(e));
        // المتسجل من المرة الأولى يبان ورا النافذة
        if (isOpChanged(e)) onDone?.();
      }
    } finally {
      setBusy(false);
    }
  }

  const l = lists.data;
  const cashboxSelect = (value: string, set: (v: string) => void, label: string, exclude?: string, anyBranch = false) => (
    <Field label={label}>
      <Select value={value} onChange={(e) => set(e.target.value)} disabled={!!fixed.cashbox && set === setCashbox}>
        {!value && <option value="">{t('fin.pick')}</option>}
        {(anyBranch ? (l?.cbs ?? []) : myCbs)
          .filter((c) => c.id !== exclude)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {accName(c)}
            </option>
          ))}
      </Select>
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(`fin.ops.${op}`)}
      description={t(`fin.opsHint.${op}`)}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" needsNet={op !== 'payment'} loading={busy || (!lists.data && !lists.error)} onClick={() => void submit()} disabled={blockedOver || !(profile.role === 'owner' || profile.role === 'reception')}>
            {t('fin.record')}
          </Button>
        </>
      }
    >
      <form
        // جاهزة: القوايم وصلت والقيم الأولية اتحطت (الاختبارات بتستنى ده قبل ما تكتب)
        data-ready={lists.data ? 'true' : 'false'}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {fixed.customer && <ReadOnly label={t('fin.customer')} value={fixed.customer.name} />}
        {fixed.device && <ReadOnly label={t('fin.device')} value={fixed.device.label} mono />}
        {fixed.supplier && <ReadOnly label={t('fin.supplier')} value={fixed.supplier.name} />}
        {fixed.employee && <ReadOnly label={t('fin.employee')} value={fixed.employee.name} />}
        {needs.includes('supplier') && !fixed.supplier && (
          <Field label={t('fin.supplier')}>
            <Select value={party} onChange={(e) => setParty(e.target.value)}>
              <option value="">{t('fin.pick')}</option>
              {l?.sup.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {needs.includes('employee') && !fixed.employee && (
          <Field label={t('fin.employee')}>
            <Select value={party} onChange={(e) => setParty(e.target.value)}>
              <option value="">{t('fin.pick')}</option>
              {l?.emp.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {needs.includes('expense') && (
          <div className="flex flex-col gap-1">
            <Field label={t('fin.expenseItem')}>
              <Select value={expense} onChange={(e) => setExpense(e.target.value)}>
                {l?.exp.map((a) => (
                  <option key={a.id} value={a.id}>
                    {accName(a)}
                  </option>
                ))}
              </Select>
            </Field>
            {/* بنود المصروفات: إضافة بند أو قفل البند المختار من هنا (بصلاحية القوايم). القفل ما بيمسحش قيوده */}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="expense-types-edit">
              <ChipAdd
                onAdd={async (v) => {
                  const nid = typeId;
                  try {
                    await rpc('add_expense_type', { p_id: nid, p_name: v });
                  } catch (e) {
                    toast({ tone: 'danger', title: errorMessage(e) });
                    if (isOpChanged(e)) {
                      setTypeId(opId());
                      void lists.reload();
                    }
                    return false;
                  }
                  setTypeId(opId());
                  await lists.reload();
                  setExpense(nid);
                  return true;
                }}
                placeholder={t('fin.expenseItem')}
              />
              {expense && (
                <ChipRemove
                  label={accName(l?.exp.find((x) => x.id === expense))}
                  onRemove={async () => {
                    try {
                      await rpc('hide_expense_type', { p_id: expense });
                    } catch (e) {
                      toast({ tone: 'danger', title: errorMessage(e) });
                      return false;
                    }
                    setExpense('');
                    await lists.reload();
                    return true;
                  }}
                />
              )}
            </div>
          </div>
        )}
        {needs.includes('cashbox') && cashboxSelect(cashbox, setCashbox, needs.includes('to') ? t('fin.from') : t('fin.cashbox'))}
        {needs.includes('to') && cashboxSelect(to, setTo, t('fin.to'), cashbox, true)}
        <Field label={t('fin.amount')}>
          <Input autoFocus dir="ltr" inputMode="decimal" mono value={amount} onChange={(e) => {
            typedAmount.current = true;
            setAmount(e.target.value);
            setOverOk(false);
          }} placeholder="0" suffix={f.currency(shop.currency)} className="text-start text-md" />
        </Field>
        {extra > 0 && due != null && (
          <div data-testid="pay-over">
            <Alert tone="warn" title={t('fin.overTitle')}>
              {t('fin.overDetail', { due: `${f.money(due)} ${f.currency(shop.currency)}`, extra: `${f.money(extra)} ${f.currency(shop.currency)}` })}
              <Checkbox className="mt-2" checked={overOk} onChange={setOverOk} label={t('fin.overConfirm')} />
            </Alert>
          </div>
        )}
        <Field label={reasonNeeded ? t('fin.reason') : t('fin.note')} required={reasonNeeded}>
          <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {lists.error && <Alert tone="danger">{lists.error}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ReadOnly({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-glass-border bg-sunken/40 px-3 py-2 text-sm">
      <span className="text-fg-3">{label}</span>
      <span className={mono ? 'num text-fg' : 'truncate font-medium text-fg'} dir={mono ? 'ltr' : undefined}>
        <bdi>{value}</bdi>
      </span>
    </div>
  );
}
