-- جوالك / Gawalak: ترقية مشروع Supabase لآخر نسخة، الجزء 11 من 17 (الملفات 0104_cash_shifts.sql لـ 0104_cash_shifts.sql).
-- بيتولد تلقائيًا: npm run db:setup-file. ما تعدّلوش بإيدك.
-- شغّل الأجزاء بالترتيب في SQL Editor (كل جزء لوحده: New query ← الصق ← Run): upgrade_part_1.sql ثم upgrade_part_2.sql ثم upgrade_part_3.sql ثم upgrade_part_4.sql ثم upgrade_part_5.sql ثم upgrade_part_6.sql ثم upgrade_part_7.sql ثم upgrade_part_8.sql ثم upgrade_part_9.sql ثم upgrade_part_10.sql ثم upgrade_part_11.sql ثم upgrade_part_12.sql ثم upgrade_part_13.sql ثم upgrade_part_14.sql ثم upgrade_part_15.sql ثم upgrade_part_16.sql ثم upgrade_part_17.sql.
-- آمن تشغّل أي جزء أكتر من مرة: اللي اتطبق قبل كده بيتخطى. ولو ملف فشل، اللي قبله بيفضل، وصلّح السبب وشغّل نفس الجزء تاني.
-- لو لقى ملف أحدث موجود وأقدم منه ناقص بيقف (E_UPGRADE_GAP). ولو جزء قبله لسه ما اتطبقش بيقف (E_UPGRADE_ORDER). الاتنين من غير تغيير.
-- ملفات الجزء ده: 0104_cash_shifts.sql

-- سجل الترقية (للنظام بس، من غير أي بيانات محلات)
create table if not exists public.app_migrations (version text primary key, applied_at timestamptz not null default now(), how text not null);
alter table public.app_migrations enable row level security;
revoke all on public.app_migrations from anon, authenticated;

-- 1) الملفات اللي موجودة فعلًا (من البصمة) بتتسجل، وأي فجوة بتوقف كل حاجة
do $chk$
declare
  first_missing text;
  later_present text;
