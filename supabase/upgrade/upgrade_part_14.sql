-- جوالك / Gawalak: ترقية مشروع Supabase لآخر نسخة، الجزء 14 من 17 (الملفات 0107_delivery_transaction.sql لـ 0107_delivery_transaction.sql).
-- بيتولد تلقائيًا: npm run db:setup-file. ما تعدّلوش بإيدك.
-- شغّل الأجزاء بالترتيب في SQL Editor (كل جزء لوحده: New query ← الصق ← Run): upgrade_part_1.sql ثم upgrade_part_2.sql ثم upgrade_part_3.sql ثم upgrade_part_4.sql ثم upgrade_part_5.sql ثم upgrade_part_6.sql ثم upgrade_part_7.sql ثم upgrade_part_8.sql ثم upgrade_part_9.sql ثم upgrade_part_10.sql ثم upgrade_part_11.sql ثم upgrade_part_12.sql ثم upgrade_part_13.sql ثم upgrade_part_14.sql ثم upgrade_part_15.sql ثم upgrade_part_16.sql ثم upgrade_part_17.sql.
-- آمن تشغّل أي جزء أكتر من مرة: اللي اتطبق قبل كده بيتخطى. ولو ملف فشل، اللي قبله بيفضل، وصلّح السبب وشغّل نفس الجزء تاني.
-- لو لقى ملف أحدث موجود وأقدم منه ناقص بيقف (E_UPGRADE_GAP). ولو جزء قبله لسه ما اتطبقش بيقف (E_UPGRADE_ORDER). الاتنين من غير تغيير.
-- ملفات الجزء ده: 0107_delivery_transaction.sql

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
  select min(v) into miss from unnest(files) v where v < '0107_delivery_transaction.sql' and v not in (select version from public.app_migrations);
  if miss is not null then raise exception 'E_UPGRADE_ORDER: الملف % لسه ما اتطبقش. شغّل upgrade_part_%.sql الأول، وبعدين الجزء ده (14).', miss, parts[array_position(files, miss)]; end if;
end $ord$;

-- 3) ملفات الجزء 14 بالترتيب، كل ملف في transaction لوحده
-- ============================== 0107_delivery_transaction.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0107_delivery_transaction.sql') then return; end if;
  execute $m0107$
-- 0107: التسليم وإثباته عملية واحدة، والقاعدة بترفض استلام أو تسليم من غير إثبات، والتوقيع من موبايل العميل برابط 5 دقايق.
-- محتاج 0106 قبله.

-- ---------- طلبات التوقيع من موبايل العميل ----------
create table if not exists public.signature_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  device_id uuid not null,  -- من غير FK عن قصد: في الاستلام الطلب بيتعمل قبل الجهاز نفسه
  kind text not null check (kind in ('intake', 'delivery')),
  token text not null unique check (length(token) = 32),
  expires_at timestamptz not null,
  signed_at timestamptz,
  signature text check (signature is null or (signature like 'data:image/png;base64,%' and length(signature) < 300000)),
  used_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists signature_requests_live on public.signature_requests(device_id, kind) where used_at is null and deleted_at is null;
-- من غير أي policy: الدوال اللي تحت بس هي اللي بتوصل للجدول
alter table public.signature_requests enable row level security;
revoke all on public.signature_requests from public, anon, authenticated;
drop trigger if exists set_updated_at on public.signature_requests;
create trigger set_updated_at before update on public.signature_requests for each row execute function public.tg_set_updated_at();
drop trigger if exists block_delete on public.signature_requests;
create trigger block_delete before delete on public.signature_requests for each row execute function public.tg_block_delete();

