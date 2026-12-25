import { describe, expect, it } from 'vitest';
import { favoriteEntries, granted, groupOf, isActiveEntry, navGroups } from './navGroups';

const keys = (r: Parameters<typeof navGroups>[0]) => navGroups(r).flatMap((g) => g.items.map((i) => i.key));

describe('القايمة الجانبية في مجموعات بالصلاحيات', () => {
  it('صاحب المحل بيشوف كل المجموعات بالترتيب', () => {
    expect(navGroups({ role: 'owner', isAdmin: false }).map((g) => g.key)).toEqual(['top', 'repair', 'sales', 'finance', 'people', 'reports', 'settings']);
  });
  it('الاستقبال: من غير المالية والتقارير والشركاء والموردين، وبيشوف الدرج بتاعه', () => {
    const k = keys({ role: 'reception', isAdmin: false });
    for (const x of ['finance', 'partners', 'reports', 'audit', 'suppliers', 'purchases', 'stocktake', 'expenses', 'technicians', 'team', 'admin']) expect(k, x).not.toContain(x);
    for (const x of ['intake', 'devices', 'sale', 'inventory', 'drawer', 'customers', 'settings']) expect(k, x).toContain(x);
  });
  it('الفني: شغله والأجهزة والمخزون، من غير فلوس ولا عملاء ولا بيع', () => {
    const k = keys({ role: 'technician', isAdmin: false });
    expect(k).toEqual(expect.arrayContaining(['work', 'devices', 'inventory']));
    for (const x of ['intake', 'customers', 'sale', 'finance', 'drawer', 'partners', 'reports', 'suppliers']) expect(k, x).not.toContain(x);
    // مجموعات فاضية ما بتظهرش
    expect(navGroups({ role: 'technician', isAdmin: false }).map((g) => g.key)).not.toContain('finance');
  });
  it('مدير التسويق: التذكيرات والإعدادات بس (حتى بجدول صلاحيات فاضي)، والبند ده مش لحد غيره', () => {
    for (const perms of [undefined, {}]) expect(keys({ role: 'marketing', isAdmin: false, perms })).toEqual(['marketing', 'settings']);
    for (const role of ['owner', 'reception', 'technician'] as const) expect(keys({ role, isAdmin: false }), role).not.toContain('marketing');
  });
  it('P: كاشير المبيعات (جدول صلاحيات) ما بيشوفش الأجهزة ولا الاستلام ولا الفنيين في القايمة، وبيشوف البيع والمخزون والعملاء', () => {
    const cashier = { customers: ['view', 'add'], inventory: ['view'], sales: ['view', 'add', 'edit'], cashbox: ['view', 'add'] };
    const k = keys({ role: 'reception', isAdmin: false, perms: cashier });
    for (const x of ['intake', 'devices', 'technicians']) expect(k, x).not.toContain(x);
    for (const x of ['sale', 'inventory', 'customers', 'drawer']) expect(k, x).toContain(x);
  });
  it('P: نوع الفرع: "صيانة بس" ما فيهاش بيع، و"مبيعات بس" ما فيهاش استلام ولا أجهزة', () => {
    expect(keys({ role: 'owner', isAdmin: false, branchKind: 'repair' })).not.toContain('sale');
    expect(keys({ role: 'owner', isAdmin: false, branchKind: 'repair' })).toContain('intake');
    const s2 = keys({ role: 'owner', isAdmin: false, branchKind: 'sales' });
    for (const x of ['intake', 'devices', 'technicians']) expect(s2, x).not.toContain(x);
    expect(s2).toContain('sale');
    // "كل الفروع": كل حاجة
    expect(keys({ role: 'owner', isAdmin: false, branchKind: 'both' })).toEqual(keys({ role: 'owner', isAdmin: false }));
  });
  it('المشرف بس بيشوف لوحة المشرف، وكل بند ليه مفتاح واحد في المجموعة بتاعته', () => {
    expect(keys({ role: 'owner', isAdmin: true })).toContain('admin');
    expect(keys({ role: 'owner', isAdmin: false })).not.toContain('admin');
  });
  it('البند النشط والمجموعة المفتوحة (?do= بيفرّق بين بيع والمخزون)، والمفضلة بالصلاحيات', () => {
    const g = navGroups({ role: 'owner', isAdmin: false });
    const all = g.flatMap((x) => x.items);
    const inv = all.find((i) => i.key === 'inventory')!;
    const sale = all.find((i) => i.key === 'sale')!;
    expect(isActiveEntry(inv, '/inventory', '')).toBe(true);
    expect(isActiveEntry(inv, '/inventory', '?do=sale')).toBe(false);
    expect(isActiveEntry(sale, '/inventory', '?do=sale')).toBe(true);
    expect(isActiveEntry(all.find((i) => i.key === 'devices')!, '/devices/abc', '')).toBe(false);
    expect(groupOf(g, '/partners', '')).toBe('finance');
    expect(groupOf(g, '/intake', '')).toBe('repair');
    const rec = navGroups({ role: 'reception', isAdmin: false });
    expect(favoriteEntries(rec, ['finance', 'intake']).map((i) => i.key)).toEqual(['intake']);
  });
  it('P المرحلة التانية: صاحب المحل بيدي الاستقبال الوضع المالي والمشتريات، والفني عمره ما بياخدهم', () => {
    const base = { devices: ['view'], sales: ['view', 'add'], inventory: ['view'] };
    const rec = keys({ role: 'reception', isAdmin: false, perms: base });
    expect(rec).not.toContain('finance');
    expect(rec).not.toContain('purchases');
    const more = { ...base, finance: ['view'], purchases: ['view', 'add'], reports: ['view'], audit: ['view'] };
    const rec2 = keys({ role: 'reception', isAdmin: false, perms: more });
    expect(rec2).toEqual(expect.arrayContaining(['finance', 'cashboxes', 'purchases', 'suppliers', 'reports', 'audit']));
    expect(rec2).not.toContain('expenses');
    expect(rec2).not.toContain('partners');
    // الفني: حتى لو متعلّم
    const tech = keys({ role: 'technician', isAdmin: false, perms: { ...more, devices: ['view', 'edit'] } });
    expect(tech).not.toContain('finance');
    expect(tech).not.toContain('purchases');
    // لسه الجدول ما وصلش: مفيش حاجة زيادة
    expect(granted('reception', null, 'finance')).toBe(false);
    expect(granted('owner', null, 'finance')).toBe(true);
  });
});