begin
  if not exists (select 1 from public.app_migrations where version = '0001_phase1.sql') and (to_regclass('public.shops') is not null) then
    insert into public.app_migrations(version, how) values ('0001_phase1.sql', 'found: table shops');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0002_storage.sql') and (exists (select 1 from pg_policies where policyname = 'device_photos_upload')) then
    insert into public.app_migrations(version, how) values ('0002_storage.sql', 'found: policy device_photos_upload');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0003_shop_profile_realtime.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name = 'country')) then
    insert into public.app_migrations(version, how) values ('0003_shop_profile_realtime.sql', 'found: column shops.country');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0004_error_codes.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tg_block_delete' and position('raise exception ''E_HARD_DELETE'';' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0004_error_codes.sql', 'found: function tg_block_delete');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0005_device_passcode.sql') and (to_regclass('public.device_passcodes') is not null) then
    insert into public.app_migrations(version, how) values ('0005_device_passcode.sql', 'found: table device_passcodes');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0006_invite_name.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'my_pending_invite' and position('select s.name, i.role, i.full_name' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0006_invite_name.sql', 'found: function my_pending_invite');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0007_phase2_customer.sql') and (to_regclass('public.tracking_attempts') is not null) then
    insert into public.app_migrations(version, how) values ('0007_phase2_customer.sql', 'found: table tracking_attempts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0008_ledger.sql') and (to_regclass('public.accounts') is not null) then
    insert into public.app_migrations(version, how) values ('0008_ledger.sql', 'found: table accounts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0009_tracking_guess_limit.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tracking_attempts' and column_name = 'guess')) then
    insert into public.app_migrations(version, how) values ('0009_tracking_guess_limit.sql', 'found: column tracking_attempts.guess');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0010_default_cashboxes.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'ensure_ledger_accounts' and position('select unnest(array[''cash'', ''wallet'', ''instapay'', ''bank_transfer'', ''card''])' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0010_default_cashboxes.sql', 'found: function ensure_ledger_accounts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0011_finance_drilldown.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'cashbox_daily' and position('select l.account_id, (date_trunc(''day'', e.occurred_at at time zone ''Africa/Cairo''))::date, sum(l.debit - l.credit)::bigint' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0011_finance_drilldown.sql', 'found: function cashbox_daily');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0012_spec_completion.sql') and (to_regclass('public.purchases') is not null) then
    insert into public.app_migrations(version, how) values ('0012_spec_completion.sql', 'found: table purchases');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0014_technicians.sql') and (to_regclass('public.specialties') is not null) then
    insert into public.app_migrations(version, how) values ('0014_technicians.sql', 'found: table specialties');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0015_offline_backup.sql') and (to_regclass('public.shop_backups') is not null) then
    insert into public.app_migrations(version, how) values ('0015_offline_backup.sql', 'found: table shop_backups');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0016_shop_identity.sql') and (to_regclass('public.shop_branding') is not null) then
    insert into public.app_migrations(version, how) values ('0016_shop_identity.sql', 'found: table shop_branding');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0017_growth.sql') and (to_regclass('public.plans') is not null) then
    insert into public.app_migrations(version, how) values ('0017_growth.sql', 'found: table plans');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0018_account_state.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'my_account' and position('''profile'', (select jsonb_build_object(''id'', p.id, ''shop_id'', p.shop_id, ''full_name'', p.full_name, ''email'', p.email, ''role'', p.role::text, ''deleted_at'', p.deleted_at)' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0018_account_state.sql', 'found: function my_account');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0019_extras.sql') and (to_regclass('public.issue_presets') is not null) then
    insert into public.app_migrations(version, how) values ('0019_extras.sql', 'found: table issue_presets');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0020_admin_paging.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_shops' and position('declare q text := nullif(trim(coalesce(p_search, '''')), '''');' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0020_admin_paging.sql', 'found: function admin_shops');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0021_spec_rules.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'routes' and column_name = 'warranty_days')) then
    insert into public.app_migrations(version, how) values ('0021_spec_rules.sql', 'found: column routes.warranty_days');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0023_restore.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'restoring' and position('select coalesce(current_setting(''warsha.restore'', true), '''') = ''on''' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0023_restore.sql', 'found: function restoring');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0024_signout.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'end_my_session' and position('sid := nullif(auth.jwt() ->> ''session_id'', '''')::uuid;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0024_signout.sql', 'found: function end_my_session');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0025_integrity.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'integrity_report' and position('declare s uuid := public.current_shop_id(); out jsonb := ''[]''::jsonb; r record; inv bigint; mv bigint;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0025_integrity.sql', 'found: function integrity_report');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0026_edit_delete.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'can_correct')) then
    insert into public.app_migrations(version, how) values ('0026_edit_delete.sql', 'found: column profiles.can_correct');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0027_inventory.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'items' and column_name = 'category')) then
    insert into public.app_migrations(version, how) values ('0027_inventory.sql', 'found: column items.category');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0028_opening.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'opening_balance' and position('cap uuid := public.ledger_acc(''capital'');' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0028_opening.sql', 'found: function opening_balance');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0029_partners.sql') and (to_regclass('public.partners') is not null) then
    insert into public.app_migrations(version, how) values ('0029_partners.sql', 'found: table partners');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0030_party_links.sql') and (to_regclass('public.party_links') is not null) then
    insert into public.app_migrations(version, how) values ('0030_party_links.sql', 'found: table party_links');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0031_partner_capital.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'ensure_partner_accounts' and position('(p_shop, ''retained'', ''equity'', ''retained''),' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0031_partner_capital.sql', 'found: function ensure_partner_accounts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0032_lists.sql') and (to_regclass('public.shop_lists') is not null) then
    insert into public.app_migrations(version, how) values ('0032_lists.sql', 'found: table shop_lists');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0033_assistant.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'area')) then
    insert into public.app_migrations(version, how) values ('0033_assistant.sql', 'found: column ai_usage.area');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0034_branches.sql') and (to_regclass('public.branches') is not null) then
    insert into public.app_migrations(version, how) values ('0034_branches.sql', 'found: table branches');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0035_lists_everywhere.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'devices' and column_name = 'device_type')) then
    insert into public.app_migrations(version, how) values ('0035_lists_everywhere.sql', 'found: column devices.device_type');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0036_roles.sql') and (to_regclass('public.roles') is not null) then
    insert into public.app_migrations(version, how) values ('0036_roles.sql', 'found: table roles');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0037_item_details.sql') and (to_regclass('public.uncosted_sales') is not null) then
    insert into public.app_migrations(version, how) values ('0037_item_details.sql', 'found: table uncosted_sales');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0038_roles_grant.sql') and (exists (select 1 from pg_policies where policyname = 'staff_moves_select')) then
    insert into public.app_migrations(version, how) values ('0038_roles_grant.sql', 'found: policy staff_moves_select');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0039_payment_plans.sql') and (to_regclass('public.payment_plans') is not null) then
    insert into public.app_migrations(version, how) values ('0039_payment_plans.sql', 'found: table payment_plans');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0040_branch_books.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'branch_lines_raw' and position('declare s uuid := public.current_shop_id(); inv uuid;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0040_branch_books.sql', 'found: function branch_lines_raw');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0041_analytics.sql') and (to_regclass('public.branch_goals') is not null) then
    insert into public.app_migrations(version, how) values ('0041_analytics.sql', 'found: table branch_goals');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0042_app_brand.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'public_app_brand' and position('''name'', left(nullif(trim(s.extras -> ''app'' ->> ''name''), ''''), 40),' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0042_app_brand.sql', 'found: function public_app_brand');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0043_printing.sql') and (to_regclass('public.printers') is not null) then
    insert into public.app_migrations(version, how) values ('0043_printing.sql', 'found: table printers');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0044_capture.sql') and (to_regclass('public.photo_upload_sessions') is not null) then
    insert into public.app_migrations(version, how) values ('0044_capture.sql', 'found: table photo_upload_sessions');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0045_checklists.sql') and (to_regclass('public.check_templates') is not null) then
    insert into public.app_migrations(version, how) values ('0045_checklists.sql', 'found: table check_templates');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0046_master.sql') and (to_regclass('public.shop_secrets') is not null) then
    insert into public.app_migrations(version, how) values ('0046_master.sql', 'found: table shop_secrets');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0047_mfa.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'mfa_ok' and position('select coalesce(auth.jwt() ->> ''aal'', ''aal1'') = ''aal2''' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0047_mfa.sql', 'found: function mfa_ok');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0048_used.sql') and (to_regclass('public.used_devices') is not null) then
    insert into public.app_migrations(version, how) values ('0048_used.sql', 'found: table used_devices');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0049_commissions.sql') and (to_regclass('public.commission_rules') is not null) then
    insert into public.app_migrations(version, how) values ('0049_commissions.sql', 'found: table commission_rules');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0050_insights.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'faults_by_model' and position('select d.brand, d.model, r.code, r.name,' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0050_insights.sql', 'found: function faults_by_model');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0051_demo.sql') and (to_regclass('public.demo_rows') is not null) then
    insert into public.app_migrations(version, how) values ('0051_demo.sql', 'found: table demo_rows');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0052_catalog.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name = 'catalog_token')) then
    insert into public.app_migrations(version, how) values ('0052_catalog.sql', 'found: column shops.catalog_token');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0053_portal.sql') and (to_regclass('public.wholesale_orders') is not null) then
    insert into public.app_migrations(version, how) values ('0053_portal.sql', 'found: table wholesale_orders');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0054_telegram.sql') and (to_regclass('public.shop_telegram') is not null) then
    insert into public.app_migrations(version, how) values ('0054_telegram.sql', 'found: table shop_telegram');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0055_eta_placeholder.sql') and (to_regclass('public.eta_settings') is not null) then
    insert into public.app_migrations(version, how) values ('0055_eta_placeholder.sql', 'found: table eta_settings');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0056_branch_features.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'commission_rules' and column_name = 'branch_id')) then
    insert into public.app_migrations(version, how) values ('0056_branch_features.sql', 'found: column commission_rules.branch_id');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0057_categories.sql') and (to_regclass('public.categories') is not null) then
    insert into public.app_migrations(version, how) values ('0057_categories.sql', 'found: table categories');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0058_web_push.sql') and (to_regclass('public.push_subscriptions') is not null) then
    insert into public.app_migrations(version, how) values ('0058_web_push.sql', 'found: table push_subscriptions');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0059_counters_branch.sql') and (exists (select 1 from pg_policies where policyname = 'counters_select_branch')) then
    insert into public.app_migrations(version, how) values ('0059_counters_branch.sql', 'found: policy counters_select_branch');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0060_sale_lines.sql') and (to_regclass('public.sale_lines') is not null) then
    insert into public.app_migrations(version, how) values ('0060_sale_lines.sql', 'found: table sale_lines');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0061_attendance.sql') and (to_regclass('public.attendance') is not null) then
    insert into public.app_migrations(version, how) values ('0061_attendance.sql', 'found: table attendance');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0062_vat.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'vat_bp' and position('when (sh.extras -> ''vat'' -> ''enabled'') is distinct from ''true''::jsonb then 0' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0062_vat.sql', 'found: function vat_bp');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0063_cheques.sql') and (to_regclass('public.cheques') is not null) then
    insert into public.app_migrations(version, how) values ('0063_cheques.sql', 'found: table cheques');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0064_day_report.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'day_cash_report' and position('if p_branch is null then raise exception ''E_FORBIDDEN''; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0064_day_report.sql', 'found: function day_cash_report');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0065_cheque_pending.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cheques' and column_name = 'device_id')) then
    insert into public.app_migrations(version, how) values ('0065_cheque_pending.sql', 'found: column cheques.device_id');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0066_commission_net.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'commission_preview' and position('declare d public.devices; techs uuid[]; n int; base bigint; fc bigint; r public.commission_rules; t uuid; share bigint;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0066_commission_net.sql', 'found: function commission_preview');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0067_idem_lock.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'ledger_idem' and position('if p is null then return null; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0067_idem_lock.sql', 'found: function ledger_idem');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0068_stock_adjust.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '_stock_in' and position('e := public.ledger_post(''opening'', p_item, left(coalesce(nullif(trim(p_memo), ''''), ''stock''), 300),' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0068_stock_adjust.sql', 'found: function _stock_in');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0069_sale_errors.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'record_sale' and position('if coalesce(l ->> ''qty'', '''') !~ ''^[0-9]{1,6}$'' or (l ->> ''qty'')::bigint <= 0 then raise exception ''E_BAD_QTY''; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0069_sale_errors.sql', 'found: function record_sale');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0070_perm_matrix.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'device_reach' and position('select public.current_app_role() = ''owner'' or exists (' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0070_perm_matrix.sql', 'found: function device_reach');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0071_device_children.sql') and (exists (select 1 from pg_policies where policyname = 'perm_upload_sessions_select')) then
    insert into public.app_migrations(version, how) values ('0071_device_children.sql', 'found: policy perm_upload_sessions_select');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0072_sale_line_return.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sale_lines' and column_name = 'return_of')) then
    insert into public.app_migrations(version, how) values ('0072_sale_line_return.sql', 'found: column sale_lines.return_of');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0073_shop_extras.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'set_shop_extras' and position('if p_patch is null or jsonb_typeof(p_patch) <> ''object'' or p_patch = ''{}''::jsonb then raise exception ''E_BAD_INPUT''; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0073_shop_extras.sql', 'found: function set_shop_extras');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0074_idem_cheque_plan.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'cheque_receive' and position('perform public.ledger_idem(p_id);' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0074_idem_cheque_plan.sql', 'found: function cheque_receive');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0075_delete_by_section.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'can_delete' and position('select public.current_app_role() in (''owner'', ''reception'')' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0075_delete_by_section.sql', 'found: function can_delete');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0076_debt_aging.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'debt_aging' and position('declare s uuid := public.current_shop_id(); today date := (now() at time zone ''Africa/Cairo'')::date; d date := coalesce(p_as_of, today);' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0076_debt_aging.sql', 'found: function debt_aging');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0077_period_lock.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name = 'books_locked_until')) then
    insert into public.app_migrations(version, how) values ('0077_period_lock.sql', 'found: column shops.books_locked_until');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0078_accountant_export.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'accountant_export' and position('s uuid := public.current_shop_id(); own boolean := public.current_app_role() = ''owner''; names boolean; res jsonb;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0078_accountant_export.sql', 'found: function accountant_export');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0079_purchase_orders.sql') and (to_regclass('public.purchase_orders') is not null) then
    insert into public.app_migrations(version, how) values ('0079_purchase_orders.sql', 'found: table purchase_orders');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0080_stock_count.sql') and (to_regclass('public.stock_counts') is not null) then
    insert into public.app_migrations(version, how) values ('0080_stock_count.sql', 'found: table stock_counts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0081_repair_invoice.sql') and (to_regclass('public.repair_invoices') is not null) then
    insert into public.app_migrations(version, how) values ('0081_repair_invoice.sql', 'found: table repair_invoices');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0082_order_prefix.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tg_device_defaults' and position('new.order_no := concat_ws(''-'', nullif(pre, ''''), y, lpad(n::text, greatest(4, length(n::text)), ''0''));' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0082_order_prefix.sql', 'found: function tg_device_defaults');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0083_print_perm.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'can_edit_print' and position('or (public.current_app_role() = ''reception'' and public.has_perm(''print_templates'', ''edit'')' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0083_print_perm.sql', 'found: function can_edit_print');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0084_party_branch.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'party_branch' and position('if public.current_app_role() = ''owner'' then return null; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0084_party_branch.sql', 'found: function party_branch');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0085_finance_branch.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'cashbox_daily' and position('where l.shop_id = public.current_shop_id() and e.occurred_at >= p_from and e.occurred_at < p_to and (br is null or a.branch_id = br)' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0085_finance_branch.sql', 'found: function cashbox_daily');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0086_finance_cards.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'financial_position' and position('''partners_due'', case when own then p.partners_due end,' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0086_finance_cards.sql', 'found: function financial_position');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0087_private_finance.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'perm_sections' and position('select array[''devices'', ''intake'', ''customers'', ''technicians'', ''inventory'', ''item_create'', ''sales'', ''purchases'', ''cashbox'', ''expenses'', ''finance'', ''private_finance'', ''partners'', ''reports'', ''staff'', ''settings'', ''print_templates'', ''audit'']' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0087_private_finance.sql', 'found: function perm_sections');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0088_print_layout.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'print_templates' and column_name = 'mode')) then
    insert into public.app_migrations(version, how) values ('0088_print_layout.sql', 'found: column print_templates.mode');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0089_print_background.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'printers' and column_name = 'offset_x')) then
    insert into public.app_migrations(version, how) values ('0089_print_background.sql', 'found: column printers.offset_x');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0090_print_versions.sql') and (to_regclass('public.print_template_versions') is not null) then
    insert into public.app_migrations(version, how) values ('0090_print_versions.sql', 'found: table print_template_versions');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0091_print_sticker.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'print_free_fields' and position('when p_doc = ''sticker'' then array[''shopName'', ''logo'', ''shopPhone'', ''shopAddress'', ''text'', ''orderNo'', ''date'', ''customer'', ''phone'', ''device'', ''imei'', ''issue'', ''warranty'', ''terms'', ''qr'', ''barcode'', ''price'', ''paid'', ''remaining'']' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0091_print_sticker.sql', 'found: function print_free_fields');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0092_customer_debt.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'customer_debt' and position('declare s uuid := public.current_shop_id(); br uuid := public.party_branch(); v bigint;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0092_customer_debt.sql', 'found: function customer_debt');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0093_customer_money.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'customer_money' and position('if p_customer is null then perform public.grant_require(''finance'', ''view''); end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0093_customer_money.sql', 'found: function customer_money');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0094_pickup_date.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'devices' and column_name = 'pickup_on')) then
    insert into public.app_migrations(version, how) values ('0094_pickup_date.sql', 'found: column devices.pickup_on');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0095_drawer_nonnegative.sql') and (exists (select 1 from pg_trigger where tgname = 'zz_cash_nonnegative' and tgrelid = to_regclass('public.journal_lines'))) then
    insert into public.app_migrations(version, how) values ('0095_drawer_nonnegative.sql', 'found: trigger zz_cash_nonnegative');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0097_allow_negative.sql') and (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'accounts' and column_name = 'allow_negative')) then
    insert into public.app_migrations(version, how) values ('0097_allow_negative.sql', 'found: column accounts.allow_negative');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0098_print_full_design.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'print_bg_ok' and position('and jsonb_typeof(p -> ''stock'') = ''string'' and p ->> ''stock'' in (''preprinted'', ''blank'', ''full'')' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0098_print_full_design.sql', 'found: function print_bg_ok');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0099_equity_scope.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'financial_position' and position('select a.code, a.kind, l.party_id, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0099_equity_scope.sql', 'found: function financial_position');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0100_tech_report_branch.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tech_report' and position('select distinct on (x.device_id) x.device_id, x.technician_id, x.finished_at, d.branch_id' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0100_tech_report_branch.sql', 'found: function tech_report');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0101_branch_net_worth.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'financial_position' and position('+ coalesce(sum(greatest(-b, 0)) filter (where kind = ''inventory'' and p_branch is null), 0))::bigint as payables,' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0101_branch_net_worth.sql', 'found: function financial_position');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0102_drop_unused_modules.sql') and (to_regclass('public.community_reports') is null and to_regclass('public.community_posts') is null and not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(array['community_feed', 'community_post', 'community_report', 'admin_reports', 'admin_moderate', 'add_video', 'review_video', 'ai_take', 'ai_take_area', 'assistant_info', 'assistant_settings', 'assistant_area_roles', 'has_private_data']::text[])) and exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'financial_position' and position('+ coalesce(sum(greatest(-b, 0)) filter (where kind = ''inventory'' and p_branch is null), 0))::bigint as payables,' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0102_drop_unused_modules.sql', 'found: dropped community_reports, community_posts, community_feed, community_post, community_report, admin_reports, admin_moderate, add_video, review_video, ai_take, ai_take_area, assistant_info, assistant_settings, assistant_area_roles, has_private_data');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0103_marketing_role.sql') and (exists (select 1 from pg_policies where policyname = 'mkt_templates_select')) then
    insert into public.app_migrations(version, how) values ('0103_marketing_role.sql', 'found: policy mkt_templates_select');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0104_cash_shifts.sql') and (to_regclass('public.shifts') is not null) then
    insert into public.app_migrations(version, how) values ('0104_cash_shifts.sql', 'found: table shifts');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0105_tracking_token_only.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'tracking_find' and position('if p_token is null or length(p_token) < 16 then return null; end if;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0105_tracking_token_only.sql', 'found: function tracking_find');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0106_proof_routes.sql') and (to_regclass('public.device_proof_names') is not null) then
    insert into public.app_migrations(version, how) values ('0106_proof_routes.sql', 'found: table device_proof_names');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0107_delivery_transaction.sql') and (to_regclass('public.signature_requests') is not null) then
    insert into public.app_migrations(version, how) values ('0107_delivery_transaction.sql', 'found: table signature_requests');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0108_close_video_upload.sql') and (not exists (select 1 from pg_policies where policyname = any(array['videos_upload']::text[])) and to_regclass('public.signature_requests') is not null) then
    insert into public.app_migrations(version, how) values ('0108_close_video_upload.sql', 'found: dropped policy videos_upload');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0109_cheque_unclear_overpay.sql') and (exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'customer_owed' and position('declare s uuid := public.current_shop_id(); v bigint;' in p.prosrc) > 0)) then
    insert into public.app_migrations(version, how) values ('0109_cheque_unclear_overpay.sql', 'found: function customer_owed');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0110_payment_collected_at.sql') and (to_regclass('public.shift_late') is not null) then
    insert into public.app_migrations(version, how) values ('0110_payment_collected_at.sql', 'found: table shift_late');
  end if;
  if not exists (select 1 from public.app_migrations where version = '0111_op_fingerprint.sql') and (to_regclass('public.op_prints') is not null) then
    insert into public.app_migrations(version, how) values ('0111_op_fingerprint.sql', 'found: table op_prints');
  end if;
  insert into public.app_migrations(version, how) select v, 'inferred' from unnest(array['0013_tracking_ambiguous.sql', '0022_security_review.sql', '0096_bank_overdraft.sql']::text[]) v
    where v < (select max(version) from public.app_migrations) on conflict (version) do nothing;
  select min(v) into first_missing from unnest(array['0001_phase1.sql', '0002_storage.sql', '0003_shop_profile_realtime.sql', '0004_error_codes.sql', '0005_device_passcode.sql', '0006_invite_name.sql', '0007_phase2_customer.sql', '0008_ledger.sql', '0009_tracking_guess_limit.sql', '0010_default_cashboxes.sql', '0011_finance_drilldown.sql', '0012_spec_completion.sql', '0013_tracking_ambiguous.sql', '0014_technicians.sql', '0015_offline_backup.sql', '0016_shop_identity.sql', '0017_growth.sql', '0018_account_state.sql', '0019_extras.sql', '0020_admin_paging.sql', '0021_spec_rules.sql', '0022_security_review.sql', '0023_restore.sql', '0024_signout.sql', '0025_integrity.sql', '0026_edit_delete.sql', '0027_inventory.sql', '0028_opening.sql', '0029_partners.sql', '0030_party_links.sql', '0031_partner_capital.sql', '0032_lists.sql', '0033_assistant.sql', '0034_branches.sql', '0035_lists_everywhere.sql', '0036_roles.sql', '0037_item_details.sql', '0038_roles_grant.sql', '0039_payment_plans.sql', '0040_branch_books.sql', '0041_analytics.sql', '0042_app_brand.sql', '0043_printing.sql', '0044_capture.sql', '0045_checklists.sql', '0046_master.sql', '0047_mfa.sql', '0048_used.sql', '0049_commissions.sql', '0050_insights.sql', '0051_demo.sql', '0052_catalog.sql', '0053_portal.sql', '0054_telegram.sql', '0055_eta_placeholder.sql', '0056_branch_features.sql', '0057_categories.sql', '0058_web_push.sql', '0059_counters_branch.sql', '0060_sale_lines.sql', '0061_attendance.sql', '0062_vat.sql', '0063_cheques.sql', '0064_day_report.sql', '0065_cheque_pending.sql', '0066_commission_net.sql', '0067_idem_lock.sql', '0068_stock_adjust.sql', '0069_sale_errors.sql', '0070_perm_matrix.sql', '0071_device_children.sql', '0072_sale_line_return.sql', '0073_shop_extras.sql', '0074_idem_cheque_plan.sql', '0075_delete_by_section.sql', '0076_debt_aging.sql', '0077_period_lock.sql', '0078_accountant_export.sql', '0079_purchase_orders.sql', '0080_stock_count.sql', '0081_repair_invoice.sql', '0082_order_prefix.sql', '0083_print_perm.sql', '0084_party_branch.sql', '0085_finance_branch.sql', '0086_finance_cards.sql', '0087_private_finance.sql', '0088_print_layout.sql', '0089_print_background.sql', '0090_print_versions.sql', '0091_print_sticker.sql', '0092_customer_debt.sql', '0093_customer_money.sql', '0094_pickup_date.sql', '0095_drawer_nonnegative.sql', '0096_bank_overdraft.sql', '0097_allow_negative.sql', '0098_print_full_design.sql', '0099_equity_scope.sql', '0100_tech_report_branch.sql', '0101_branch_net_worth.sql', '0102_drop_unused_modules.sql', '0103_marketing_role.sql', '0104_cash_shifts.sql', '0105_tracking_token_only.sql', '0106_proof_routes.sql', '0107_delivery_transaction.sql', '0108_close_video_upload.sql', '0109_cheque_unclear_overpay.sql', '0110_payment_collected_at.sql', '0111_op_fingerprint.sql']) v where v not in (select version from public.app_migrations);
  select max(version) into later_present from public.app_migrations where first_missing is not null and version > first_missing;
  if later_present is not null then raise exception 'E_UPGRADE_GAP: % موجود، بس % ناقص قبله. ابعت الرسالة دي للمطوّر.', later_present, first_missing; end if;