create or replace function public.signature_request_start(p_device uuid, p_kind text)
returns table(id uuid, token text, expires_at timestamptz)
-- extensions: فيها gen_random_bytes على Supabase
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare s uuid := public.current_shop_id(); st public.device_status; r public.signature_requests;
begin
  if s is null or coalesce(public.current_app_role()::text, '') not in ('owner', 'reception') then raise exception 'E_FORBIDDEN'; end if;
  if p_device is null or p_kind is null or p_kind not in ('intake', 'delivery') then raise exception 'E_BAD_INPUT'; end if;
  if p_kind = 'delivery' then
    select d.status into st from public.devices d where d.id = p_device and d.shop_id = s and d.deleted_at is null;
    if not found then raise exception 'E_NOT_FOUND'; end if;
    perform public.device_require(p_device, 'edit');
    if st = 'delivered' then raise exception 'E_DELIVERED'; end if;
  else
    if public.has_perm('intake', 'add') is not true then raise exception 'E_FORBIDDEN'; end if;
    if exists (select 1 from public.devices d where d.id = p_device) then raise exception 'E_DEVICE_EXISTS'; end if;
  end if;
  -- رابط واحد شغال في نفس الوقت
  update public.signature_requests q set deleted_at = now(), signature = null
    where q.shop_id = s and q.device_id = p_device and q.kind = p_kind and q.used_at is null and q.deleted_at is null;
  insert into public.signature_requests(shop_id, device_id, kind, token, expires_at, created_by)
  values (s, p_device, p_kind, encode(gen_random_bytes(16), 'hex'), now() + interval '5 minutes', auth.uid()) returning * into r;
  return query select r.id, r.token, r.expires_at;
end $$;

-- الطلب بتاع محلي (داخلي)
create or replace function public.signature_request_mine(p_id uuid) returns public.signature_requests
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests;
begin
  if coalesce(public.current_app_role()::text, '') not in ('owner', 'reception') then raise exception 'E_FORBIDDEN'; end if;
  select * into r from public.signature_requests q where q.id = p_id and q.shop_id = public.current_shop_id() for update;
  if not found then raise exception 'E_NOT_FOUND'; end if;
  return r;
end $$;

-- الخمس دقايق لتوقيع العميل. اللي وقّع في آخر ثانية: المحل معاه دقيقة كمان ياخد التوقيع
create or replace function public.signature_request_dead(r public.signature_requests) returns boolean
language sql stable set search_path = public as $$
  select r.deleted_at is not null or r.expires_at + case when r.signed_at is null then interval '0' else interval '1 minute' end <= now()
$$;