end $chk$;

-- 2) الأجزاء اللي قبل الجزء ده لازم تكون اتطبقت
do $ord$
declare
  files text[] := array['0001_phase1.sql', '0002_storage.sql', '0003_shop_profile_realtime.sql', '0004_error_codes.sql', '0005_device_passcode.sql', '0006_invite_name.sql', '0007_phase2_customer.sql', '0008_ledger.sql', '0009_tracking_guess_limit.sql', '0010_default_cashboxes.sql', '0011_finance_drilldown.sql', '0012_spec_completion.sql', '0013_tracking_ambiguous.sql', '0014_technicians.sql', '0015_offline_backup.sql', '0016_shop_identity.sql', '0017_growth.sql', '0018_account_state.sql', '0019_extras.sql', '0020_admin_paging.sql', '0021_spec_rules.sql', '0022_security_review.sql', '0023_restore.sql', '0024_signout.sql', '0025_integrity.sql', '0026_edit_delete.sql', '0027_inventory.sql', '0028_opening.sql', '0029_partners.sql', '0030_party_links.sql', '0031_partner_capital.sql', '0032_lists.sql', '0033_assistant.sql', '0034_branches.sql', '0035_lists_everywhere.sql', '0036_roles.sql', '0037_item_details.sql', '0038_roles_grant.sql', '0039_payment_plans.sql', '0040_branch_books.sql', '0041_analytics.sql', '0042_app_brand.sql', '0043_printing.sql', '0044_capture.sql', '0045_checklists.sql', '0046_master.sql', '0047_mfa.sql', '0048_used.sql', '0049_commissions.sql', '0050_insights.sql', '0051_demo.sql', '0052_catalog.sql', '0053_portal.sql', '0054_telegram.sql', '0055_eta_placeholder.sql', '0056_branch_features.sql', '0057_categories.sql', '0058_web_push.sql', '0059_counters_branch.sql', '0060_sale_lines.sql', '0061_attendance.sql', '0062_vat.sql', '0063_cheques.sql', '0064_day_report.sql', '0065_cheque_pending.sql', '0066_commission_net.sql', '0067_idem_lock.sql', '0068_stock_adjust.sql', '0069_sale_errors.sql', '0070_perm_matrix.sql', '0071_device_children.sql', '0072_sale_line_return.sql', '0073_shop_extras.sql', '0074_idem_cheque_plan.sql', '0075_delete_by_section.sql', '0076_debt_aging.sql', '0077_period_lock.sql', '0078_accountant_export.sql', '0079_purchase_orders.sql', '0080_stock_count.sql', '0081_repair_invoice.sql', '0082_order_prefix.sql', '0083_print_perm.sql', '0084_party_branch.sql', '0085_finance_branch.sql', '0086_finance_cards.sql', '0087_private_finance.sql', '0088_print_layout.sql', '0089_print_background.sql', '0090_print_versions.sql', '0091_print_sticker.sql', '0092_customer_debt.sql', '0093_customer_money.sql', '0094_pickup_date.sql', '0095_drawer_nonnegative.sql', '0096_bank_overdraft.sql', '0097_allow_negative.sql', '0098_print_full_design.sql', '0099_equity_scope.sql', '0100_tech_report_branch.sql', '0101_branch_net_worth.sql', '0102_drop_unused_modules.sql', '0103_marketing_role.sql', '0104_cash_shifts.sql', '0105_tracking_token_only.sql', '0106_proof_routes.sql', '0107_delivery_transaction.sql', '0108_close_video_upload.sql', '0109_cheque_unclear_overpay.sql', '0110_payment_collected_at.sql', '0111_op_fingerprint.sql'];
  parts int[] := array[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 8, 9, 10, 10, 11, 12, 13, 14, 15, 16, 17, 17];
  miss text;
begin
  select min(v) into miss from unnest(files) v where v < '0104_cash_shifts.sql' and v not in (select version from public.app_migrations);
  if miss is not null then raise exception 'E_UPGRADE_ORDER: الملف % لسه ما اتطبقش. شغّل upgrade_part_%.sql الأول، وبعدين الجزء ده (11).', miss, parts[array_position(files, miss)]; end if;
end $ord$;

-- 3) ملفات الجزء 11 بالترتيب، كل ملف في transaction لوحده
-- ============================== 0104_cash_shifts.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0104_cash_shifts.sql') then return; end if;
  execute $m0104$
-- 0104: وردية الخزنة (المرحلة 1): فتح بعدّ، وكل حركة كاش مربوطة بورديتها، وقفل بعدّ والفرق قيد، وحد لفلوس الخزنة.
-- * الربط والمنع والحد في triggers على سطور الدفتر نفسها، فأي دالة بتحرّك خزنة (حتى اللي هتتعمل بعدين) متغطية من غير ما تتعدل.
-- * shops.extras.shift.required (الافتراضي true): كاش من غير وردية مفتوحة على خزنته بيترفض (E_SHIFT_REQUIRED).
--   على خزن طريقة الدفع "كاش" بس. المحافظ والكارت والبنك: الوردية عليهم اختيارية. والرصيد الافتتاحي وبيانات التجربة برّه الإلزام.
-- * القفل بيعدي على close_drawer نفسها (برقم جديد من القاعدة، محفوظ في closing_id)، فالفرق وتقارير التقفيل زي ما هم.
-- * accounts.cash_limit: فاضي = من غير حد. shops.extras.shift.limit_block (الافتراضي false): تنبيه بس، ولو true الداخل اللي يعدّي الحد بيترفض.