-- الحالة بس، من غير الصورة
create or replace function public.signature_request_state(p_id uuid) returns table(state text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests := public.signature_request_mine(p_id);
begin
  return query select case when r.used_at is not null then 'used' when public.signature_request_dead(r) then 'expired'
    when r.signed_at is not null then 'signed' else 'pending' end, r.expires_at;
end $$;

-- الصورة بترجع مرة واحدة، وبعدها ما بتفضلش هنا (مكانها صف الجهاز)
create or replace function public.signature_request_take(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r public.signature_requests := public.signature_request_mine(p_id);
begin
  if r.used_at is not null then raise exception 'E_SIGN_USED'; end if;
  if public.signature_request_dead(r) then raise exception 'E_SIGN_EXPIRED'; end if;
  if r.signed_at is null then raise exception 'E_SIGN_PENDING'; end if;
  update public.signature_requests q set used_at = now(), signature = null where q.id = r.id;
  return r.signature;
end $$;

-- صفحة العميل العامة: اسم المحل ونوع التوقيع والوقت بس. رابط غلط أو منتهي = نتيجة فاضية، والمحاولة بتتحسب في حد المحاولات
create or replace function public.sign_page(p_token text) returns table(shop_name text, kind text, expires_at timestamptz, signed boolean)
language plpgsql security definer set search_path = public as $$
declare k text := public.tracking_guard(null);
begin
  return query select sh.name, q.kind, q.expires_at, q.signed_at is not null
    from public.signature_requests q join public.shops sh on sh.id = q.shop_id and sh.deleted_at is null and sh.suspended_at is null
    where length(p_token) = 32 and q.token = p_token and q.deleted_at is null and q.expires_at > now();
  if not found then insert into public.tracking_attempts(client_key, order_no, success) values (k, null, false); end if;
end $$;

-- رمز مش معروف: false من غير خطأ (الخطأ كان هيلغي تسجيل المحاولة)
create or replace function public.sign_submit(p_token text, p_image text) returns boolean
language plpgsql security definer set search_path = public as $$
declare k text := public.tracking_guard(null); r public.signature_requests;
begin
  select q.* into r from public.signature_requests q join public.shops sh on sh.id = q.shop_id and sh.deleted_at is null and sh.suspended_at is null
    where length(p_token) = 32 and q.token = p_token and q.deleted_at is null;
  if not found then
    insert into public.tracking_attempts(client_key, order_no, success) values (k, null, false);
    return false;
  end if;
  if p_image is null or length(p_image) >= 300000 or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' then raise exception 'E_BAD_INPUT'; end if;
  update public.signature_requests q set signature = p_image, signed_at = now()
    where q.id = r.id and q.signed_at is null and q.used_at is null and q.deleted_at is null and q.expires_at > now();
  if found then return true; end if;
  if r.signed_at is null and r.expires_at <= now() then raise exception 'E_SIGN_EXPIRED'; end if;
  raise exception 'E_SIGN_USED';
end $$;

revoke execute on function public.signature_request_mine(uuid), public.signature_request_dead(public.signature_requests) from public, anon, authenticated;
revoke execute on function public.signature_request_start(uuid, text), public.signature_request_state(uuid), public.signature_request_take(uuid) from public, anon;
grant execute on function public.signature_request_start(uuid, text), public.signature_request_state(uuid), public.signature_request_take(uuid) to authenticated;
revoke execute on function public.sign_page(text), public.sign_submit(text, text) from public;
grant execute on function public.sign_page(text), public.sign_submit(text, text) to anon, authenticated;

-- ---------- إثبات واحد بالظبط: مش صفر ومش اتنين ----------
create or replace function public.proof_check(p_sig text, p_route text, p_name text) returns text
language plpgsql immutable set search_path = public as $$
begin
  if p_sig is not null and (p_route = 'typed' or p_name is not null) then raise exception 'E_PROOF_CONFLICT'; end if;
  -- صورة من غير طريقة (نسخة أقدم من البرنامج): الطريقة بتتسجل لوحدها
  if p_sig is not null then return coalesce(p_route, 'drawn'); end if;
  if p_route is distinct from 'typed' or coalesce(length(trim(p_name)), 0) not between 2 and 120 then raise exception 'E_SIGNATURE_REQUIRED'; end if;
  return p_route;
end $$;
revoke execute on function public.proof_check(text, text, text) from public, anon, authenticated;

create or replace function public.tg_proof_required() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.restoring() or coalesce(current_setting('app.no_proof', true), '') = 'on' then return new; end if;  -- الاسترجاع، وبيانات التجربة
  if tg_op = 'INSERT' then
    new.intake_attestation := public.proof_check(new.intake_signature, new.intake_attestation, new.intake_attestation_name);
    -- إثبات التسليم ما ينفعش يتزرع مع الاستلام
    if new.delivery_signature is not null or new.delivery_attestation is not null or new.delivery_attestation_name is not null then raise exception 'E_NOT_DELIVERED'; end if;
    return new;
  end if;
  -- جهاز عليه إثبات من تسليم قديم (مرتجع ضمان): بيفضل زي ما هو
  if old.delivery_signature is not null or old.delivery_attestation is not null then return new; end if;
  if (new.status = 'delivered' and old.status is distinct from 'delivered') or new.delivery_signature is not null then
    new.delivery_attestation := public.proof_check(new.delivery_signature, new.delivery_attestation, new.delivery_attestation_name);
  end if;
  return new;
end $$;
drop trigger if exists zz_proof_required on public.devices;
create trigger zz_proof_required before insert or update on public.devices for each row execute function public.tg_proof_required();

-- ---------- التسليم وإثباته في جملة واحدة ----------
-- كل قواعد التسليم (الانتقال، والتكلفة النهائية، والسداد، والضمان، والإيراد) في الـ triggers زي ما هي
create or replace function public.deliver_device(p_device uuid, p_signature text default null, p_attestation text default null, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- الدالة بتعدّي الـ RLS، فنفس شروط devices_update (المحل والفرع) وperm_devices_update (صلاحية التعديل) هنا
  if not exists (select 1 from public.devices d where d.id = p_device and d.shop_id = public.current_shop_id() and d.deleted_at is null
                 and d.branch_id in (select unnest(public.my_branch_ids()))) then raise exception 'E_NOT_FOUND'; end if;
  perform public.device_require(p_device, 'edit');
  update public.devices d set status = 'delivered',
    delivery_signature = case when d.delivery_signature is null and d.delivery_attestation is null then p_signature else d.delivery_signature end,
    delivery_attestation = case when d.delivery_signature is null and d.delivery_attestation is null then p_attestation else d.delivery_attestation end,
    delivery_attestation_name = case when d.delivery_signature is null and d.delivery_attestation is null then p_name end
  where d.id = p_device and d.shop_id = public.current_shop_id();
end $$;
revoke execute on function public.deliver_device(uuid, text, text, text) from public, anon;
grant execute on function public.deliver_device(uuid, text, text, text) to authenticated;

-- deliver_on_credit: (src: 0012_spec_completion.sql) + الإثبات في نفس الجملة، والطريقة في السجل
drop function if exists public.deliver_on_credit(uuid);
create or replace function public.deliver_on_credit(p_device uuid, p_signature text default null, p_attestation text default null, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare due bigint; route text;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  select greatest(coalesce(c.final_cost, 0) - public.device_paid(p_device), 0) into due
  from public.devices d left join public.device_costs c on c.device_id = d.id and c.deleted_at is null
  where d.id = p_device and d.shop_id = public.current_shop_id();
  if not found then raise exception 'E_NOT_FOUND'; end if;
  perform set_config('warsha.credit_ok', p_device::text, true);
  update public.devices d set status = 'delivered',
    delivery_signature = case when d.delivery_signature is null and d.delivery_attestation is null then p_signature else d.delivery_signature end,
    delivery_attestation = case when d.delivery_signature is null and d.delivery_attestation is null then p_attestation else d.delivery_attestation end,
    delivery_attestation_name = case when d.delivery_signature is null and d.delivery_attestation is null then p_name end
  where d.id = p_device and d.shop_id = public.current_shop_id() returning d.delivery_attestation into route;
  perform set_config('warsha.credit_ok', '', true);
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (public.current_shop_id(), auth.uid(), 'deliver_on_credit', 'devices', p_device, jsonb_build_object('due', due, 'route', route));
end $$;
revoke execute on function public.deliver_on_credit(uuid, text, text, text) from public, anon;
grant execute on function public.deliver_on_credit(uuid, text, text, text) to authenticated;

create or replace function public.proof_caps() returns jsonb
language sql stable set search_path = public as $$ select jsonb_build_object('schema', true, 'rpc', true, 'remote', true) $$;

-- load_demo: (src: 0104_cash_shifts.sql) + أجهزة التجربة من غير إثبات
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
  perform set_config('app.no_proof', 'on', true);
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
  perform set_config('app.no_proof', '', true);
end $$;
$m0107$;
  insert into public.app_migrations(version, how) values ('0107_delivery_transaction.sql', 'applied');
  raise notice 'applied %', '0107_delivery_transaction.sql';
end $run$;
commit;

select 14 as part, 17 as parts, count(*) as applied_files, max(version) as latest,
  case when '0107_delivery_transaction.sql' in (select version from public.app_migrations) then
    'الجزء 14 خلص. اللي بعده: upgrade_part_15.sql'
  else 'فيه ملف ما اتطبقش' end as status
from public.app_migrations;