create table if not exists public.shifts (
  id uuid primary key,
  shop_id uuid not null references public.shops(id),
  branch_id uuid not null references public.branches(id),
  cashbox_id uuid not null references public.accounts(id),
  opened_by uuid not null references public.profiles(id),
  opened_at timestamptz not null default now(),
  opening_count bigint not null check (opening_count >= 0),
  closed_by uuid references public.profiles(id),
  closed_at timestamptz,
  closing_count bigint check (closing_count >= 0),
  expected bigint,
  difference bigint,
  closing_id uuid,  -- سطر drawer_closings بتاع القفل (من غير FK: النسخة الاحتياطية بترجّع الورديات قبله)
  status text not null default 'open' check (status in ('open', 'closed')),
  notes text check (length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((status = 'closed') = (closed_at is not null and closed_by is not null and closing_count is not null and expected is not null and difference is not null))
);
create unique index if not exists shifts_one_open on public.shifts(cashbox_id) where status = 'open' and deleted_at is null;
create index if not exists shifts_shop on public.shifts(shop_id, opened_at desc);

alter table public.shifts enable row level security;
revoke all on public.shifts from public, anon, authenticated;
grant select on public.shifts to authenticated;
-- زي drawer_closings: صاحب المحل الكل، والموظف اللي فتحها أو قفلها. والكتابة من الدوال بس
drop policy if exists shifts_select on public.shifts;
create policy shifts_select on public.shifts for select to authenticated using (
  shop_id = (select public.current_shop_id())
  and ((select public.current_app_role()) = 'owner' or opened_by = (select auth.uid()) or closed_by = (select auth.uid())));

drop trigger if exists a_force_shop_id on public.shifts;
create trigger a_force_shop_id before insert or update on public.shifts for each row execute function public.tg_force_shop_id();
drop trigger if exists set_updated_at on public.shifts;
create trigger set_updated_at before update on public.shifts for each row execute function public.tg_set_updated_at();
drop trigger if exists block_delete on public.shifts;
create trigger block_delete before delete on public.shifts for each row execute function public.tg_block_delete();
drop trigger if exists zz_audit on public.shifts;
create trigger zz_audit after insert or update on public.shifts for each row execute function public.tg_audit();

alter table public.journal_entries add column if not exists shift_id uuid references public.shifts(id);
create index if not exists journal_entries_shift on public.journal_entries(shift_id) where shift_id is not null;
alter table public.accounts add column if not exists cash_limit bigint check (cash_limit > 0);

-- ---------- الدفتر لسه ما بيتعدلش ----------
-- البيع والشرا بيسجلوا القيد قبل ما سطر الخزنة يتعرف، فرقم الوردية بيتختم من trigger السطر.
-- الاستثناء الوحيد: من فاضي لقيمة، من trigger جوه نفس العملية اللي عملت القيد، ومن غير أي تغيير تاني
create or replace function public.tg_ledger_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and tg_table_name = 'journal_entries' then
    if pg_trigger_depth() > 1 and old.shift_id is null and new.shift_id is not null and old.created_at = now()
       and to_jsonb(new) - 'shift_id' = to_jsonb(old) - 'shift_id' then
      return new;
    end if;
  end if;
  raise exception 'E_LEDGER_IMMUTABLE';
end $$;
-- القيد ما بيتعدلش، فالتعديل الوحيد هو الختم اللي فوق: ما يتسجلش "تعديل قيد" في سجل النشاط
drop trigger if exists zz_audit on public.journal_entries;
create trigger zz_audit after insert on public.journal_entries for each row execute function public.tg_audit();

-- ---------- كل سطر خزنة: ورديته، أو الرفض ----------
create or replace function public.tg_line_shift() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; sh public.shifts; st text;
begin
  if public.restoring() then return new; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash';
  if not found then return new; end if;
  -- for share: القفل بيستنى الحركة اللي لسه بتتسجل، والحركة اللي وصلت بعد القفل ما تلاقيش وردية
  select * into sh from public.shifts where cashbox_id = a.id and status = 'open' and deleted_at is null for share;
  if not found then
    select e.source_type into st from public.journal_entries e where e.id = new.entry_id;
    if a.method = 'cash' and st not in ('opening', 'drawer_close')
       -- خزنة بالسالب من قيود قديمة ما ينفعش تتفتح عليها وردية قبل ما الناقص يتسجل: فالداخل ليها مسموح
       and not (new.debit > 0 and public.ledger_balance(a.id) < 0)
       and coalesce(current_setting('app.no_shift', true), '') <> 'on'  -- بيانات التجربة
       and (select s.extras -> 'shift' -> 'required' from public.shops s where s.id = new.shop_id) is distinct from 'false'::jsonb then
      raise exception 'E_SHIFT_REQUIRED:0:%:%:%', coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
    end if;
    -- حركة استنت قفل الوردية وعدّت من غيرها: وقتها بعد القفل، فما تتحسبش على اللي اتقفلت
    new.created_at := clock_timestamp();
    return new;
  end if;
  -- عملية بدأت قبل الفتح بلحظة وكملت بعده: تتحسب جوه الوردية
  new.created_at := greatest(new.created_at, sh.opened_at);
  -- تحويل بين خزنتين الاتنين ليهم وردية: القيد بياخد وردية أول سطر، والمجاميع بتتحسب من السطور فمظبوطة في الاتنين
  update public.journal_entries set shift_id = sh.id where id = new.entry_id and shift_id is null;
  return new;
end $$;
drop trigger if exists c_line_shift on public.journal_lines;
create trigger c_line_shift before insert on public.journal_lines for each row execute function public.tg_line_shift();

-- ---------- حد الخزنة (لو المحل اختار المنع): للداخل بس، والإلغاء وفرق العدّ ما بيتمنعوش ----------
create or replace function public.tg_cash_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if public.restoring() then return null; end if;
  if (select s.extras -> 'shift' -> 'limit_block' from public.shops s where s.id = new.shop_id) is distinct from 'true'::jsonb then return null; end if;
  if (select e.source_type from public.journal_entries e where e.id = new.entry_id) in ('opening', 'drawer_close', 'reversal') then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash' and cash_limit is not null for no key update;
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal > a.cash_limit then
    raise exception 'E_CASH_LIMIT:%:%:%:%', a.cash_limit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;
drop trigger if exists zz_cash_limit on public.journal_lines;
create trigger zz_cash_limit after insert on public.journal_lines for each row when (new.debit > 0) execute function public.tg_cash_limit();

-- ---------- وردية مفتوحة: التقفيل من غيرها وإيقاف خزنتها مرفوضين ----------
create or replace function public.tg_shift_open_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.restoring() then return new; end if;
  if tg_table_name = 'accounts' then
    if (new.active or not old.active) and (new.deleted_at is null or old.deleted_at is not null) then return new; end if;
    if exists (select 1 from public.shifts where cashbox_id = new.id and status = 'open' and deleted_at is null) then raise exception 'E_SHIFT_OPEN'; end if;
  elsif coalesce(current_setting('app.closing_shift', true), '') <> new.cashbox_id::text  -- close_shift بس
     and exists (select 1 from public.shifts where cashbox_id = new.cashbox_id and status = 'open' and deleted_at is null) then
    raise exception 'E_SHIFT_OPEN';
  end if;
  return new;
end $$;
drop trigger if exists c_shift_open on public.drawer_closings;
create trigger c_shift_open before insert on public.drawer_closings for each row execute function public.tg_shift_open_guard();
drop trigger if exists c_shift_open on public.accounts;
create trigger c_shift_open before update on public.accounts for each row execute function public.tg_shift_open_guard();

-- ---------- الفتح ----------
-- نفس صلاحية التقفيل: صاحب المحل أو مسؤول الدرج. p_id من التطبيق: نفس الطلب مرتين = وردية واحدة
create or replace function public.open_shift(p_id uuid, p_cashbox uuid, p_opening_count bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  if exists (select 1 from public.shifts where id = p_id and shop_id = public.current_shop_id()) then return p_id; end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_opening_count is null or p_opening_count < 0 or p_opening_count > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- فتحين في نفس اللحظة: التاني بيستنى ويترفض
  if exists (select 1 from public.shifts where id = p_id and shop_id = cb.shop_id) then return p_id; end if;
  if exists (select 1 from public.shifts where cashbox_id = cb.id and status = 'open' and deleted_at is null) then raise exception 'E_SHIFT_OPEN'; end if;
  -- المعدود غير الدفتر: الفرق حصل قبل الوردية، فبيتسجل قبلها (غير كده كان هيتحسب على اللي فتح)
  if p_opening_count <> public.ledger_balance(cb.id) then
    perform public.close_drawer(gen_random_uuid(), cb.id, p_opening_count, 'فرق بداية الوردية');
  end if;
  insert into public.shifts(id, shop_id, branch_id, cashbox_id, opened_by, opened_at, opening_count)
  values (p_id, cb.shop_id, cb.branch_id, cb.id, auth.uid(), clock_timestamp(), p_opening_count);
  return p_id;
end $$;

-- ---------- القفل ----------
create or replace function public.close_shift(p_shift uuid, p_closing_count bigint, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sh public.shifts; r jsonb; c uuid := gen_random_uuid();
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into sh from public.shifts where id = p_shift and shop_id = public.current_shop_id() and deleted_at is null for update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  if sh.status = 'closed' then raise exception 'E_SHIFT_CLOSED'; end if;
  -- المتوقع = رصيد الدفتر = البداية + الداخل - الخارج (فرق البداية اتسجل قبلها). والصلاحية والفرق وقيده من close_drawer
  -- برقم جديد مش من التطبيق: close_drawer بترجّع النتيجة القديمة لأي رقم اتسجل قبل كده، فرقم معروف كان ممكن يخبّي العجز
  perform set_config('app.closing_shift', sh.cashbox_id::text, true);
  r := public.close_drawer(c, sh.cashbox_id, p_closing_count, left(p_notes, 500));
  perform set_config('app.closing_shift', '', true);
  update public.shifts set status = 'closed', closed_by = auth.uid(), closed_at = clock_timestamp(), closing_count = p_closing_count, closing_id = c,
    expected = (r ->> 'expected')::bigint, difference = (r ->> 'diff')::bigint, notes = left(nullif(trim(p_notes), ''), 500)
  where id = sh.id;
  return r;
end $$;

-- ---------- العرض ----------
-- الوردية ومجاميعها من سطور الدفتر في وقتها (من غير قيد فرق العدّ نفسه)
create or replace function public.shift_info(p_shift uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'shop_id' - 'created_at' - 'updated_at' - 'deleted_at'
    || jsonb_build_object('opened_by', o.full_name, 'closed_by', c.full_name, 'cash_in', m.i, 'cash_out', m.o, 'moves', m.n)
  from public.shifts s
  left join public.profiles o on o.id = s.opened_by
  left join public.profiles c on c.id = s.closed_by
  cross join lateral (
    select coalesce(sum(l.debit), 0) i, coalesce(sum(l.credit), 0) o, count(*) n
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.account_id = s.cashbox_id and l.created_at >= s.opened_at and (s.closed_at is null or l.created_at <= s.closed_at) and e.source_type <> 'drawer_close') m
  where s.id = p_shift
$$;

-- الخزن اللي المستخدم يقفلها (زي my_drawers)، ومعاها الوردية المفتوحة والحد
create or replace function public.drawer_shifts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'branch_id', a.branch_id, 'expected', b.bal, 'allow_negative', a.allow_negative,
      'cash_limit', a.cash_limit, 'over_limit', coalesce(b.bal > a.cash_limit, false),
      'shift', (select public.shift_info(s.id) from public.shifts s where s.cashbox_id = a.id and s.status = 'open' and s.deleted_at is null)) order by a.created_at)
    from public.accounts a cross join lateral (select public.ledger_balance(a.id) bal) b
    where a.shop_id = public.current_shop_id() and a.kind = 'cash' and a.active and a.deleted_at is null
      and (public.current_app_role() = 'owner' or a.holder_id = auth.uid())), '[]'::jsonb);
end $$;

-- ملخص وردية للطباعة: لصاحب المحل، أو اللي فتحها أو قفلها
create or replace function public.shift_report(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select public.shift_info(s.id) || jsonb_build_object('cashbox', jsonb_build_object('code', a.code, 'name', a.name, 'method', a.method, 'branch_id', a.branch_id)) into r
  from public.shifts s join public.accounts a on a.id = s.cashbox_id
  where s.id = p_shift and s.shop_id = public.current_shop_id() and s.deleted_at is null
    and (public.current_app_role() = 'owner' or auth.uid() in (s.opened_by, s.closed_by));
  if r is null then raise exception 'E_NOT_FOUND'; end if;
  return r;
end $$;

create or replace function public.set_cash_limit(p_cashbox uuid, p_limit bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if p_limit <= 0 or p_limit > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  update public.accounts set cash_limit = p_limit where id = p_cashbox and shop_id = public.current_shop_id() and kind = 'cash' and deleted_at is null;
  if not found then raise exception 'E_BAD_ACCOUNT'; end if;
end $$;

revoke execute on function public.tg_line_shift(), public.tg_cash_limit(), public.tg_shift_open_guard(), public.shift_info(uuid) from public, anon, authenticated;
revoke execute on function public.open_shift(uuid, uuid, bigint), public.close_shift(uuid, bigint, text), public.drawer_shifts(), public.shift_report(uuid), public.set_cash_limit(uuid, bigint) from public, anon;
grant execute on function public.open_shift(uuid, uuid, bigint), public.close_shift(uuid, bigint, text), public.drawer_shifts(), public.shift_report(uuid), public.set_cash_limit(uuid, bigint) to authenticated;

-- load_demo: (src: 0051_demo.sql) + من غير إلزام الوردية
create or replace function public.load_demo() returns void
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  cash uuid; sup uuid := gen_random_uuid();
  screen uuid := gen_random_uuid(); battery uuid := gen_random_uuid(); port uuid := gen_random_uuid();
  cover uuid := gen_random_uuid(); glass uuid := gen_random_uuid();
  c uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  d uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  st text;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if public.demo_state() <> 'none' then raise exception 'E_DEMO_USED'; end if;
  -- محل جديد فاضي بس (عشان التجربة ما تتلخبطش مع شغل حقيقي)
  if exists (select 1 from public.devices where shop_id = s) or exists (select 1 from public.customers where shop_id = s)
     or exists (select 1 from public.items where shop_id = s) or exists (select 1 from public.journal_entries where shop_id = s) then
    raise exception 'E_DEMO_NOT_EMPTY';
  end if;
  perform set_config('app.no_shift', 'on', true);  -- 0104: محل جديد لسه من غير ورديات
  select id into cash from public.accounts where shop_id = s and code = 'cash_cash' and deleted_at is null;
  perform public.owner_capital(gen_random_uuid(), cash, 2000000, 'رأس مال تجريبي');

  insert into public.suppliers(id, shop_id, name, phone) values (sup, s, 'مورد قطع الغيار (تجربة)', '01000000901');
  insert into public.items(id, shop_id, kind, name, sale_price) values
    (screen, s, 'part', 'شاشة Samsung A52 (تجربة)', 150000), (battery, s, 'part', 'بطارية iPhone 11 (تجربة)', 90000),
    (port, s, 'part', 'سوكت شحن Type-C (تجربة)', 25000), (cover, s, 'accessory', 'جراب سيليكون (تجربة)', 15000),
    (glass, s, 'accessory', 'سكرينة زجاج (تجربة)', 10000);
  perform public.record_purchase(gen_random_uuid(), sup, jsonb_build_array(
    jsonb_build_object('item', screen, 'qty', 4, 'unit_cost', 90000), jsonb_build_object('item', battery, 'qty', 5, 'unit_cost', 45000),
    jsonb_build_object('item', port, 'qty', 10, 'unit_cost', 8000), jsonb_build_object('item', cover, 'qty', 20, 'unit_cost', 5000),
    jsonb_build_object('item', glass, 'qty', 30, 'unit_cost', 2500)), cash, 'شرا تجريبي');

  insert into public.customers(id, shop_id, name, phone, area) values
    (c[1], s, 'أحمد التجربة', '01000000001', 'المعادي'), (c[2], s, 'منى التجربة', '01000000002', 'مدينة نصر'),
    (c[3], s, 'كريم التجربة', '01000000003', 'الدقي'), (c[4], s, 'سارة التجربة', '01000000004', 'شبرا');
  insert into public.devices(id, shop_id, customer_id, brand, model, issue, accessories) values
    (d[1], s, c[1], 'Samsung', 'Galaxy A52', 'الشاشة مكسورة واللمس مش شغال', array['charger']),
    (d[2], s, c[2], 'Apple', 'iPhone 11', 'البطارية بتفصل بسرعة', array[]::text[]),
    (d[3], s, c[3], 'Xiaomi', 'Redmi Note 12', 'مش بيشحن', array['case']),
    (d[4], s, c[4], 'Oppo', 'A57', 'الكاميرا الخلفية مش بتفتح', array[]::text[]),
    (d[5], s, c[1], 'Realme', 'C55', 'الصوت واطي في المكالمات', array[]::text[]);
  insert into public.device_costs(shop_id, device_id, estimated_cost) values
    (s, d[1], 250000), (s, d[2], 150000), (s, d[3], 60000), (s, d[4], 120000), (s, d[5], 40000);

  -- جهاز 1: اتصلح بشاشة واتسلّم واتدفع
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[1]; end loop;
  perform public.use_part(gen_random_uuid(), d[1], screen, 1);
  foreach st in array array['repaired', 'ready'] loop update public.devices set status = st::public.device_status where id = d[1]; end loop;
  update public.device_costs set final_cost = 250000 where device_id = d[1];
  perform public.record_payment(gen_random_uuid(), c[1], cash, 250000, d[1]);
  update public.devices set status = 'delivered' where id = d[1];
  -- جهاز 2: بطارية واتصلح وجاهز، ودفع عربون
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[2]; end loop;
  perform public.use_part(gen_random_uuid(), d[2], battery, 1);
  foreach st in array array['repaired', 'ready'] loop update public.devices set status = st::public.device_status where id = d[2]; end loop;
  update public.device_costs set final_cost = 150000 where device_id = d[2];
  perform public.record_payment(gen_random_uuid(), c[2], cash, 50000, d[2]);
  -- جهاز 3: جاري الصيانة، وجهاز 4: مستني موافقة العميل، وجهاز 5: لسه مستلم
  foreach st in array array['inspecting', 'in_repair'] loop update public.devices set status = st::public.device_status where id = d[3]; end loop;
  foreach st in array array['inspecting', 'awaiting_approval'] loop update public.devices set status = st::public.device_status where id = d[4]; end loop;
  -- بيع إكسسوارات
  perform public.record_sale(gen_random_uuid(), jsonb_build_array(jsonb_build_object('item', cover, 'qty', 2, 'price', 15000), jsonb_build_object('item', glass, 'qty', 3, 'price', 10000)), cash);

  -- كل اللي اتعمل في العملية دي (نفس الوقت بالظبط) = بيانات تجربة
  insert into public.demo_rows(shop_id, entity, row_id)
  select s, 'journal_entries', id from public.journal_entries where shop_id = s and created_at = now()
  union all select s, 'customers', unnest(c)
  union all select s, 'devices', unnest(d)
  union all select s, 'items', unnest(array[screen, battery, port, cover, glass])
  union all select s, 'suppliers', sup;
  perform set_config('app.no_shift', '', true);
end $$;

-- clear_demo: (src: 0051_demo.sql) + من غير إلزام الوردية
create or replace function public.clear_demo() returns integer
language plpgsql security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); e record; n int := 0;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if public.demo_state() <> 'loaded' then raise exception 'E_NOT_FOUND'; end if;
  perform set_config('app.no_shift', 'on', true);  -- 0104
  -- كل قيد تجريبي بيتعكس، من الأحدث للأقدم (البيع قبل الشرا)
  for e in select j.id from public.journal_entries j join public.demo_rows r on r.row_id = j.id and r.entity = 'journal_entries' and r.shop_id = s
           where not exists (select 1 from public.journal_entries x where x.reverses_id = j.id) and j.source_type <> 'reversal'
           order by j.entry_no desc loop
    perform public.reverse_entry(e.id, 'مسح بيانات التجربة');
    n := n + 1;
  end loop;
  perform set_config('app.no_shift', '', true);
  perform set_config('warsha.system', 'on', true);
  update public.devices set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'devices');
  update public.customers set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'customers');
  update public.items set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'items');
  update public.suppliers set deleted_at = now() where shop_id = s and deleted_at is null and id in (select row_id from public.demo_rows where shop_id = s and entity = 'suppliers');
  perform set_config('warsha.system', 'off', true);
  update public.demo_rows set deleted_at = now() where shop_id = s and deleted_at is null;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, auth.uid(), 'demo_cleared', 'demo_rows', s, jsonb_build_object('reversed', n));
  return n;
end $$;

-- backup_snapshot: (src: 0090_print_versions.sql) + الورديات
create or replace function public.backup_snapshot(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb := jsonb_build_object('format', 'warsha-backup', 'version', 1, 'generated_at', now(), 'shop_id', p_shop);
  t text;
  rows jsonb;
begin
  foreach t in array array['shops', 'branches', 'staff_branches', 'attendance', 'shop_branding', 'profiles', 'customers', 'devices', 'device_costs', 'status_log', 'device_notes', 'device_photos', 'device_checks',
                           'quote_decisions', 'message_templates', 'message_log', 'accounts', 'shifts', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'payments', 'drawer_closings',
                           'suppliers', 'categories', 'items', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'used_devices', 'commission_rules', 'purchases', 'labor_rates', 'specialties', 'staff_specialties', 'routes', 'repair_steps',
                           'repair_videos', 'device_ratings', 'issue_presets', 'partners', 'profit_distributions', 'party_links', 'shop_lists', 'audit_log'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.shop_id = $1', t) into rows using p_shop;
    res := res || jsonb_build_object(t, rows);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('device_id', device_id, 'kind', kind, 'erased_at', erased_at)), '[]'::jsonb)
    into rows from public.device_passcodes where shop_id = p_shop;
  return res || jsonb_build_object('device_passcodes', rows);
end $$;

-- restore_backup: (src: 0090_print_versions.sql) + الورديات (قبل القيود اللي بتشاور عليها)
create or replace function public.restore_backup(p_data jsonb) returns jsonb
-- extensions: فيها gen_random_bytes على Supabase
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  s uuid := public.current_shop_id();
  me uuid := auth.uid();
  old_shop uuid;
  old_owner uuid;
  sh jsonb;
  t text;
  r jsonb;
  rows jsonb;
  n int;
  bad int;
  counts jsonb := '{}'::jsonb;
  -- بالترتيب ده عشان كل صف يلاقي اللي بيشاور عليه
  tabs text[] := array['branches', 'profiles', 'staff_branches', 'attendance', 'shop_branding', 'accounts', 'customers', 'suppliers', 'party_links', 'partners', 'specialties', 'staff_specialties', 'routes', 'labor_rates',
                       'issue_presets', 'commission_rules', 'shop_lists', 'message_templates', 'categories', 'items', 'devices', 'device_costs', 'status_log', 'device_notes', 'device_checks',
                       'quote_decisions', 'repair_steps', 'repair_videos', 'device_ratings', 'shifts', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'profit_distributions', 'payments',
                       'purchases', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'used_devices', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'drawer_closings', 'message_log', 'audit_log'];
  -- الجداول دي ليها نسخة اتعملت مع التسجيل: بتتطابق بالكود (أو المفتاح) وبتاخد قيم النسخة
  keyed text[] := array['branches', 'accounts', 'routes', 'specialties', 'message_templates', 'labor_rates', 'shop_branding'];
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  if s is null or me is null then raise exception 'E_FORBIDDEN'; end if;
  if p_data is null or p_data->>'format' is distinct from 'warsha-backup' or coalesce((p_data->>'version')::int, 0) <> 1 then
    raise exception 'E_BACKUP_FORMAT';
  end if;
  old_shop := (p_data->>'shop_id')::uuid;
  if old_shop is null or old_shop = s then raise exception 'E_BACKUP_FORMAT'; end if;

  -- محل جديد فاضي بس
  if exists (select 1 from public.devices where shop_id = s) or exists (select 1 from public.customers where shop_id = s)
     or exists (select 1 from public.journal_entries where shop_id = s) or exists (select 1 from public.items where shop_id = s)
     or exists (select 1 from public.suppliers where shop_id = s) or exists (select 1 from public.payments where shop_id = s)
     or exists (select 1 from public.purchases where shop_id = s) or exists (select 1 from public.drawer_closings where shop_id = s)
     or exists (select 1 from public.stock_moves where shop_id = s) or exists (select 1 from public.shifts where shop_id = s)
     or exists (select 1 from public.attendance where shop_id = s and deleted_at is null)
     or exists (select 1 from public.stock_counts where shop_id = s and status = 'open')
     or exists (select 1 from public.profiles where shop_id = s and id <> me) then
    raise exception 'E_RESTORE_NOT_EMPTY';
  end if;

  perform set_config('warsha.restore', 'on', true);
  drop table if exists pg_temp._rmap;
  create temp table _rmap(old uuid primary key, new uuid not null) on commit drop;
  insert into _rmap values (old_shop, s);

  -- 1) بيانات المحل نفسه (من غير الخطة والإيقاف واللوجو اللي في Storage)
  sh := p_data->'shops'->0;
  if sh is not null then
    update public.shops set
      name = coalesce(sh->>'name', name), phone = sh->>'phone', address = sh->>'address',
      receipt_terms = coalesce(sh->>'receipt_terms', receipt_terms), warranty_days = coalesce((sh->>'warranty_days')::int, warranty_days),
      country = coalesce(sh->>'country', country), currency = coalesce(sh->>'currency', currency),
      payment_methods = coalesce(array(select jsonb_array_elements_text(sh->'payment_methods')), payment_methods),
      theme = coalesce(sh->>'theme', theme), locale = coalesce(sh->>'locale', locale),
      default_margin_pct = coalesce((sh->>'default_margin_pct')::int, default_margin_pct),
      extras = coalesce(sh->'extras', extras), max_discount_pct = coalesce((sh->>'max_discount_pct')::int, max_discount_pct)
    where id = s;
  end if;

  -- 2) الـ ids الجديدة
  -- صاحب المحل في النسخة = اللي بيسترجع دلوقتي
  select (x->>'id')::uuid into old_owner from jsonb_array_elements(coalesce(p_data->'profiles', '[]')) x
   where x->>'role' = 'owner' order by x->>'created_at' limit 1;
  if old_owner is not null then insert into _rmap values (old_owner, me) on conflict do nothing; end if;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.accounts a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'accounts', '[]')) x on conflict do nothing;
  -- الفرع الرئيسي في النسخة = الفرع الرئيسي للمحل الجديد
  insert into _rmap select (x->>'id')::uuid, public.main_branch(s)
    from jsonb_array_elements(coalesce(p_data->'branches', '[]')) x where (x->>'is_main')::boolean and x->>'deleted_at' is null on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.routes a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'routes', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.specialties a where a.shop_id = s and a.code = x->>'code' and x->>'code' is not null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'specialties', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.message_templates a where a.shop_id = s and a.key = x->>'key'), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'message_templates', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.labor_rates a where a.shop_id = s and a.deleted_at is null and lower(trim(a.issue)) = lower(trim(x->>'issue')) and x->>'deleted_at' is null), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'labor_rates', '[]')) x on conflict do nothing;
  insert into _rmap select (x->>'id')::uuid, coalesce((select a.id from public.shop_branding a where a.shop_id = s), gen_random_uuid())
    from jsonb_array_elements(coalesce(p_data->'shop_branding', '[]')) x on conflict do nothing;
  foreach t in array tabs loop
    insert into _rmap select (x->>'id')::uuid, gen_random_uuid() from jsonb_array_elements(coalesce(p_data->t, '[]')) x where x ? 'id' on conflict do nothing;
  end loop;

  -- 3) الصفوف نفسها بالترتيب
  foreach t in array tabs loop
    rows := '[]'::jsonb;
    for r in select public.restore_remap(x) from jsonb_array_elements(coalesce(p_data->t, '[]')) x loop
      if t = 'profiles' then
        -- صاحب المحل موجود أصلًا. الباقيين موظفين سابقين (من غير حساب دخول)
        continue when (r->>'id')::uuid = me;
        r := r || jsonb_build_object('deleted_at', coalesce(r->>'deleted_at', now()::text));
      elsif t = 'devices' then
        -- كود التتبع (الـ QR) بيفضل زي ما هو، إلا لو مستخدم في المشروع ده (المحل الأصلي لسه هنا)
        if exists (select 1 from public.devices d where d.tracking_token = r->>'tracking_token') then
          r := r || jsonb_build_object('tracking_token', encode(gen_random_bytes(12), 'hex'));
        end if;
      elsif t = 'journal_entries' then
        if r->>'idem_key' is not null and exists (select 1 from public.journal_entries j where j.idem_key = (r->>'idem_key')::uuid) then
          r := r || jsonb_build_object('idem_key', gen_random_uuid());
        end if;
      elsif t = 'accounts' and r->>'kind' = 'cash' and r->>'branch_id' is null then
        -- نسخة من قبل الفروع: الخزن كلها في الفرع الرئيسي
        r := r || jsonb_build_object('branch_id', public.main_branch(s));
      elsif t = 'used_devices' then
        -- رقم بطاقة البائع (في Vault) وصورتها (في Storage) مش جوه النسخة
        r := r || jsonb_build_object('seller_nid_secret', null, 'seller_photo', null);
      elsif t = 'shop_branding' then
        -- اللوجو الملون والحراري جوه الصف نفسه. الملف الأصلي في Storage مش جوه النسخة
        r := r || jsonb_build_object('logo_path', null);
      end if;
      if t = any (keyed) and exists (select 1 from _rmap m where m.new = (r->>'id')::uuid and m.old <> m.new)
         and (t <> 'shop_branding' or exists (select 1 from public.shop_branding b where b.id = (r->>'id')::uuid)) then
        -- موجود من التسجيل: بياخد قيم النسخة
        execute format('select count(*) from public.%I where id = $1', t) into n using (r->>'id')::uuid;
        if n > 0 then
          execute format('update public.%1$I x set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where x.id = $2', t,
            (select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = t and c.column_name not in ('id', 'shop_id')))
            using r, (r->>'id')::uuid;
          continue;
        end if;
      end if;
      rows := rows || jsonb_build_array(r);
    end loop;
    if jsonb_array_length(rows) > 0 then
      -- overriding system value: أرقام القيود (entry_no) بترجع زي ما هي
      execute format('insert into public.%1$I overriding system value select * from jsonb_populate_recordset(null::public.%1$I, $1)', t) using rows;
    end if;
    counts := counts || jsonb_build_object(t, jsonb_array_length(coalesce(p_data->t, '[]')));
  end loop;

  -- 4) عدّاد أرقام الطلبات: من آخر رقم راجع في كل سنة
  -- (لكل فرع: الرقم ممكن يبقى قبله بادئة الفرع B2-2026-0001)
  insert into public.order_counters(shop_id, branch_id, year, last_value)
  select s, branch_id, (regexp_match(order_no, '(\d{4})-(\d+)$'))[1]::int, max((regexp_match(order_no, '(\d{4})-(\d+)$'))[2]::int)
    from public.devices where shop_id = s and order_no ~ '\d{4}-\d+$' group by 2, 3
  on conflict (shop_id, branch_id, year) do update set last_value = greatest(public.order_counters.last_value, excluded.last_value);

  -- 5) التأكد: كل قيد متوازن، ورصيد كل حساب = رصيده في النسخة بالظبط
  select count(*) into bad from (
    select entry_id from public.journal_lines where shop_id = s group by entry_id having sum(debit) <> sum(credit)) x;
  if bad > 0 then raise exception 'E_RESTORE_UNBALANCED'; end if;
  select count(*) into bad from (
    select m.new acc, sum((l->>'debit')::bigint - (l->>'credit')::bigint) b
      from jsonb_array_elements(coalesce(p_data->'journal_lines', '[]')) l join _rmap m on m.old = (l->>'account_id')::uuid group by m.new
  ) x full join (select account_id, sum(debit - credit) b from public.journal_lines where shop_id = s group by account_id) y on y.account_id = x.acc
  where coalesce(x.b, 0) <> coalesce(y.b, 0);
  if bad > 0 then raise exception 'E_RESTORE_MISMATCH'; end if;
  -- وعدد الصفوف في كل جدول (الحسابات والقوالب اللي اتعملت مع التسجيل ممكن تزيد عن النسخة، مش تقل)
  foreach t in array tabs loop
    execute format('select count(*) from public.%I where shop_id = $1', t) into n using s;
    if n < jsonb_array_length(coalesce(p_data->t, '[]')) - (case when t = 'profiles' and old_owner is not null then 1 else 0 end) then
      raise exception 'E_RESTORE_MISMATCH';
    end if;
  end loop;

  perform set_config('warsha.restore', 'off', true);
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, me, 'backup_restore', 'shops', s, jsonb_build_object('from_shop', old_shop, 'generated_at', p_data->>'generated_at', 'counts', counts));
  return jsonb_build_object('restored', true, 'counts', counts);
end $$;
$m0104$;
  insert into public.app_migrations(version, how) values ('0104_cash_shifts.sql', 'applied');
  raise notice 'applied %', '0104_cash_shifts.sql';
end $run$;
commit;

select 11 as part, 17 as parts, count(*) as applied_files, max(version) as latest,
  case when '0104_cash_shifts.sql' in (select version from public.app_migrations) then
    'الجزء 11 خلص. اللي بعده: upgrade_part_12.sql'
  else 'فيه ملف ما اتطبقش' end as status
from public.app_migrations;
