-- جوالك / Gawalak: ترقية مشروع Supabase لآخر نسخة، الجزء 7 من 17 (الملفات 0085_finance_branch.sql لـ 0099_equity_scope.sql).
-- بيتولد تلقائيًا: npm run db:setup-file. ما تعدّلوش بإيدك.
-- شغّل الأجزاء بالترتيب في SQL Editor (كل جزء لوحده: New query ← الصق ← Run): upgrade_part_1.sql ثم upgrade_part_2.sql ثم upgrade_part_3.sql ثم upgrade_part_4.sql ثم upgrade_part_5.sql ثم upgrade_part_6.sql ثم upgrade_part_7.sql ثم upgrade_part_8.sql ثم upgrade_part_9.sql ثم upgrade_part_10.sql ثم upgrade_part_11.sql ثم upgrade_part_12.sql ثم upgrade_part_13.sql ثم upgrade_part_14.sql ثم upgrade_part_15.sql ثم upgrade_part_16.sql ثم upgrade_part_17.sql.
-- آمن تشغّل أي جزء أكتر من مرة: اللي اتطبق قبل كده بيتخطى. ولو ملف فشل، اللي قبله بيفضل، وصلّح السبب وشغّل نفس الجزء تاني.
-- لو لقى ملف أحدث موجود وأقدم منه ناقص بيقف (E_UPGRADE_GAP). ولو جزء قبله لسه ما اتطبقش بيقف (E_UPGRADE_ORDER). الاتنين من غير تغيير.
-- ملفات الجزء ده: 0085_finance_branch.sql, 0086_finance_cards.sql, 0087_private_finance.sql, 0088_print_layout.sql, 0089_print_background.sql, 0090_print_versions.sql, 0091_print_sticker.sql, 0092_customer_debt.sql, 0093_customer_money.sql, 0094_pickup_date.sql, 0095_drawer_nonnegative.sql, 0096_bank_overdraft.sql, 0097_allow_negative.sql, 0098_print_full_design.sql, 0099_equity_scope.sql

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
  select min(v) into miss from unnest(files) v where v < '0085_finance_branch.sql' and v not in (select version from public.app_migrations);
  if miss is not null then raise exception 'E_UPGRADE_ORDER: الملف % لسه ما اتطبقش. شغّل upgrade_part_%.sql الأول، وبعدين الجزء ده (7).', miss, parts[array_position(files, miss)]; end if;
end $ord$;

-- 3) ملفات الجزء 7 بالترتيب، كل ملف في transaction لوحده
-- ============================== 0085_finance_branch.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0085_finance_branch.sql') then return; end if;
  execute $m0085$
-- 0085: (قرار صاحب المشروع 2026-11-24) المالية للموظف: فرع واحد من فروعه دايمًا (اللي اختاره، وإلا الشغال عليه). صاحب المحل بس اللي يشوف المحل كله.
-- الوضع المالي، والأرباح، والتدفق اليومي، وميزان المراجعة، والمستحق بين الفروع، والضريبة، والشيكات، والأقساط وتنبيهاتها، والتقرير اليومي، وملف المحاسب.

-- financial_position: (src: 0063_cheques.sql)
create or replace function public.financial_position(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  own boolean := public.current_app_role() = 'owner';
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه دايمًا، ومن غير إجماليات المحل كله
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  with bal as (
    select a.id, a.code, a.name, a.type, a.kind, a.method, l.party_type, l.party_id,
           coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a
    -- B: فرع واحد: الخزن بتاعته (كل حركاتها)، وباقي الحسابات من قيود الفرع ده
    left join public.journal_lines l on l.account_id = a.id
      and (p_branch is null or a.kind = 'cash' or exists (select 1 from public.journal_entries be where be.id = l.entry_id and be.branch_id = p_branch))
    where a.shop_id = s and (p_branch is null or a.kind <> 'cash' or a.branch_id = p_branch)
    group by a.id, l.party_type, l.party_id
  ),
  -- المعادلة والتوازن دايمًا للمحل كله (الدفتر واحد)
  bal_all as (
    select a.type, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a left join public.journal_lines l on l.account_id = a.id
    where a.shop_id = s group by a.id, a.type
  ),
  eq_all as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from bal_all
  ),
  acc as (select id, code, name, type, kind, method, sum(b)::bigint as b from bal group by id, code, name, type, kind, method),
  per as (
    select coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and (p_branch is null or e.branch_id = p_branch)
  ),
  tot as (
    select coalesce(sum(debit), 0)::bigint as d, coalesce(sum(credit), 0)::bigint as c from public.journal_lines where shop_id = s
  ),
  unb as (
    select count(*)::int as n from (
      select e.id from public.journal_entries e left join public.journal_lines l on l.entry_id = e.id
      where e.shop_id = s group by e.id having coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) or count(l.id) < 2) x
  ),
  eq as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from acc
  ),
  parts as (
    select
      coalesce(sum(b) filter (where kind = 'cash'), 0)::bigint as cash,
      coalesce(sum(greatest(b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)::bigint as receivables,
      (coalesce(sum(greatest(b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind = 'inventory'), 0))::bigint as payables,
      coalesce(sum(greatest(-b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)::bigint as payables_debit,
      coalesce(sum(greatest(b, 0)) filter (where kind = 'inventory'), 0)::bigint as inventory,
      coalesce(sum(b) filter (where kind = 'fixed_asset'), 0)::bigint as fixed_assets,
      -- أرباح اتوزعت على الشركاء ولسه ما اتسحبتش (حقوق ملكية، مش دين من بره)
      coalesce(sum(greatest(b, 0)) filter (where kind = 'partner_current'), 0)::bigint as partners_due
    from bal
  ),
  days as (
    select (date_trunc('day', e.occurred_at at time zone 'Africa/Cairo'))::date as day,
           coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and a.type in ('revenue', 'expense') and (p_branch is null or e.branch_id = p_branch)
    group by 1
  )
  select jsonb_build_object(
    'cash', p.cash,
    'receivables', p.receivables + p.payables_debit,
    'payables', p.payables,
    -- مخزون فرع: قيمة حركاته (التحويل بين الفروع بيتقابل في حساب المخزون نفسه)
    'inventory', case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end,
    'revenue', per.revenue,
    'expenses', per.expenses,
    'profit', per.revenue - per.expenses,
    'fixed_assets', p.fixed_assets,
    'cheques_in', coalesce((select sum(b) from acc where kind = 'cheque_in'), 0),
    'cheques_out', coalesce((select sum(b) from acc where kind = 'cheque_out'), 0),
    -- الضريبة على المحل كله لصاحب المحل، وللموظف فرعه
    'vat_due', (select coalesce(sum(l.credit - l.debit), 0)::bigint from public.journal_lines l join public.accounts a on a.id = l.account_id where l.shop_id = s and a.kind = 'tax' and (own or exists (select 1 from public.journal_entries te where te.id = l.entry_id and te.branch_id = p_branch))),
    'partners_due', p.partners_due,
    -- قيمة المحل = الأصول − الالتزامات اللي لناس من بره بس (رأس مال الشركاء وأرباحهم حقوق ملكية، فما بتقللهاش)
    'net_worth', p.cash + p.receivables + p.payables_debit + p.fixed_assets - p.payables
      + case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end,
    'branch', p_branch,
    -- حقوق الملكية بالتفصيل (من أول يوم): رأس مال صاحب المحل، والسحوبات، ورأس مال وجاري كل شريك، والأرباح المحتجزة
    'equity_parts', jsonb_build_object(
      'owner_capital', coalesce((select b from acc where code = 'capital'), 0),
      'drawings', -coalesce((select b from acc where code = 'drawings'), 0),
      'retained', eq.earnings + coalesce((select b from acc where code = 'retained'), 0),
      'partners', coalesce((select jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name, 'share_bp', pt.share_bp,
          'capital', coalesce((select sum(b.b) from bal b where b.kind = 'partner_capital' and b.party_id = pt.id), 0),
          'current', coalesce((select sum(b.b) from bal b where b.kind = 'partner_current' and b.party_id = pt.id), 0)) order by pt.share_bp desc, pt.name)
        from public.partners pt where pt.shop_id = s and (pt.deleted_at is null or exists (select 1 from bal b where b.party_id = pt.id and b.b <> 0))), '[]'::jsonb)),
    'equation', case when own then jsonb_build_object('assets', eq_all.assets, 'liabilities', eq_all.liabilities, 'equity', eq_all.equity, 'earnings', eq_all.earnings) end,
    'debits', case when own then tot.d end, 'credits', case when own then tot.c end, 'unbalanced_entries', unb.n,
    'balanced', tot.d = tot.c and unb.n = 0 and eq_all.assets = eq_all.liabilities + eq_all.equity + eq_all.earnings,
    'cashboxes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'balance', a.b,
         'branch_id', (select x.branch_id from public.accounts x where x.id = a.id)) order by a.code nulls last, a.name)
       from acc a where a.kind = 'cash'), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', c.name, 'balance', sum(b.b)) as x
       from bal b join public.customers c on c.id = b.party_id where b.kind = 'receivable' and b.party_type = 'customer'
       group by b.party_id, c.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'top_suppliers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', sp.name, 'balance', sum(b.b)) as x
       from bal b join public.suppliers sp on sp.id = b.party_id where b.kind = 'payable' and b.party_type = 'supplier'
       group by b.party_id, sp.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'revenue', revenue, 'expenses', expenses, 'profit', revenue - expenses) order by day) from days), '[]'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, total) from (
       select p2.method, sum(p2.amount)::bigint as total from public.payments p2
       where p2.shop_id = s and p2.created_at >= p_from and p2.created_at < p_to
         and (p_branch is null or exists (select 1 from public.journal_entries pe where pe.id = p2.entry_id and pe.branch_id = p_branch))
         and not exists (select 1 from public.journal_entries r where r.reverses_id = p2.entry_id)
       group by p2.method) m), '{}'::jsonb),
    'delivered', (select count(*) from public.devices d where d.shop_id = s and d.delivered_at >= p_from and d.delivered_at < p_to and (p_branch is null or d.branch_id = p_branch)),
    'closings', coalesce((select jsonb_agg(jsonb_build_object('cashbox', dc.cashbox_id, 'expected', dc.expected, 'counted', dc.counted, 'diff', dc.diff, 'at', dc.created_at,
       'by', (select full_name from public.profiles where id = dc.closed_by)) order by dc.created_at)
       from public.drawer_closings dc where dc.shop_id = s and dc.created_at >= p_from and dc.created_at < p_to
         and (p_branch is null or exists (select 1 from public.accounts ca where ca.id = dc.cashbox_id and ca.branch_id = p_branch))), '[]'::jsonb)
  ) into res
  from parts p, per, tot, unb, eq, eq_all;
  return res;
end $$;

-- pl_breakdown: (src: 0038_roles_grant.sql)
create or replace function public.pl_breakdown(p_from timestamptz, p_to timestamptz, p_branch uuid default null)
returns table(account_id uuid, code text, name text, type public.account_type, amount bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  return query
  select a.id, a.code, a.name, a.type,
         sum(case when a.type = 'revenue' then l.credit - l.debit else l.debit - l.credit end)::bigint
  from public.journal_lines l
  join public.accounts a on a.id = l.account_id
  join public.journal_entries e on e.id = l.entry_id
  where l.shop_id = public.current_shop_id() and a.type in ('revenue', 'expense') and e.occurred_at >= p_from and e.occurred_at < p_to
    and (p_branch is null or e.branch_id = p_branch)
  group by a.id
  having sum(l.debit - l.credit) <> 0
  order by a.type desc, 5 desc;
end $$;

-- cashbox_daily: (src: 0038_roles_grant.sql)
create or replace function public.cashbox_daily(p_from timestamptz, p_to timestamptz)
returns table(cashbox uuid, day date, net bigint)
language plpgsql stable security definer set search_path = public as $$
declare br uuid;
begin
  perform public.grant_require('finance', 'view', true);
  br := public.party_branch();
  return query
  select l.account_id, (date_trunc('day', e.occurred_at at time zone 'Africa/Cairo'))::date, sum(l.debit - l.credit)::bigint
  from public.journal_lines l
  join public.accounts a on a.id = l.account_id and a.kind = 'cash'
  join public.journal_entries e on e.id = l.entry_id
  where l.shop_id = public.current_shop_id() and e.occurred_at >= p_from and e.occurred_at < p_to and (br is null or a.branch_id = br)
  group by 1, 2
  order by 2;
end $$;

-- vat_report: (src: 0062_vat.sql)
create or replace function public.vat_report(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  whole boolean := public.current_app_role() = 'owner';
begin
  perform public.grant_require('finance', 'view');
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'E_BAD_INPUT'; end if;
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  with ln as (
    -- قيد الإلغاء بيتحسب على نوع القيد الأصلي (بيع أو تسليم)
    select coalesce(o.source_type, e.source_type) as src, e.source_type as own, a.kind, l.debit, l.credit
    from public.journal_entries e
    join public.journal_lines l on l.entry_id = e.id
    join public.accounts a on a.id = l.account_id
    left join public.journal_entries o on o.id = e.reverses_id
    where e.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to
      -- السداد على المحل كله لصاحب المحل (الضريبة على المحل مش الفرع)، والباقي بفلتر الفرع
      and (p_branch is null or e.branch_id = p_branch or whole and coalesce(o.source_type, e.source_type) = 'vat_payment')
      and a.kind in ('tax', 'revenue')
      and coalesce(o.source_type, e.source_type) in ('sale', 'delivery', 'vat_payment', 'sale_return')
  ),
  -- الحركات اللي فيها ضريبة بس (الصافي قبل الضريبة = إيراد نفس القيود)
  tx as (
    select e.id from public.journal_entries e join public.journal_lines l on l.entry_id = e.id join public.accounts a on a.id = l.account_id
    where e.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and (p_branch is null or e.branch_id = p_branch) and a.kind = 'tax'
    group by e.id
  ),
  net as (
    -- الصافي قبل الضريبة من البيع والتسليم الأصليين بس (زي ضريبتهم). الإلغاء والمرتجع في سطر "ضريبة مرتجعة"
    select e.source_type as src, coalesce(sum(l.credit - l.debit), 0)::bigint as v
    from tx join public.journal_entries e on e.id = tx.id
    join public.journal_lines l on l.entry_id = e.id join public.accounts a on a.id = l.account_id
    where a.kind = 'revenue' and e.reverses_id is null and e.source_type in ('sale', 'delivery') group by 1
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'branch', p_branch, 'rate_bp', public.vat_bp(s),
    'sales_vat', coalesce(sum(credit) filter (where kind = 'tax' and src = 'sale' and own <> 'reversal'), 0),
    'repair_vat', coalesce(sum(credit) filter (where kind = 'tax' and src = 'delivery' and own <> 'reversal'), 0),
    -- المرتجع: إلغاء بيع أو تسليم بقيد عكسي، أو مرتجع من عميل
    'reversed_vat', coalesce(sum(debit - credit) filter (where kind = 'tax' and ((own = 'reversal' and src in ('sale', 'delivery')) or src = 'sale_return')), 0),
    'paid', coalesce(sum(debit) filter (where kind = 'tax' and src = 'vat_payment' and own <> 'reversal'), 0)
      - coalesce(sum(credit) filter (where kind = 'tax' and src = 'vat_payment' and own = 'reversal'), 0),
    'sales_net', coalesce((select v from net where src = 'sale'), 0),
    'repair_net', coalesce((select v from net where src = 'delivery'), 0),
    -- المستحق لحد آخر الفترة (صاحب المحل: كل الفروع، والموظف فرعه)
    'due', coalesce((select sum(l.credit - l.debit) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                     join public.accounts a on a.id = l.account_id where e.shop_id = s and a.kind = 'tax' and e.occurred_at < p_to and (whole or e.branch_id = p_branch)), 0)::bigint
  ) into res from ln;
  return res;
end $$;

-- cheques_list: (src: 0063_cheques.sql)
create or replace function public.cheques_list(p_status text default null, p_branch uuid default null) returns table (
  id uuid, direction text, party_type text, party_id uuid, party_name text, cheque_no text, bank text, due_date date,
  amount bigint, status text, branch_id uuid, settled_at timestamptz, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id();
begin
  perform public.grant_require('finance', 'view');
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  return query
  select c.id, c.direction, c.party_type, c.party_id, coalesce(cu.name, sp.name), c.cheque_no, c.bank, c.due_date,
         c.amount, c.status, c.branch_id, c.settled_at, c.note, c.created_at
  from public.cheques c
  left join public.customers cu on c.party_type = 'customer' and cu.id = c.party_id
  left join public.suppliers sp on c.party_type = 'supplier' and sp.id = c.party_id
  where c.shop_id = s and c.deleted_at is null
    and (p_status is null or c.status = p_status)
    and (p_branch is null or c.branch_id = p_branch)
  order by (c.status = 'pending') desc, c.due_date, c.created_at;
end $$;

-- day_cash_report: (src: 0064_day_report.sql)
create or replace function public.day_cash_report(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
begin
  perform public.grant_require('finance', 'view');
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then
    p_branch := public.op_branch();
    -- موظف من غير فرع: ما يشوفش خزن المحل كله
    if p_branch is null then raise exception 'E_FORBIDDEN'; end if;
  end if;
  with boxes as (
    select a.id, a.code, a.name, a.method, a.branch_id from public.accounts a
    where a.shop_id = s and a.kind = 'cash' and (p_branch is null or a.branch_id = p_branch)
  ),
  mv as (
    select l.account_id, e.id as entry_id, e.entry_no, e.source_type, e.memo, e.occurred_at, l.debit, l.credit,
           -- الإلغاء اللي حصل بعد الفترة ما يغيّرش تقرير يوم قديم
           (e.reverses_id is not null or exists (select 1 from public.journal_entries r where r.reverses_id = e.id and r.occurred_at < p_to)) as cancelled
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and l.account_id in (select id from boxes) and e.occurred_at >= p_from and e.occurred_at < p_to
  ),
  -- طريقة الدفع = طريقة الخزنة (record_payment بيسجل p_method، بس الواجهة ما بتبعتهوش، فهي نفس طريقة الخزنة)
  -- شيك العميل: بيتحسب تحصيل يوم ما يتصرف (cheque_clear لخزنة = فلوس دخلت). شيك المورد بيخرج من الخزنة (دائن) فما بيدخلش
  col as (
    select b.method,
           coalesce(sum(m.debit) filter (where m.source_type = 'payment'), 0)::bigint as payments,
           coalesce(sum(m.debit) filter (where m.source_type = 'sale'), 0)::bigint as sales,
           coalesce(sum(m.debit) filter (where m.source_type = 'cheque_clear'), 0)::bigint as cheques,
           coalesce(sum(m.credit) filter (where m.source_type = 'sale_return'), 0)::bigint as refunds
    from mv m join boxes b on b.id = m.account_id
    where not m.cancelled and m.source_type in ('payment', 'sale', 'cheque_clear', 'sale_return')
    group by b.method
  )
  select jsonb_build_object(
    'branch', p_branch,
    'collections', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'payments', payments, 'sales', sales, 'cheques', cheques, 'refunds', refunds,
        'total', payments + sales + cheques - refunds) order by method) from col where payments + sales + cheques + refunds > 0), '[]'::jsonb),
    'cashboxes', coalesce((select jsonb_agg(x order by x ->> 'code' nulls last, x ->> 'name') from (
      select jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'method', b.method, 'branch_id', b.branch_id,
        'opening', o.opening, 'in', coalesce(t.d, 0), 'out', coalesce(t.c, 0), 'closing', o.opening + coalesce(t.d, 0) - coalesce(t.c, 0),
        'entries', coalesce((select jsonb_agg(jsonb_build_object('entry_id', m.entry_id, 'entry_no', m.entry_no, 'source_type', m.source_type,
            'memo', m.memo, 'at', m.occurred_at, 'in', m.debit, 'out', m.credit, 'cancelled', m.cancelled) order by m.occurred_at, m.entry_no)
          from mv m where m.account_id = b.id), '[]'::jsonb)) as x
      from boxes b
      cross join lateral (select coalesce(sum(l.debit - l.credit), 0)::bigint as opening from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                          where l.account_id = b.id and e.occurred_at < p_from) o
      left join lateral (select sum(m.debit)::bigint as d, sum(m.credit)::bigint as c from mv m where m.account_id = b.id) t on true
      -- الخزنة اللي ما اتحركتش ورصيدها صفر ما بتظهرش
      where o.opening <> 0 or t.d is not null) y), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- accountant_export: (src: 0078_accountant_export.sql)
create or replace function public.accountant_export(p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id(); own boolean := public.current_app_role() = 'owner'; names boolean; res jsonb;
  f timestamptz; t timestamptz;
begin
  perform public.grant_require('finance', 'view');
  perform public.grant_require('finance', 'export');
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from or p_to - p_from > 366 then raise exception 'E_BAD_INPUT'; end if;
  f := p_from::timestamp at time zone 'Africa/Cairo';
  t := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then
    p_branch := public.op_branch();
    if p_branch is null then raise exception 'E_FORBIDDEN'; end if;
  end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and shop_id = s) then raise exception 'E_BAD_BRANCH'; end if;
  names := own or public.has_perm('customers', 'view');
  with ent as materialized (
    select e.* from public.journal_entries e
    where e.shop_id = s and e.occurred_at >= f and e.occurred_at < t and (p_branch is null or e.branch_id = p_branch)
      and (own or not exists (select 1 from public.journal_lines l join public.accounts a on a.id = l.account_id
                              where l.entry_id = e.id and (a.kind in ('advances', 'salaries', 'partner_capital', 'partner_current', 'capital', 'drawings')
                                or a.kind = 'cash' and not public.can_branch(a.branch_id))))
  ),
  ln as (
    select ent.entry_no, ent.occurred_at, ent.source_type, ent.memo, b.name as branch, a.code, a.name as account, a.type::text as account_type, l.debit, l.credit, l.id,
           (select o.entry_no from public.journal_entries o where o.id = ent.reverses_id) as reverses_no,
           case l.party_type when 'customer' then case when names then (select c.name from public.customers c where c.id = l.party_id) end
                             when 'supplier' then case when own or public.has_perm('purchases', 'view') then (select sp.name from public.suppliers sp where sp.id = l.party_id) end
                             when 'employee' then (select p.full_name from public.profiles p where p.id = l.party_id)
                             when 'partner' then (select pr.name from public.partners pr where pr.id = l.party_id) end as party
    from ent join public.journal_lines l on l.entry_id = ent.id join public.accounts a on a.id = l.account_id left join public.branches b on b.id = ent.branch_id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'branch', p_branch, 'restricted', not own,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('entry_no', entry_no, 'at', occurred_at, 'source', source_type, 'memo', memo, 'branch', branch, 'code', code, 'account', account,
        'type', account_type, 'party', party, 'debit', debit, 'credit', credit, 'reverses_no', reverses_no) order by occurred_at, entry_no, debit = 0, id) from ln), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('entry_no', ent.entry_no, 'at', ent.occurred_at, 'method', p.method, 'amount', p.amount, 'cashbox', a.code, 'cashbox_name', a.name,
        'customer', case when names then c.name end, 'order_no', d.order_no,
        'reversed', exists (select 1 from public.journal_entries r where r.reverses_id = ent.id and r.occurred_at < t)) order by ent.occurred_at, ent.entry_no)
      from ent join public.payments p on p.entry_id = ent.id join public.accounts a on a.id = p.cashbox_id
      left join public.customers c on c.id = p.customer_id left join public.devices d on d.id = p.device_id), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('entry_no', ent.entry_no, 'at', ent.occurred_at, 'item', sl.name, 'qty', sl.qty, 'price', sl.price, 'amount', case when sl.return_of is null then 1 else -1 end * sl.qty * sl.price,
        'return_of', (select o.entry_no from public.sale_lines b join public.journal_entries o on o.id = b.entry_id where b.id = sl.return_of),
        'reversed', exists (select 1 from public.journal_entries r where r.reverses_id = ent.id and r.occurred_at < t)) order by ent.occurred_at, ent.entry_no, sl.seq)
      from ent join public.sale_lines sl on sl.entry_id = ent.id and sl.deleted_at is null), '[]'::jsonb),
    'debit', (select coalesce(sum(debit), 0) from ln), 'credit', (select coalesce(sum(credit), 0) from ln))
  into res;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, auth.uid(), 'accountant_export', 'shops', s, jsonb_build_object('from', p_from, 'to', p_to, 'branch', p_branch));
  return res;
end $$;

-- trial_balance: (src: 0040_branch_books.sql)
create or replace function public.trial_balance(p_branch uuid default null, p_to timestamptz default null)
returns table(account_id uuid, code text, name text, type text, kind text, debit bigint, credit bigint, balance bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.grant_require('finance', 'view');
  if p_branch is not null and public.current_app_role() <> 'owner' and not public.can_branch(p_branch) then raise exception 'E_FORBIDDEN'; end if;
  if p_branch is null then p_branch := public.party_branch(); end if;
  return query
  with b as (select * from public.branch_lines_raw(p_to) bl where p_branch is null or bl.branch_id = p_branch),
  t as (select b.account_id acc, sum(greatest(b.amount, 0))::bigint dr, sum(greatest(-b.amount, 0))::bigint cr from b group by 1)
  select t.acc, a.code, a.name, coalesce(a.type::text, 'inter_branch'), coalesce(a.kind, 'inter_branch'), t.dr, t.cr, (t.dr - t.cr)::bigint
  from t left join public.accounts a on a.id = t.acc
  where t.dr - t.cr <> 0 or t.acc is null and p_branch is not null
  order by case coalesce(a.type::text, 'inter_branch') when 'asset' then 1 when 'liability' then 2 when 'equity' then 3 when 'revenue' then 4 when 'expense' then 5 else 6 end, a.code nulls last, a.name;
end $$;

-- inter_branch_dues: (src: 0040_branch_books.sql)
create or replace function public.inter_branch_dues(p_to timestamptz default null)
returns table(branch_id uuid, other_id uuid, amount bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare br uuid;
begin
  perform public.grant_require('finance', 'view');
  br := public.party_branch();
  return query
  with d as (select bl.entry_id, bl.branch_id, bl.amount from public.branch_lines_raw(p_to) bl where bl.account_id is null),
  -- القيد بين فرعين: كل فرع قصاد التاني. لو أكتر من فرعين: بالنسبة (نادر جدًا)
  pairs as (
    select a.branch_id, o.branch_id other, (a.amount * abs(o.amount) / nullif((select sum(abs(z.amount)) from d z where z.entry_id = a.entry_id and z.branch_id <> a.branch_id), 0))::bigint amt
    from d a join d o on o.entry_id = a.entry_id and o.branch_id <> a.branch_id and sign(o.amount) <> sign(a.amount)
  )
  select p.branch_id, p.other, sum(p.amt)::bigint from pairs p where br is null or p.branch_id = br group by 1, 2 having sum(p.amt) <> 0 order by 1, 2;
end $$;

-- branch_lines: (src: 0040_branch_books.sql)
create or replace function public.branch_lines(p_to timestamptz default null)
returns table(entry_id uuid, occurred_at timestamptz, source_type text, branch_id uuid, account_id uuid, amount bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare br uuid;
begin
  perform public.grant_require('finance', 'view');
  br := public.party_branch();
  return query select * from public.branch_lines_raw(p_to) x where br is null or x.branch_id = br;
end $$;

-- plans_overview: (src: 0039_payment_plans.sql)
create or replace function public.plans_overview(p_party_type text default null, p_party uuid default null)
returns table(plan_id uuid, party_type text, party_id uuid, party_name text, title text, total bigint, paid bigint, remaining bigint,
              next_due date, next_amount bigint, overdue bigint, status text, created_at timestamptz, installments jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare s uuid := public.current_shop_id(); today date := (now() at time zone 'Africa/Cairo')::date; soon integer := public.reminder_days(); br uuid;
begin
  perform public.grant_require('finance', 'view');
  br := public.party_branch();
  return query
  with pl as (
    select p.*, min(p.created_at) over (partition by p.party_type, p.party_id) first_at,
           coalesce(sum(p.total) over (partition by p.party_type, p.party_id order by p.created_at, p.id rows between unbounded preceding and 1 preceding), 0) before_total
    from public.payment_plans p
    where p.shop_id = s and p.deleted_at is null
      and (p_party_type is null or p.party_type = p_party_type) and (p_party is null or p.party_id = p_party)
  ), pool as (
    select distinct x.party_type, x.party_id, public.party_paid_since(x.party_type, x.party_id, x.first_at) amount from pl x
  ), paid as (
    select pl.*, least(pl.total, greatest(0, po.amount - pl.before_total))::bigint got
    from pl join pool po on po.party_type = pl.party_type and po.party_id = pl.party_id
  ), inst as (
    select i.plan_id, i.seq, i.due_date, i.amount,
           least(i.amount, greatest(0, pd.got - coalesce(sum(i.amount) over (partition by i.plan_id order by i.seq rows between unbounded preceding and 1 preceding), 0)))::bigint covered
    from public.plan_installments i join paid pd on pd.id = i.plan_id
    where i.deleted_at is null
  )
  select pd.id, pd.party_type, pd.party_id,
         coalesce((select c.name from public.customers c where pd.party_type = 'customer' and c.id = pd.party_id),
                  (select sp.name from public.suppliers sp where pd.party_type = 'supplier' and sp.id = pd.party_id)),
         pd.title, pd.total, pd.got, pd.total - pd.got,
         (select min(x.due_date) from inst x where x.plan_id = pd.id and x.covered < x.amount),
         (select x.amount - x.covered from inst x where x.plan_id = pd.id and x.covered < x.amount order by x.seq limit 1),
         coalesce((select sum(x.amount - x.covered) from inst x where x.plan_id = pd.id and x.covered < x.amount and x.due_date < today), 0)::bigint,
         case when pd.got >= pd.total then 'done'
              when exists (select 1 from inst x where x.plan_id = pd.id and x.covered < x.amount and x.due_date < today) then 'overdue'
              when exists (select 1 from inst x where x.plan_id = pd.id and x.covered < x.amount and x.due_date <= today + soon) then 'due_soon'
              else 'open' end,
         pd.created_at,
         coalesce((select jsonb_agg(jsonb_build_object('seq', x.seq, 'due', x.due_date, 'amount', x.amount, 'covered', x.covered,
                     'status', case when x.covered >= x.amount then 'paid' when x.due_date < today then 'overdue' when x.due_date <= today + soon then 'due_soon' else 'upcoming' end)
                     order by x.seq) from inst x where x.plan_id = pd.id), '[]'::jsonb)
  from paid pd
  -- السداد بيتوزع على كل خطط الطرف الأول، وبعدها الموظف يشوف خطط فرعه بس
  where br is null or coalesce(pd.branch_id, public.main_branch(s)) = br
  order by (pd.got >= pd.total), (select min(x.due_date) from inst x where x.plan_id = pd.id and x.covered < x.amount) nulls last, pd.created_at;
end $$;

-- cancel_plan: (src: 0039_payment_plans.sql)
create or replace function public.cancel_plan(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.grant_require('finance', 'delete');
  update public.payment_plans set deleted_at = now() where id = p_id and shop_id = public.current_shop_id() and deleted_at is null
    and (public.current_app_role() = 'owner' or public.can_branch(coalesce(branch_id, public.main_branch(shop_id))));
  if not found then raise exception 'E_NOT_FOUND'; end if;
end $$;

-- القراية المباشرة لخطط الأقساط: فروع الموظف بس
drop policy plans_select on public.payment_plans;
create policy plans_select on public.payment_plans for select to authenticated
  using (shop_id = (select public.current_shop_id()) and ((select public.current_app_role()) = 'owner'
    or ((select public.current_app_role()) = 'reception' and (select public.has_perm('finance', 'view')) and (branch_id in (select unnest(public.my_branch_ids())) or branch_id is null and (select public.all_my_branches())))));
drop policy installments_select on public.plan_installments;
create policy installments_select on public.plan_installments for select to authenticated
  using (shop_id = (select public.current_shop_id()) and exists (select 1 from public.payment_plans p where p.id = plan_id));
$m0085$;
  insert into public.app_migrations(version, how) values ('0085_finance_branch.sql', 'applied');
  raise notice 'applied %', '0085_finance_branch.sql';
end $run$;
commit;

-- ============================== 0086_finance_cards.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0086_finance_cards.sql') then return; end if;
  execute $m0086$
-- 0086: (قرار صاحب المشروع 2026-11-24) كروت المالية للموظف: صافي القيمة وحقوق الملكية لصاحب المحل بس، و"ليّا" و"عليّا" من غير المرتبات والسلف.

-- financial_position: (src: 0085_finance_branch.sql)
create or replace function public.financial_position(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  own boolean := public.current_app_role() = 'owner';
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه دايمًا، ومن غير إجماليات المحل كله
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  with bal as (
    select a.id, a.code, a.name, a.type, a.kind, a.method, l.party_type, l.party_id,
           coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a
    -- B: فرع واحد: الخزن بتاعته (كل حركاتها)، وباقي الحسابات من قيود الفرع ده
    left join public.journal_lines l on l.account_id = a.id
      and (p_branch is null or a.kind = 'cash' or exists (select 1 from public.journal_entries be where be.id = l.entry_id and be.branch_id = p_branch))
    where a.shop_id = s and (p_branch is null or a.kind <> 'cash' or a.branch_id = p_branch)
    group by a.id, l.party_type, l.party_id
  ),
  -- المعادلة والتوازن دايمًا للمحل كله (الدفتر واحد)
  bal_all as (
    select a.type, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a left join public.journal_lines l on l.account_id = a.id
    where a.shop_id = s group by a.id, a.type
  ),
  eq_all as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from bal_all
  ),
  acc as (select id, code, name, type, kind, method, sum(b)::bigint as b from bal group by id, code, name, type, kind, method),
  per as (
    select coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and (p_branch is null or e.branch_id = p_branch)
  ),
  tot as (
    select coalesce(sum(debit), 0)::bigint as d, coalesce(sum(credit), 0)::bigint as c from public.journal_lines where shop_id = s
  ),
  unb as (
    select count(*)::int as n from (
      select e.id from public.journal_entries e left join public.journal_lines l on l.entry_id = e.id
      where e.shop_id = s group by e.id having coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) or count(l.id) < 2) x
  ),
  eq as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from acc
  ),
  parts as (
    select
      coalesce(sum(b) filter (where kind = 'cash'), 0)::bigint as cash,
      coalesce(sum(greatest(b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)::bigint as receivables,
      (coalesce(sum(greatest(b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind = 'inventory'), 0))::bigint as payables,
      coalesce(sum(greatest(-b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)::bigint as payables_debit,
      coalesce(sum(greatest(b, 0)) filter (where kind = 'inventory'), 0)::bigint as inventory,
      coalesce(sum(b) filter (where kind = 'fixed_asset'), 0)::bigint as fixed_assets,
      -- أرباح اتوزعت على الشركاء ولسه ما اتسحبتش (حقوق ملكية، مش دين من بره)
      coalesce(sum(greatest(b, 0)) filter (where kind = 'partner_current'), 0)::bigint as partners_due
    from bal
    -- المرتبات والسلف لصاحب المحل بس
    where own or kind not in ('advances', 'salaries')
  ),
  days as (
    select (date_trunc('day', e.occurred_at at time zone 'Africa/Cairo'))::date as day,
           coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and a.type in ('revenue', 'expense') and (p_branch is null or e.branch_id = p_branch)
    group by 1
  )
  select jsonb_build_object(
    'cash', p.cash,
    'receivables', p.receivables + p.payables_debit,
    'payables', p.payables,
    -- مخزون فرع: قيمة حركاته (التحويل بين الفروع بيتقابل في حساب المخزون نفسه)
    'inventory', case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end,
    'revenue', per.revenue,
    'expenses', per.expenses,
    'profit', per.revenue - per.expenses,
    'fixed_assets', p.fixed_assets,
    'cheques_in', coalesce((select sum(b) from acc where kind = 'cheque_in'), 0),
    'cheques_out', coalesce((select sum(b) from acc where kind = 'cheque_out'), 0),
    -- الضريبة على المحل كله لصاحب المحل، وللموظف فرعه
    'vat_due', (select coalesce(sum(l.credit - l.debit), 0)::bigint from public.journal_lines l join public.accounts a on a.id = l.account_id where l.shop_id = s and a.kind = 'tax' and (own or exists (select 1 from public.journal_entries te where te.id = l.entry_id and te.branch_id = p_branch))),
    'partners_due', case when own then p.partners_due end,
    -- قيمة المحل = الأصول − الالتزامات اللي لناس من بره بس (رأس مال الشركاء وأرباحهم حقوق ملكية، فما بتقللهاش)
    'net_worth', case when own then p.cash + p.receivables + p.payables_debit + p.fixed_assets - p.payables
      + case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end end,
    'branch', p_branch,
    -- حقوق الملكية بالتفصيل (من أول يوم): رأس مال صاحب المحل، والسحوبات، ورأس مال وجاري كل شريك، والأرباح المحتجزة
    'equity_parts', case when own then jsonb_build_object(
      'owner_capital', coalesce((select b from acc where code = 'capital'), 0),
      'drawings', -coalesce((select b from acc where code = 'drawings'), 0),
      'retained', eq.earnings + coalesce((select b from acc where code = 'retained'), 0),
      'partners', coalesce((select jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name, 'share_bp', pt.share_bp,
          'capital', coalesce((select sum(b.b) from bal b where b.kind = 'partner_capital' and b.party_id = pt.id), 0),
          'current', coalesce((select sum(b.b) from bal b where b.kind = 'partner_current' and b.party_id = pt.id), 0)) order by pt.share_bp desc, pt.name)
        from public.partners pt where pt.shop_id = s and (pt.deleted_at is null or exists (select 1 from bal b where b.party_id = pt.id and b.b <> 0))), '[]'::jsonb)) end,
    'equation', case when own then jsonb_build_object('assets', eq_all.assets, 'liabilities', eq_all.liabilities, 'equity', eq_all.equity, 'earnings', eq_all.earnings) end,
    'debits', case when own then tot.d end, 'credits', case when own then tot.c end, 'unbalanced_entries', unb.n,
    'balanced', tot.d = tot.c and unb.n = 0 and eq_all.assets = eq_all.liabilities + eq_all.equity + eq_all.earnings,
    'cashboxes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'balance', a.b,
         'branch_id', (select x.branch_id from public.accounts x where x.id = a.id)) order by a.code nulls last, a.name)
       from acc a where a.kind = 'cash'), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', c.name, 'balance', sum(b.b)) as x
       from bal b join public.customers c on c.id = b.party_id where b.kind = 'receivable' and b.party_type = 'customer'
       group by b.party_id, c.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'top_suppliers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', sp.name, 'balance', sum(b.b)) as x
       from bal b join public.suppliers sp on sp.id = b.party_id where b.kind = 'payable' and b.party_type = 'supplier'
       group by b.party_id, sp.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'revenue', revenue, 'expenses', expenses, 'profit', revenue - expenses) order by day) from days), '[]'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, total) from (
       select p2.method, sum(p2.amount)::bigint as total from public.payments p2
       where p2.shop_id = s and p2.created_at >= p_from and p2.created_at < p_to
         and (p_branch is null or exists (select 1 from public.journal_entries pe where pe.id = p2.entry_id and pe.branch_id = p_branch))
         and not exists (select 1 from public.journal_entries r where r.reverses_id = p2.entry_id)
       group by p2.method) m), '{}'::jsonb),
    'delivered', (select count(*) from public.devices d where d.shop_id = s and d.delivered_at >= p_from and d.delivered_at < p_to and (p_branch is null or d.branch_id = p_branch)),
    'closings', coalesce((select jsonb_agg(jsonb_build_object('cashbox', dc.cashbox_id, 'expected', dc.expected, 'counted', dc.counted, 'diff', dc.diff, 'at', dc.created_at,
       'by', (select full_name from public.profiles where id = dc.closed_by)) order by dc.created_at)
       from public.drawer_closings dc where dc.shop_id = s and dc.created_at >= p_from and dc.created_at < p_to
         and (p_branch is null or exists (select 1 from public.accounts ca where ca.id = dc.cashbox_id and ca.branch_id = p_branch))), '[]'::jsonb)
  ) into res
  from parts p, per, tot, unb, eq, eq_all;
  return res;
end $$;
$m0086$;
  insert into public.app_migrations(version, how) values ('0086_finance_cards.sql', 'applied');
  raise notice 'applied %', '0086_finance_cards.sql';
end $run$;
commit;

-- ============================== 0087_private_finance.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0087_private_finance.sql') then return; end if;
  execute $m0087$
-- 0087: (قرار صاحب المشروع 2026-11-24) المرتبات ورأس المال: صلاحية لوحدها (private_finance ← يشوف)، مقفولة لكل الأدوار ما عدا صاحب المحل. الفني عمره ما ياخدها.
-- من غيرها: مش في الميزان ولا الأرباح ولا مؤشرات الفروع ولا أرقام الوضع المالي، وفي كشف الخزنة والتقرير اليومي "حركة خاصة" بالمبلغ بس، والقيد نفسه ما بيتقراش من الجداول.
-- صافي القيمة وحقوق الملكية وحسابات الشركاء لصاحب المحل بس، حتى مع الصلاحية.

-- perm_sections: (src: 0083_print_perm.sql) + private_finance
create or replace function public.perm_sections() returns text[]
language sql immutable as $$
  select array['devices', 'intake', 'customers', 'technicians', 'inventory', 'item_create', 'sales', 'purchases', 'cashbox', 'expenses', 'finance', 'private_finance', 'partners', 'reports', 'staff', 'settings', 'print_templates', 'audit']
$$;

-- مستوى المستخدم: 2 صاحب المحل، 1 موظف معاه الصلاحية، 0 الباقي
create or replace function public.private_level() returns integer
language sql stable security definer set search_path = public as $$
  select case when public.current_app_role() = 'owner' then 2 when public.current_app_role() = 'reception' and public.has_perm('private_finance', 'view') then 1 else 0 end
$$;
revoke execute on function public.private_level() from public, anon;
grant execute on function public.private_level() to authenticated;

-- مستوى الحساب: 2 الشركاء والأرباح المحتجزة (صاحب المحل بس)، 1 المرتبات والسلف ورأس المال والسحوبات، 0 عادي
create or replace function public.private_account(p_kind text, p_code text) returns integer
language sql immutable as $$
  select case when p_kind in ('partner_capital', 'partner_current', 'retained') then 2
              when p_kind in ('advances', 'salaries', 'capital', 'drawings') or p_code = 'exp_salaries' then 1 else 0 end
$$;
revoke execute on function public.private_account(text, text) from public, anon;
grant execute on function public.private_account(text, text) to authenticated;

-- مستوى القيد = أعلى حساب فيه (قيود محل المستخدم بس)
create or replace function public.private_entry(p_entry uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(max(public.private_account(a.kind, a.code)), 0) from public.journal_lines l join public.accounts a on a.id = l.account_id
  where l.entry_id = p_entry and l.shop_id = public.current_shop_id()
$$;
revoke execute on function public.private_entry(uuid) from public, anon;
grant execute on function public.private_entry(uuid) to authenticated;

-- party_balances: (src: 0084_party_branch.sql)
create or replace function public.party_balances(p_kind text)
returns table(party_type text, party_id uuid, name text, account text, balance bigint, oldest timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare s uuid := public.current_shop_id(); br uuid := public.party_branch();
begin
  perform public.grant_require('finance', 'view');
  if p_kind = 'employees' and public.private_level() < 1 then raise exception 'E_FORBIDDEN'; end if;
  if p_kind not in ('customers', 'suppliers', 'employees') then raise exception 'E_BAD_INPUT'; end if;
  return query
  with lines as (
    select l.party_type, l.party_id, a.code, e.occurred_at, e.entry_no,
           (case when public.account_sign(a.type) = 1 then l.debit else l.credit end)::bigint as plus,
           (case when public.account_sign(a.type) = 1 then l.credit else l.debit end)::bigint as minus
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and l.party_id is not null and (br is null or e.branch_id = br)
      and ((p_kind = 'customers' and a.kind = 'receivable') or (p_kind = 'suppliers' and a.kind = 'payable') or (p_kind = 'employees' and a.kind in ('advances', 'salaries')))
  ),
  tot as (select party_type, party_id, code, sum(plus) - sum(minus) as bal, sum(minus) as paid from lines group by 1, 2, 3),
  cum as (select l.*, sum(l.plus) over (partition by l.party_id, l.code order by l.occurred_at, l.entry_no) as cum_plus from lines l where l.plus > 0)
  select t.party_type, t.party_id, coalesce(c.name, sp.name, p.full_name), t.code, t.bal::bigint,
         (select min(x.occurred_at) from cum x where x.party_id = t.party_id and x.code = t.code and x.cum_plus > t.paid)
  from tot t
  left join public.customers c on t.party_type = 'customer' and c.id = t.party_id
  left join public.suppliers sp on t.party_type = 'supplier' and sp.id = t.party_id
  left join public.profiles p on t.party_type = 'employee' and p.id = t.party_id
  where t.bal <> 0
  order by 5 desc;
end $$;

-- statement: (src: 0084_party_branch.sql)
create or replace function public.statement(p_kind text, p_id uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  accs uuid[];
  parties uuid[] := array[p_id];
  lk public.party_links;
  opening bigint;
  lvl integer := public.private_level();
  br uuid; -- كشف العميل والمورد للموظف: فرعه بس. الخزنة ليها فحصها
  res jsonb;
begin
  perform public.grant_require('finance', 'view');
  -- المرتبات والشركاء لصاحب المحل بس، والخزنة لازم تكون في فروع الموظف
  if public.current_app_role() <> 'owner' and (p_kind = 'partner' or (p_kind = 'employee' and lvl < 1)
     or (p_kind = 'cashbox' and not exists (select 1 from public.accounts a where a.id = p_id and public.can_branch(a.branch_id)))) then raise exception 'E_FORBIDDEN'; end if;
  if p_kind <> 'cashbox' then br := public.party_branch(); end if;
  if p_kind = 'cashbox' then
    select array_agg(id) into accs from public.accounts where id = p_id and shop_id = s and kind = 'cash';
  elsif p_kind = 'customer' then
    select array_agg(id) into accs from public.accounts where shop_id = s and kind = 'receivable';
  elsif p_kind = 'supplier' then
    select array_agg(id) into accs from public.accounts where shop_id = s and kind = 'payable';
  elsif p_kind = 'employee' then
    select array_agg(id) into accs from public.accounts where shop_id = s and kind in ('advances', 'salaries');
  elsif p_kind = 'partner' then
    -- (0029) كشف الشريك: رأس ماله وحسابه الجاري. الرصيد = اللي ليه عند المحل
    select array_agg(id) into accs from public.accounts where shop_id = s and kind in ('partner_capital', 'partner_current');
  elsif p_kind = 'linked' then
    -- (0030) كشف صافي لعميل ومورد مربوطين: اللي عليه كعميل − اللي ليه كمورد. موجب = هو عليه للمحل
    select * into lk from public.party_links where id = p_id and shop_id = s and deleted_at is null;
    if not found then raise exception 'E_NOT_FOUND'; end if;
    parties := array[lk.customer_id, lk.supplier_id];
    select array_agg(id) into accs from public.accounts where shop_id = s and kind in ('receivable', 'payable');
  else
    raise exception 'E_BAD_INPUT';
  end if;
  if accs is null then raise exception 'E_NOT_FOUND'; end if;
  -- الرصيد: للخزنة والعميل والسلف = مدين − دائن. للمورد والمرتبات = دائن − مدين (الطرف الطبيعي)
  select coalesce(sum((l.debit - l.credit) * (case when p_kind = 'linked' then 1 else public.account_sign(a.type) end)), 0) into opening
  from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
  where l.account_id = any(accs) and (p_kind = 'cashbox' or l.party_id = any(parties)) and (br is null or e.branch_id = br) and e.occurred_at < p_from;
  with mv as (
    -- الخزنة: حركة المرتبات ورأس المال بالمبلغ بس (عشان الرصيد وإقفال الدرج)
    select e.id as entry_id, e.entry_no, e.occurred_at, case when h.hide then 'private' else e.source_type end as source_type, case when not h.hide then e.source_id end as source_id,
           case when not h.hide then e.device_id end as device_id, case when not h.hide then e.memo end as memo, case when not h.hide then e.reverses_id end as reverses_id,
           case when not h.hide then d.order_no end as order_no, case when not h.hide then p.full_name end as by_name, a.code as account_code,
           ((l.debit - l.credit) * (case when p_kind = 'linked' then 1 else public.account_sign(a.type) end))::bigint as amount
    from public.journal_lines l
    join public.accounts a on a.id = l.account_id
    join public.journal_entries e on e.id = l.entry_id
    left join public.devices d on d.id = e.device_id
    left join public.profiles p on p.id = e.created_by
    cross join lateral (select p_kind = 'cashbox' and lvl < public.private_entry(e.id) as hide) h
    where l.account_id = any(accs) and (p_kind = 'cashbox' or l.party_id = any(parties)) and (br is null or e.branch_id = br) and e.occurred_at >= p_from and e.occurred_at < p_to
  ),
  mv2 as (select mv.*, opening + sum(amount) over (order by occurred_at, entry_no rows unbounded preceding) as running from mv)
  select jsonb_build_object('opening', opening, 'moves', coalesce(jsonb_agg(jsonb_build_object(
      'entry_id', entry_id, 'entry_no', entry_no, 'at', occurred_at, 'source_type', source_type, 'source_id', source_id,
      'device_id', device_id, 'order_no', order_no, 'memo', memo, 'by', by_name, 'account', account_code, 'amount', amount,
      'reversed', exists (select 1 from public.journal_entries r where r.reverses_id = entry_id), 'reverses', reverses_id,
      'balance', running) order by occurred_at, entry_no), '[]'::jsonb))
  into res from mv2;
  return res;
end $$;

-- trial_balance: (src: 0085_finance_branch.sql)
create or replace function public.trial_balance(p_branch uuid default null, p_to timestamptz default null)
returns table(account_id uuid, code text, name text, type text, kind text, debit bigint, credit bigint, balance bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare lvl integer := public.private_level();
begin
  perform public.grant_require('finance', 'view');
  if p_branch is not null and public.current_app_role() <> 'owner' and not public.can_branch(p_branch) then raise exception 'E_FORBIDDEN'; end if;
  if p_branch is null then p_branch := public.party_branch(); end if;
  return query
  with b as (select * from public.branch_lines_raw(p_to) bl where p_branch is null or bl.branch_id = p_branch),
  t as (select b.account_id acc, sum(greatest(b.amount, 0))::bigint dr, sum(greatest(-b.amount, 0))::bigint cr from b group by 1)
  select t.acc, a.code, a.name, coalesce(a.type::text, 'inter_branch'), coalesce(a.kind, 'inter_branch'), t.dr, t.cr, (t.dr - t.cr)::bigint
  from t left join public.accounts a on a.id = t.acc
  where (t.dr - t.cr <> 0 or t.acc is null and p_branch is not null) and (a.id is null or lvl >= public.private_account(a.kind, a.code))
  order by case coalesce(a.type::text, 'inter_branch') when 'asset' then 1 when 'liability' then 2 when 'equity' then 3 when 'revenue' then 4 when 'expense' then 5 else 6 end, a.code nulls last, a.name;
end $$;

-- pl_breakdown: (src: 0085_finance_branch.sql)
create or replace function public.pl_breakdown(p_from timestamptz, p_to timestamptz, p_branch uuid default null)
returns table(account_id uuid, code text, name text, type public.account_type, amount bigint)
language plpgsql stable security definer set search_path = public as $$
declare lvl integer := public.private_level();
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  return query
  select a.id, a.code, a.name, a.type,
         sum(case when a.type = 'revenue' then l.credit - l.debit else l.debit - l.credit end)::bigint
  from public.journal_lines l
  join public.accounts a on a.id = l.account_id
  join public.journal_entries e on e.id = l.entry_id
  where l.shop_id = public.current_shop_id() and a.type in ('revenue', 'expense') and e.occurred_at >= p_from and e.occurred_at < p_to and lvl >= public.private_account(a.kind, a.code)
    and (p_branch is null or e.branch_id = p_branch)
  group by a.id
  having sum(l.debit - l.credit) <> 0
  order by a.type desc, 5 desc;
end $$;

-- branch_lines: (src: 0085_finance_branch.sql)
create or replace function public.branch_lines(p_to timestamptz default null)
returns table(entry_id uuid, occurred_at timestamptz, source_type text, branch_id uuid, account_id uuid, amount bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare br uuid; lvl integer := public.private_level();
begin
  perform public.grant_require('finance', 'view');
  br := public.party_branch();
  return query select * from public.branch_lines_raw(p_to) x where (br is null or x.branch_id = br)
    and not exists (select 1 from public.accounts a where a.id = x.account_id and lvl < public.private_account(a.kind, a.code));
end $$;

-- financial_position: (src: 0086_finance_cards.sql)
create or replace function public.financial_position(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  own boolean := public.current_app_role() = 'owner';
  lvl integer := public.private_level(); -- المرتبات ورأس المال
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه دايمًا، ومن غير إجماليات المحل كله
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  with bal as (
    select a.id, a.code, a.name, a.type, a.kind, a.method, l.party_type, l.party_id,
           coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a
    -- B: فرع واحد: الخزن بتاعته (كل حركاتها)، وباقي الحسابات من قيود الفرع ده
    left join public.journal_lines l on l.account_id = a.id
      and (p_branch is null or a.kind = 'cash' or exists (select 1 from public.journal_entries be where be.id = l.entry_id and be.branch_id = p_branch))
    where a.shop_id = s and (p_branch is null or a.kind <> 'cash' or a.branch_id = p_branch)
    group by a.id, l.party_type, l.party_id
  ),
  -- المعادلة والتوازن دايمًا للمحل كله (الدفتر واحد)
  bal_all as (
    select a.type, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a left join public.journal_lines l on l.account_id = a.id
    where a.shop_id = s group by a.id, a.type
  ),
  eq_all as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from bal_all
  ),
  acc as (select id, code, name, type, kind, method, sum(b)::bigint as b from bal group by id, code, name, type, kind, method),
  per as (
    select coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and (p_branch is null or e.branch_id = p_branch) and lvl >= public.private_account(a.kind, a.code)
  ),
  tot as (
    select coalesce(sum(debit), 0)::bigint as d, coalesce(sum(credit), 0)::bigint as c from public.journal_lines where shop_id = s
  ),
  unb as (
    select count(*)::int as n from (
      select e.id from public.journal_entries e left join public.journal_lines l on l.entry_id = e.id
      where e.shop_id = s group by e.id having coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) or count(l.id) < 2) x
  ),
  eq as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from acc
  ),
  parts as (
    select
      coalesce(sum(b) filter (where kind = 'cash'), 0)::bigint as cash,
      coalesce(sum(greatest(b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)::bigint as receivables,
      (coalesce(sum(greatest(b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind = 'inventory'), 0))::bigint as payables,
      coalesce(sum(greatest(-b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)::bigint as payables_debit,
      coalesce(sum(greatest(b, 0)) filter (where kind = 'inventory'), 0)::bigint as inventory,
      coalesce(sum(b) filter (where kind = 'fixed_asset'), 0)::bigint as fixed_assets,
      -- أرباح اتوزعت على الشركاء ولسه ما اتسحبتش (حقوق ملكية، مش دين من بره)
      coalesce(sum(greatest(b, 0)) filter (where kind = 'partner_current'), 0)::bigint as partners_due
    from bal
    where lvl >= 1 or kind not in ('advances', 'salaries')
  ),
  days as (
    select (date_trunc('day', e.occurred_at at time zone 'Africa/Cairo'))::date as day,
           coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and a.type in ('revenue', 'expense') and (p_branch is null or e.branch_id = p_branch) and lvl >= public.private_account(a.kind, a.code)
    group by 1
  )
  select jsonb_build_object(
    'cash', p.cash,
    'receivables', p.receivables + p.payables_debit,
    'payables', p.payables,
    -- مخزون فرع: قيمة حركاته (التحويل بين الفروع بيتقابل في حساب المخزون نفسه)
    'inventory', case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end,
    'revenue', per.revenue,
    'expenses', per.expenses,
    'profit', per.revenue - per.expenses,
    'fixed_assets', p.fixed_assets,
    'cheques_in', coalesce((select sum(b) from acc where kind = 'cheque_in'), 0),
    'cheques_out', coalesce((select sum(b) from acc where kind = 'cheque_out'), 0),
    -- الضريبة على المحل كله لصاحب المحل، وللموظف فرعه
    'vat_due', (select coalesce(sum(l.credit - l.debit), 0)::bigint from public.journal_lines l join public.accounts a on a.id = l.account_id where l.shop_id = s and a.kind = 'tax' and (own or exists (select 1 from public.journal_entries te where te.id = l.entry_id and te.branch_id = p_branch))),
    'partners_due', case when own then p.partners_due end,
    -- قيمة المحل = الأصول − الالتزامات اللي لناس من بره بس (رأس مال الشركاء وأرباحهم حقوق ملكية، فما بتقللهاش)
    'net_worth', case when own then p.cash + p.receivables + p.payables_debit + p.fixed_assets - p.payables
      + case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end end,
    'branch', p_branch,
    -- حقوق الملكية بالتفصيل (من أول يوم): رأس مال صاحب المحل، والسحوبات، ورأس مال وجاري كل شريك، والأرباح المحتجزة
    'equity_parts', case when own then jsonb_build_object(
      'owner_capital', coalesce((select b from acc where code = 'capital'), 0),
      'drawings', -coalesce((select b from acc where code = 'drawings'), 0),
      'retained', eq.earnings + coalesce((select b from acc where code = 'retained'), 0),
      'partners', coalesce((select jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name, 'share_bp', pt.share_bp,
          'capital', coalesce((select sum(b.b) from bal b where b.kind = 'partner_capital' and b.party_id = pt.id), 0),
          'current', coalesce((select sum(b.b) from bal b where b.kind = 'partner_current' and b.party_id = pt.id), 0)) order by pt.share_bp desc, pt.name)
        from public.partners pt where pt.shop_id = s and (pt.deleted_at is null or exists (select 1 from bal b where b.party_id = pt.id and b.b <> 0))), '[]'::jsonb)) end,
    'equation', case when own then jsonb_build_object('assets', eq_all.assets, 'liabilities', eq_all.liabilities, 'equity', eq_all.equity, 'earnings', eq_all.earnings) end,
    'debits', case when own then tot.d end, 'credits', case when own then tot.c end, 'unbalanced_entries', unb.n,
    'balanced', tot.d = tot.c and unb.n = 0 and eq_all.assets = eq_all.liabilities + eq_all.equity + eq_all.earnings,
    'cashboxes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'balance', a.b,
         'branch_id', (select x.branch_id from public.accounts x where x.id = a.id)) order by a.code nulls last, a.name)
       from acc a where a.kind = 'cash'), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', c.name, 'balance', sum(b.b)) as x
       from bal b join public.customers c on c.id = b.party_id where b.kind = 'receivable' and b.party_type = 'customer'
       group by b.party_id, c.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'top_suppliers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', sp.name, 'balance', sum(b.b)) as x
       from bal b join public.suppliers sp on sp.id = b.party_id where b.kind = 'payable' and b.party_type = 'supplier'
       group by b.party_id, sp.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'revenue', revenue, 'expenses', expenses, 'profit', revenue - expenses) order by day) from days), '[]'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, total) from (
       select p2.method, sum(p2.amount)::bigint as total from public.payments p2
       where p2.shop_id = s and p2.created_at >= p_from and p2.created_at < p_to
         and (p_branch is null or exists (select 1 from public.journal_entries pe where pe.id = p2.entry_id and pe.branch_id = p_branch))
         and not exists (select 1 from public.journal_entries r where r.reverses_id = p2.entry_id)
       group by p2.method) m), '{}'::jsonb),
    'delivered', (select count(*) from public.devices d where d.shop_id = s and d.delivered_at >= p_from and d.delivered_at < p_to and (p_branch is null or d.branch_id = p_branch)),
    'closings', coalesce((select jsonb_agg(jsonb_build_object('cashbox', dc.cashbox_id, 'expected', dc.expected, 'counted', dc.counted, 'diff', dc.diff, 'at', dc.created_at,
       'by', (select full_name from public.profiles where id = dc.closed_by)) order by dc.created_at)
       from public.drawer_closings dc where dc.shop_id = s and dc.created_at >= p_from and dc.created_at < p_to
         and (p_branch is null or exists (select 1 from public.accounts ca where ca.id = dc.cashbox_id and ca.branch_id = p_branch))), '[]'::jsonb)
  ) into res
  from parts p, per, tot, unb, eq, eq_all;
  return res;
end $$;

-- day_cash_report: (src: 0085_finance_branch.sql)
create or replace function public.day_cash_report(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  lvl integer := public.private_level();
begin
  perform public.grant_require('finance', 'view');
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then
    p_branch := public.op_branch();
    -- موظف من غير فرع: ما يشوفش خزن المحل كله
    if p_branch is null then raise exception 'E_FORBIDDEN'; end if;
  end if;
  with boxes as (
    select a.id, a.code, a.name, a.method, a.branch_id from public.accounts a
    where a.shop_id = s and a.kind = 'cash' and (p_branch is null or a.branch_id = p_branch)
  ),
  mv as (
    select l.account_id, e.id as entry_id, e.entry_no, e.source_type, e.memo, e.occurred_at, l.debit, l.credit,
           -- الإلغاء اللي حصل بعد الفترة ما يغيّرش تقرير يوم قديم
           (e.reverses_id is not null or exists (select 1 from public.journal_entries r where r.reverses_id = e.id and r.occurred_at < p_to)) as cancelled
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and l.account_id in (select id from boxes) and e.occurred_at >= p_from and e.occurred_at < p_to
  ),
  -- طريقة الدفع = طريقة الخزنة (record_payment بيسجل p_method، بس الواجهة ما بتبعتهوش، فهي نفس طريقة الخزنة)
  -- شيك العميل: بيتحسب تحصيل يوم ما يتصرف (cheque_clear لخزنة = فلوس دخلت). شيك المورد بيخرج من الخزنة (دائن) فما بيدخلش
  col as (
    select b.method,
           coalesce(sum(m.debit) filter (where m.source_type = 'payment'), 0)::bigint as payments,
           coalesce(sum(m.debit) filter (where m.source_type = 'sale'), 0)::bigint as sales,
           coalesce(sum(m.debit) filter (where m.source_type = 'cheque_clear'), 0)::bigint as cheques,
           coalesce(sum(m.credit) filter (where m.source_type = 'sale_return'), 0)::bigint as refunds
    from mv m join boxes b on b.id = m.account_id
    where not m.cancelled and m.source_type in ('payment', 'sale', 'cheque_clear', 'sale_return')
    group by b.method
  )
  select jsonb_build_object(
    'branch', p_branch,
    'collections', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'payments', payments, 'sales', sales, 'cheques', cheques, 'refunds', refunds,
        'total', payments + sales + cheques - refunds) order by method) from col where payments + sales + cheques + refunds > 0), '[]'::jsonb),
    'cashboxes', coalesce((select jsonb_agg(x order by x ->> 'code' nulls last, x ->> 'name') from (
      select jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'method', b.method, 'branch_id', b.branch_id,
        'opening', o.opening, 'in', coalesce(t.d, 0), 'out', coalesce(t.c, 0), 'closing', o.opening + coalesce(t.d, 0) - coalesce(t.c, 0),
        'entries', coalesce((select jsonb_agg(jsonb_build_object('entry_id', m.entry_id, 'entry_no', m.entry_no, 'source_type', case when h.hide then 'private' else m.source_type end,
            'memo', case when not h.hide then m.memo end, 'at', m.occurred_at, 'in', m.debit, 'out', m.credit, 'cancelled', m.cancelled) order by m.occurred_at, m.entry_no)
          from mv m cross join lateral (select lvl < public.private_entry(m.entry_id) as hide) h where m.account_id = b.id), '[]'::jsonb)) as x
      from boxes b
      cross join lateral (select coalesce(sum(l.debit - l.credit), 0)::bigint as opening from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                          where l.account_id = b.id and e.occurred_at < p_from) o
      left join lateral (select sum(m.debit)::bigint as d, sum(m.credit)::bigint as c from mv m where m.account_id = b.id) t on true
      -- الخزنة اللي ما اتحركتش ورصيدها صفر ما بتظهرش
      where o.opening <> 0 or t.d is not null) y), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- accountant_export: (src: 0085_finance_branch.sql)
create or replace function public.accountant_export(p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id(); own boolean := public.current_app_role() = 'owner'; names boolean; res jsonb; lvl integer := public.private_level();
  f timestamptz; t timestamptz;
begin
  perform public.grant_require('finance', 'view');
  perform public.grant_require('finance', 'export');
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from or p_to - p_from > 366 then raise exception 'E_BAD_INPUT'; end if;
  f := p_from::timestamp at time zone 'Africa/Cairo';
  t := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then
    p_branch := public.op_branch();
    if p_branch is null then raise exception 'E_FORBIDDEN'; end if;
  end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and shop_id = s) then raise exception 'E_BAD_BRANCH'; end if;
  names := own or public.has_perm('customers', 'view');
  with ent as materialized (
    select e.* from public.journal_entries e
    where e.shop_id = s and e.occurred_at >= f and e.occurred_at < t and (p_branch is null or e.branch_id = p_branch)
      and (own or not exists (select 1 from public.journal_lines l join public.accounts a on a.id = l.account_id
                              where l.entry_id = e.id and (lvl < public.private_account(a.kind, a.code)
                                or a.kind = 'cash' and not public.can_branch(a.branch_id))))
  ),
  ln as (
    select ent.entry_no, ent.occurred_at, ent.source_type, ent.memo, b.name as branch, a.code, a.name as account, a.type::text as account_type, l.debit, l.credit, l.id,
           (select o.entry_no from public.journal_entries o where o.id = ent.reverses_id) as reverses_no,
           case l.party_type when 'customer' then case when names then (select c.name from public.customers c where c.id = l.party_id) end
                             when 'supplier' then case when own or public.has_perm('purchases', 'view') then (select sp.name from public.suppliers sp where sp.id = l.party_id) end
                             when 'employee' then (select p.full_name from public.profiles p where p.id = l.party_id)
                             when 'partner' then (select pr.name from public.partners pr where pr.id = l.party_id) end as party
    from ent join public.journal_lines l on l.entry_id = ent.id join public.accounts a on a.id = l.account_id left join public.branches b on b.id = ent.branch_id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'branch', p_branch, 'restricted', not own,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('entry_no', entry_no, 'at', occurred_at, 'source', source_type, 'memo', memo, 'branch', branch, 'code', code, 'account', account,
        'type', account_type, 'party', party, 'debit', debit, 'credit', credit, 'reverses_no', reverses_no) order by occurred_at, entry_no, debit = 0, id) from ln), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('entry_no', ent.entry_no, 'at', ent.occurred_at, 'method', p.method, 'amount', p.amount, 'cashbox', a.code, 'cashbox_name', a.name,
        'customer', case when names then c.name end, 'order_no', d.order_no,
        'reversed', exists (select 1 from public.journal_entries r where r.reverses_id = ent.id and r.occurred_at < t)) order by ent.occurred_at, ent.entry_no)
      from ent join public.payments p on p.entry_id = ent.id join public.accounts a on a.id = p.cashbox_id
      left join public.customers c on c.id = p.customer_id left join public.devices d on d.id = p.device_id), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('entry_no', ent.entry_no, 'at', ent.occurred_at, 'item', sl.name, 'qty', sl.qty, 'price', sl.price, 'amount', case when sl.return_of is null then 1 else -1 end * sl.qty * sl.price,
        'return_of', (select o.entry_no from public.sale_lines b join public.journal_entries o on o.id = b.entry_id where b.id = sl.return_of),
        'reversed', exists (select 1 from public.journal_entries r where r.reverses_id = ent.id and r.occurred_at < t)) order by ent.occurred_at, ent.entry_no, sl.seq)
      from ent join public.sale_lines sl on sl.entry_id = ent.id and sl.deleted_at is null), '[]'::jsonb),
    'debit', (select coalesce(sum(debit), 0) from ln), 'credit', (select coalesce(sum(credit), 0) from ln))
  into res;
  insert into public.audit_log(shop_id, actor_id, action, entity, entity_id, after)
  values (s, auth.uid(), 'accountant_export', 'shops', s, jsonb_build_object('from', p_from, 'to', p_to, 'branch', p_branch));
  return res;
end $$;

-- branch_kpis: (src: 0041_analytics.sql)
create or replace function public.branch_kpis(p_from timestamptz, p_to timestamptz)
returns table(branch_id uuid, revenue bigint, cogs bigint, opex bigint, invoices integer, devices_in integer, devices_out integer,
              repair_minutes bigint, returns integer, stock_value bigint, stale_value bigint, stale_items integer,
              receivables bigint, receivables_60 bigint, goal_revenue bigint, goal_profit bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare s uuid := public.current_shop_id(); stale interval := interval '60 days'; lvl integer := public.private_level();
begin
  perform public.grant_require('reports', 'view');
  return query
  with br as (
    select b.id from public.branches b where b.shop_id = s and b.deleted_at is null and (public.all_my_branches() or public.can_branch(b.id))
  ), bl as (
    select l.*, a.type, a.kind, a.code from public.branch_lines_raw(p_to) l left join public.accounts a on a.id = l.account_id
  ), money as (
    select bl.branch_id,
      coalesce(-sum(bl.amount) filter (where bl.type = 'revenue' and bl.kind = 'revenue' and bl.occurred_at >= p_from), 0)::bigint rev,
      coalesce(sum(bl.amount) filter (where bl.type = 'expense' and bl.kind = 'cogs' and bl.occurred_at >= p_from), 0)::bigint cg,
      coalesce(sum(bl.amount) filter (where bl.type = 'expense' and bl.kind <> 'cogs' and bl.occurred_at >= p_from and lvl >= public.private_account(bl.kind, bl.code)), 0)::bigint ox,
      count(distinct bl.entry_id) filter (where bl.source_type in ('sale', 'delivery') and bl.type = 'revenue' and bl.occurred_at >= p_from)::int inv,
      coalesce(sum(bl.amount) filter (where bl.kind = 'receivable'), 0)::bigint ar,
      coalesce(sum(bl.amount) filter (where bl.kind = 'receivable' and bl.occurred_at < now() - interval '60 days'), 0)::bigint ar60
    from bl group by 1
  ), dev as (
    select d.branch_id,
      count(*) filter (where d.received_at >= p_from and d.received_at < p_to)::int din,
      count(*) filter (where d.status = 'delivered' and d.delivered_at >= p_from and d.delivered_at < p_to)::int dout,
      coalesce(sum(extract(epoch from d.delivered_at - d.received_at) / 60) filter (where d.status = 'delivered' and d.delivered_at >= p_from and d.delivered_at < p_to), 0)::bigint mins,
      count(*) filter (where d.status = 'warranty_return' and d.updated_at >= p_from and d.updated_at < p_to)::int ret
    from public.devices d where d.shop_id = s and d.deleted_at is null group by 1
  ), stock as (
    select m.branch_id, m.item_id, sum(m.qty) q, sum(m.value) v,
           max(m.created_at) filter (where m.qty < 0) last_out
    from public.stock_moves m where m.shop_id = s group by 1, 2
  ), st as (
    select x.branch_id, coalesce(sum(x.v) filter (where x.q > 0), 0)::bigint sv,
      coalesce(sum(x.v) filter (where x.q > 0 and coalesce(x.last_out, 'epoch'::timestamptz) < now() - stale), 0)::bigint stv,
      count(*) filter (where x.q > 0 and coalesce(x.last_out, 'epoch'::timestamptz) < now() - stale)::int sti
    from stock x group by 1
  ), g as (
    select gg.branch_id,
      max(gg.target) filter (where gg.metric = 'revenue') gr, max(gg.target) filter (where gg.metric = 'profit') gp
    from public.branch_goals gg where gg.shop_id = s and gg.deleted_at is null and gg.month = date_trunc('month', p_from at time zone 'Africa/Cairo')::date
    group by 1
  )
  select br.id, coalesce(m.rev, 0), coalesce(m.cg, 0), coalesce(m.ox, 0), coalesce(m.inv, 0), coalesce(dv.din, 0), coalesce(dv.dout, 0),
         coalesce(dv.mins, 0), coalesce(dv.ret, 0), coalesce(st.sv, 0), coalesce(st.stv, 0), coalesce(st.sti, 0),
         coalesce(m.ar, 0), coalesce(m.ar60, 0), g.gr, g.gp
  from br left join money m on m.branch_id = br.id left join dev dv on dv.branch_id = br.id left join st on st.branch_id = br.id left join g on g.branch_id = br.id;
end $$;

-- entry_require: (src: 0075_delete_by_section.sql)
create or replace function public.entry_require(p_entry uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_app_role() = 'owner' then return; end if;
  if public.can_delete((select public.entry_section(e.source_type) from public.journal_entries e where e.id = p_entry)) is not true then raise exception 'E_FORBIDDEN'; end if;
  if public.private_level() < public.private_entry(p_entry) then raise exception 'E_FORBIDDEN'; end if;
  if exists (select 1 from public.journal_entries e where e.id = p_entry and (e.source_type = 'vat_payment' or not public.can_branch(e.branch_id)))
     or exists (select 1 from public.journal_lines l join public.accounts a on a.id = l.account_id where l.entry_id = p_entry
                and (a.kind in ('advances', 'salaries', 'partner_capital', 'partner_current', 'capital', 'drawings') or (a.kind = 'cash' and not public.can_branch(a.branch_id))))
     or exists (select 1 from public.stock_moves m where m.entry_id = p_entry and not public.can_branch(m.branch_id)) then
    raise exception 'E_FORBIDDEN';
  end if;
end $$;

-- ---------- القراية المباشرة ----------
drop policy staff_entries_select on public.journal_entries;
create policy staff_entries_select on public.journal_entries for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.current_app_role()) = 'reception' and (select public.has_perm('finance', 'view')) and public.can_branch(branch_id)
         and (select public.private_level()) >= public.private_entry(id));
drop policy staff_lines_select on public.journal_lines;
create policy staff_lines_select on public.journal_lines for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.current_app_role()) = 'reception' and (select public.has_perm('finance', 'view'))
         and exists (select 1 from public.journal_entries e where e.id = entry_id and public.can_branch(e.branch_id))
         and (select public.private_level()) >= public.private_entry(entry_id));
drop policy staff_accounts_select on public.accounts;
create policy staff_accounts_select on public.accounts for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.current_app_role()) = 'reception' and (select public.has_perm('finance', 'view'))
         and (kind <> 'cash' or public.can_branch(branch_id)) and kind not in ('partner_capital', 'partner_current') and ((select public.private_level()) >= 1 or kind not in ('advances', 'salaries')));
drop policy staff_audit_select on public.audit_log;
create policy staff_audit_select on public.audit_log for select to authenticated
  using (shop_id = (select public.current_shop_id()) and (select public.current_app_role()) = 'reception' and (select public.has_perm('audit', 'view'))
         and entity not in ('partners', 'profit_distributions') and ((select public.private_level()) >= 1 or entity <> 'commission_rules')
         and (entity <> 'journal_entries' or (select public.private_level()) >= public.private_entry(entity_id)));
$m0087$;
  insert into public.app_migrations(version, how) values ('0087_private_finance.sql', 'applied');
  raise notice 'applied %', '0087_private_finance.sql';
end $run$;
commit;

-- ============================== 0088_print_layout.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0088_print_layout.sql') then return; end if;
  execute $m0088$
-- 0088: (50.2) نموذج القالب: flow (الخانات بالترتيب زي الأول) وfree (حقول بأماكنها بالمللي للمقاسات الثابتة).
-- الفحص في دالة واحدة (print_template_error) بتتنده من trigger، فأي طريق للحفظ بيعدّي عليها. نفسها في src/lib/printLayout.ts واختبار بيطابقهم.
-- القوالب القديمة: mode = flow وlayout فاضي، من غير أي تغيير. والاسترجاع: الخانات القديمة بترجع زي ما هي (الشاشة بتنضّفها)، والـ layout لازم يعدّي.
alter table public.print_templates add column mode text not null default 'flow' check (mode in ('flow', 'free'));
alter table public.print_templates add column layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object');

-- حقول القالب الحر لكل نوع. كشف الحساب والإيصال الحراري بالترتيب بس
create or replace function public.print_free_fields(p_doc text) returns text[]
language sql immutable as $$
  select case
    when p_doc in ('sticker', 'label') then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode']
    when p_doc = 'receipt-a4' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode', 'price', 'paid', 'remaining']
    when p_doc = 'invoice' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode', 'price', 'paid', 'remaining', 'parts']
    when p_doc = 'sale' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'entryNo', 'date', 'customer', 'phone', 'lines', 'price', 'paid', 'remaining', 'terms', 'barcode']
    when p_doc = 'voucher' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'entryNo', 'date', 'party', 'amount', 'method', 'memo']
    when p_doc = 'barcode' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'itemName', 'code', 'price', 'barcode']
    else '{}'::text[] end
$$;
create or replace function public.print_flow_blocks(p_doc text) returns text[]
language sql immutable as $$
  select case
    when p_doc in ('receipt', 'receipt-a4') then array['header', 'title', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'accessories', 'condition', 'estimate', 'terms', 'signature', 'qr', 'sign', 'thanks', 'text']
    when p_doc = 'invoice' then array['header', 'title', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'parts', 'total', 'paid', 'remaining', 'warranty', 'signature', 'sign', 'thanks', 'text']
    when p_doc = 'statement' then array['header', 'title', 'party', 'period', 'opening', 'moves', 'closing', 'signature', 'thanks', 'text']
    when p_doc = 'voucher' then array['header', 'title', 'entryNo', 'date', 'party', 'amount', 'method', 'cashbox', 'memo', 'sign', 'thanks', 'text']
    when p_doc = 'sale' then array['header', 'title', 'entryNo', 'date', 'customer', 'phone', 'lines', 'total', 'paid', 'remaining', 'memo', 'sign', 'thanks', 'text']
    when p_doc = 'barcode' then array['header', 'itemName', 'code', 'price', 'text']
    else '{}'::text[] end
$$;

create or replace function public.print_only_keys(p jsonb, p_keys text[]) returns boolean
language sql immutable as $$
  select not exists (select 1 from jsonb_object_keys(p) k where not (k = any (p_keys)))
$$;
create or replace function public.print_int(p jsonb, p_min numeric, p_max numeric) returns boolean
language sql immutable as $$
  select case when p is not null and jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric = trunc((p #>> '{}')::numeric) and (p #>> '{}')::numeric between p_min and p_max else false end
$$;
-- أعشار المللي، أو null لو مش رقم بخانة عشرية واحدة بالكتير
create or replace function public.print_tenths(p jsonb) returns numeric
language sql immutable as $$
  select case when p is not null and jsonb_typeof(p) = 'number' and (p #>> '{}')::numeric * 10 = trunc((p #>> '{}')::numeric * 10) then (p #>> '{}')::numeric * 10 end
$$;
-- [العرض، الطول] بالمللي، أو null لو المقاس غلط
create or replace function public.print_paper(p jsonb) returns integer[]
language plpgsql immutable as $$
declare k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'kind') is distinct from 'string' then return null; end if;
  k := p ->> 'kind';
  if k = 'custom' then
    if not public.print_only_keys(p, array['kind', 'w', 'h']) or not public.print_int(p -> 'w', 20, 300) then return null; end if;
    if jsonb_typeof(p -> 'h') is distinct from 'null' and not public.print_int(p -> 'h', 10, 450) then return null; end if;
    return array[(p ->> 'w')::numeric::int, (p ->> 'h')::numeric::int];
  end if;
  if not public.print_only_keys(p, array['kind']) then return null; end if;
  return case k when '40x30' then array[40, 30] when '58' then array[58, null] when '80' then array[80, null] when 'a4' then array[210, 297] end;
end $$;

-- null = القالب سليم، وإلا كود الغلط (نفس ترتيب templateError في الواجهة)
create or replace function public.print_template_error(p_doc text, p_mode text, p_blocks jsonb, p_layout jsonb) returns text
language plpgsql immutable as $$
declare
  b jsonb; k text; seen text[] := '{}'; size integer[]; free text[]; flow text[]; l numeric; t numeric; w numeric; h numeric;
begin
  if p_doc is null or not (p_doc = any (array['receipt', 'receipt-a4', 'invoice', 'statement', 'voucher', 'sale', 'barcode', 'sticker', 'label'])) then return 'doc'; end if;
  if p_mode is null or p_mode not in ('flow', 'free') then return 'mode'; end if;
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'array' or p_layout is null or jsonb_typeof(p_layout) <> 'object' then return 'type'; end if;
  if octet_length(p_blocks::text) > 68000 or octet_length(p_layout::text) > 68000 then return 'size'; end if;
  if not public.print_only_keys(p_layout, array['lang', 'paper', 'bg', 'fields']) then return 'key'; end if;
  if p_layout ? 'lang' and not coalesce(jsonb_typeof(p_layout -> 'lang') = 'string' and p_layout ->> 'lang' in ('app', 'ar', 'en'), false) then return 'lang'; end if;
  if p_layout ? 'bg' and jsonb_typeof(p_layout -> 'bg') <> 'null'
     and not (jsonb_typeof(p_layout -> 'bg') = 'string' and p_layout ->> 'bg' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$') then return 'bg'; end if;
  if p_layout ? 'paper' then
    size := public.print_paper(p_layout -> 'paper');
    if size is null then return 'paper'; end if;
  end if;

  if p_mode = 'flow' then
    if p_layout ? 'fields' then return 'key'; end if;
    if jsonb_array_length(p_blocks) > 60 then return 'count'; end if;
    flow := public.print_flow_blocks(p_doc);
    for b in select x from jsonb_array_elements(p_blocks) x loop
      if jsonb_typeof(b) <> 'object' then return 'type'; end if;
      if not public.print_only_keys(b, array['key', 'show', 'size', 'align', 'bold', 'text', 'font', 'pt']) then return 'key'; end if;
      k := b ->> 'key';
      if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (flow)) then return 'field'; end if;
      if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
      seen := seen || k;
      if jsonb_typeof(b -> 'show') is distinct from 'boolean' or jsonb_typeof(b -> 'bold') is distinct from 'boolean'
         or not coalesce(b ->> 'size' in ('sm', 'md', 'lg') and b ->> 'align' in ('start', 'center', 'end'), false) then return 'value'; end if;
      if b ? 'font' and not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
      if b ? 'pt' and not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
      if not public.print_text_ok(b) then return 'text'; end if;
    end loop;
    return null;
  end if;

  free := public.print_free_fields(p_doc);
  if cardinality(free) = 0 then return 'mode'; end if;
  if jsonb_array_length(p_blocks) > 0 then return 'key'; end if;
  if size is null or size[2] is null then return 'paper'; end if;
  if jsonb_typeof(p_layout -> 'fields') is distinct from 'array' then return 'type'; end if;
  if jsonb_array_length(p_layout -> 'fields') not between 1 and 60 then return 'count'; end if;
  for b in select x from jsonb_array_elements(p_layout -> 'fields') x loop
    if jsonb_typeof(b) <> 'object' then return 'type'; end if;
    if not public.print_only_keys(b, array['key', 'x', 'y', 'w', 'h', 'font', 'pt', 'align', 'bold', 'text']) then return 'key'; end if;
    k := b ->> 'key';
    if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (free)) then return 'field'; end if;
    if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
    seen := seen || k;
    if jsonb_typeof(b -> 'bold') is distinct from 'boolean' or not coalesce(b ->> 'align' in ('start', 'center', 'end'), false) then return 'value'; end if;
    if not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
    if not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
    l := public.print_tenths(b -> 'x'); t := public.print_tenths(b -> 'y'); w := public.print_tenths(b -> 'w'); h := public.print_tenths(b -> 'h');
    if l is null or t is null or w is null or h is null then return 'number'; end if;
    if l < 0 or t < 0 or w < 10 or h < 10 or l + w > size[1] * 10 or t + h > size[2] * 10 then return 'bounds'; end if;
    if not public.print_text_ok(b) then return 'text'; end if;
  end loop;
  return null;
end $$;
-- النص للخانة "text" بس، ولحد 300 حرف
create or replace function public.print_text_ok(p jsonb) returns boolean
language sql immutable as $$
  select case when p ->> 'key' = 'text' then coalesce(jsonb_typeof(p -> 'text') = 'string' and length(p ->> 'text') <= 300, false) else not (p ? 'text') end
$$;

create or replace function public.tg_print_template_valid() returns trigger
language plpgsql set search_path = public as $$
declare e text;
begin
  -- نسخة احتياطية من قبل 0088: من غير العمودين
  new.mode := coalesce(new.mode, 'flow');
  new.layout := coalesce(new.layout, '{}'::jsonb);
  if tg_op = 'UPDATE' and (new.doc, new.mode, new.blocks, new.layout) is not distinct from (old.doc, old.mode, old.blocks, old.layout) then return new; end if;
  if octet_length(new.blocks::text) > 68000 then raise exception 'E_TEMPLATE' using detail = 'size'; end if;
  -- الاسترجاع: الخانات القديمة زي ما هي، والـ layout بيتفحص
  e := public.print_template_error(new.doc, new.mode, case when public.restoring() and new.mode = 'flow' then '[]'::jsonb else new.blocks end, new.layout);
  if e is not null then raise exception 'E_TEMPLATE' using detail = e; end if;
  return new;
end $$;
create trigger valid_template before insert or update on public.print_templates for each row execute function public.tg_print_template_valid();

do $$
declare f text;
begin
  foreach f in array array['print_free_fields(text)', 'print_flow_blocks(text)', 'print_only_keys(jsonb, text[])', 'print_int(jsonb, numeric, numeric)', 'print_tenths(jsonb)', 'print_paper(jsonb)',
                           'print_text_ok(jsonb)', 'print_template_error(text, text, jsonb, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.tg_print_template_valid() from public, anon, authenticated;
$m0088$;
  insert into public.app_migrations(version, how) values ('0088_print_layout.sql', 'applied');
  raise notice 'applied %', '0088_print_layout.sql';
end $run$;
commit;

-- ============================== 0089_print_background.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0089_print_background.sql') then return; end if;
  execute $m0089$
-- 0089: (50.3) صور خلفية القوالب: مكان خاص لكل محل، والرفع بصلاحية قوالب الطباعة (0083)، والقراية لأي حد في المحل بيطبع.
-- layout.bg بقى كائن: {file, stock, w, h}: اسم الملف، وطريقة الورق (preprinted: البيانات بس، blank: الصورة والبيانات)، ومقاس الصورة بالبكسل.
-- وإزاحة الطابعة يمين وشمال وفوق وتحت بالمللي (فاضي = صفر).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('print-backgrounds', 'print-backgrounds', false, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do nothing;
create policy print_backgrounds_read on storage.objects for select to authenticated
  using (bucket_id = 'print-backgrounds' and (storage.foldername(name))[1] = (select public.current_shop_id())::text);
-- من غير تعديل ولا حذف: كل صورة ملف جديد (القوالب القديمة بتفضل بصورتها)
create policy print_backgrounds_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'print-backgrounds'
    and name ~ ('^' || (select public.current_shop_id())::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$')
    and ((select public.current_app_role()) = 'owner' or ((select public.current_app_role()) = 'reception' and (select public.has_perm('print_templates', 'edit')))));

alter table public.printers add column offset_x numeric(4,1) check (offset_x between -10 and 10);
alter table public.printers add column offset_y numeric(4,1) check (offset_y between -10 and 10);

create or replace function public.print_bg_ok(p jsonb) returns boolean
language sql immutable as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(public.print_only_keys(p, array['file', 'stock', 'w', 'h'])
    and jsonb_typeof(p -> 'file') = 'string' and p ->> 'file' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$'
    and jsonb_typeof(p -> 'stock') = 'string' and p ->> 'stock' in ('preprinted', 'blank')
    and public.print_int(p -> 'w', 1, 10000) and public.print_int(p -> 'h', 1, 10000), false) else false end
$$;
revoke execute on function public.print_bg_ok(jsonb) from public, anon;
grant execute on function public.print_bg_ok(jsonb) to authenticated;

-- print_template_error: (src: 0088_print_layout.sql) + شكل الخلفية ونسبتها
create or replace function public.print_template_error(p_doc text, p_mode text, p_blocks jsonb, p_layout jsonb) returns text
language plpgsql immutable as $$
declare
  b jsonb; k text; seen text[] := '{}'; size integer[]; free text[]; flow text[]; l numeric; t numeric; w numeric; h numeric;
begin
  if p_doc is null or not (p_doc = any (array['receipt', 'receipt-a4', 'invoice', 'statement', 'voucher', 'sale', 'barcode', 'sticker', 'label'])) then return 'doc'; end if;
  if p_mode is null or p_mode not in ('flow', 'free') then return 'mode'; end if;
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'array' or p_layout is null or jsonb_typeof(p_layout) <> 'object' then return 'type'; end if;
  if octet_length(p_blocks::text) > 68000 or octet_length(p_layout::text) > 68000 then return 'size'; end if;
  if not public.print_only_keys(p_layout, array['lang', 'paper', 'bg', 'fields']) then return 'key'; end if;
  if p_layout ? 'lang' and not coalesce(jsonb_typeof(p_layout -> 'lang') = 'string' and p_layout ->> 'lang' in ('app', 'ar', 'en'), false) then return 'lang'; end if;
  if p_layout ? 'bg' and jsonb_typeof(p_layout -> 'bg') <> 'null' and not public.print_bg_ok(p_layout -> 'bg') then return 'bg'; end if;
  if p_layout ? 'paper' then
    size := public.print_paper(p_layout -> 'paper');
    if size is null then return 'paper'; end if;
  end if;
  -- الصورة بعرض الورقة: طولها = طول الورقة بسماح نص مللي
  if jsonb_typeof(p_layout -> 'bg') = 'object' and not coalesce(size[2] is not null
     and 2 * abs(size[1] * (p_layout #>> '{bg,h}')::numeric - size[2] * (p_layout #>> '{bg,w}')::numeric) <= (p_layout #>> '{bg,w}')::numeric, false) then return 'bgsize'; end if;

  if p_mode = 'flow' then
    if p_layout ? 'fields' then return 'key'; end if;
    if jsonb_array_length(p_blocks) > 60 then return 'count'; end if;
    flow := public.print_flow_blocks(p_doc);
    for b in select x from jsonb_array_elements(p_blocks) x loop
      if jsonb_typeof(b) <> 'object' then return 'type'; end if;
      if not public.print_only_keys(b, array['key', 'show', 'size', 'align', 'bold', 'text', 'font', 'pt']) then return 'key'; end if;
      k := b ->> 'key';
      if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (flow)) then return 'field'; end if;
      if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
      seen := seen || k;
      if jsonb_typeof(b -> 'show') is distinct from 'boolean' or jsonb_typeof(b -> 'bold') is distinct from 'boolean'
         or not coalesce(b ->> 'size' in ('sm', 'md', 'lg') and b ->> 'align' in ('start', 'center', 'end'), false) then return 'value'; end if;
      if b ? 'font' and not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
      if b ? 'pt' and not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
      if not public.print_text_ok(b) then return 'text'; end if;
    end loop;
    return null;
  end if;

  free := public.print_free_fields(p_doc);
  if cardinality(free) = 0 then return 'mode'; end if;
  if jsonb_array_length(p_blocks) > 0 then return 'key'; end if;
  if size is null or size[2] is null then return 'paper'; end if;
  if jsonb_typeof(p_layout -> 'fields') is distinct from 'array' then return 'type'; end if;
  if jsonb_array_length(p_layout -> 'fields') not between 1 and 60 then return 'count'; end if;
  for b in select x from jsonb_array_elements(p_layout -> 'fields') x loop
    if jsonb_typeof(b) <> 'object' then return 'type'; end if;
    if not public.print_only_keys(b, array['key', 'x', 'y', 'w', 'h', 'font', 'pt', 'align', 'bold', 'text']) then return 'key'; end if;
    k := b ->> 'key';
    if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (free)) then return 'field'; end if;
    if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
    seen := seen || k;
    if jsonb_typeof(b -> 'bold') is distinct from 'boolean' or not coalesce(b ->> 'align' in ('start', 'center', 'end'), false) then return 'value'; end if;
    if not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
    if not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
    l := public.print_tenths(b -> 'x'); t := public.print_tenths(b -> 'y'); w := public.print_tenths(b -> 'w'); h := public.print_tenths(b -> 'h');
    if l is null or t is null or w is null or h is null then return 'number'; end if;
    if l < 0 or t < 0 or w < 10 or h < 10 or l + w > size[1] * 10 or t + h > size[2] * 10 then return 'bounds'; end if;
    if not public.print_text_ok(b) then return 'text'; end if;
  end loop;
  return null;
end $$;
$m0089$;
  insert into public.app_migrations(version, how) values ('0089_print_background.sql', 'applied');
  raise notice 'applied %', '0089_print_background.sql';
end $run$;
commit;

-- ============================== 0090_print_versions.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0090_print_versions.sql') then return; end if;
  execute $m0090$
-- 0090: (50.4) نسخ القالب الثابتة: كل حفظ للقالب = نسخة ما بتتعدلش، وكل مستند ليه رقم (فاتورة صيانة، وبيع، وسند) بيتربط أول طباعة
-- بنسخة القالب وبيانات المحل وقتها (الاسم والعنوان واللوجو)، وإعادة الطباعة بنفسها. الستيكر والليبل مش وثايق.
-- بيانات المحل واللوجو كل واحد متخزن مرة واحدة لكل شكل، والوثايق بتشاور عليهم.
create table public.print_template_versions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  template_id uuid not null references public.print_templates(id),
  version integer not null check (version > 0),
  mode text not null,
  blocks jsonb not null,
  layout jsonb not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (template_id, version)
);
create table public.print_identities (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  hash text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (shop_id, hash)
);
create table public.print_documents (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id),
  doc text not null check (doc in ('invoice', 'sale', 'voucher')),
  -- فاتورة الصيانة: repair_invoices، والبيع والسند: القيد
  ref_id uuid not null,
  -- null = القالب الافتراضي (مفيش قالب محفوظ وقت أول طباعة)
  version_id uuid references public.print_template_versions(id),
  identity_id uuid not null references public.print_identities(id),
  -- اللوجو لوحده: تغيير العنوان ما يكررهوش
  logo_id uuid references public.print_identities(id),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (shop_id, doc, ref_id)
);
do $$
declare x text;
begin
  foreach x in array array['print_template_versions', 'print_identities', 'print_documents'] loop
    execute format('alter table public.%I enable row level security', x);
    -- القراية من print_document بس
    execute format('revoke all on public.%I from public, anon, authenticated', x);
    execute format('create trigger ledger_immutable before update or delete on public.%I for each row execute function public.tg_ledger_immutable()', x);
    execute format('create trigger a_force_shop_id before insert on public.%I for each row execute function public.tg_force_shop_id()', x);
    execute format('create trigger ledger_no_truncate before truncate on public.%I for each statement execute function public.tg_ledger_immutable()', x);
  end loop;
end $$;

-- نسخة احتياطية متلاعب فيها: الصف لازم يشاور على حاجات نفس المحل، والقالب واللوجو بنفس فحصهم
create or replace function public.tg_print_frozen_valid() returns trigger
language plpgsql security definer set search_path = public as $$
declare dc text; e text;
begin
  if tg_table_name = 'print_template_versions' then
    select t.doc into dc from public.print_templates t where t.id = new.template_id and t.shop_id = new.shop_id;
    if dc is null then raise exception 'E_BAD_INPUT'; end if;
    if octet_length(new.blocks::text) > 68000 then raise exception 'E_TEMPLATE'; end if;
    e := public.print_template_error(dc, new.mode, case when new.mode = 'flow' then '[]'::jsonb else new.blocks end, new.layout);
    if e is not null then raise exception 'E_TEMPLATE' using detail = e; end if;
  elsif tg_table_name = 'print_identities' then
    if octet_length(new.data::text) > 1300000
       or exists (select 1 from jsonb_each_text(new.data) x where x.key in ('logo_color', 'logo_thermal') and x.value is not null and x.value !~ '^data:image/png;base64,[A-Za-z0-9+/=]*$')
       then raise exception 'E_BAD_INPUT'; end if;
    new.hash := encode(sha256(convert_to(new.data::text, 'UTF8')), 'hex');
  elsif exists (select 1 from public.print_template_versions v where v.id = new.version_id and v.shop_id <> new.shop_id)
     or exists (select 1 from public.print_identities i where i.id in (new.identity_id, new.logo_id) and i.shop_id <> new.shop_id) then
    raise exception 'E_BAD_INPUT';
  end if;
  return new;
end $$;
create trigger b_valid before insert on public.print_template_versions for each row execute function public.tg_print_frozen_valid();
create trigger b_valid before insert on public.print_identities for each row execute function public.tg_print_frozen_valid();
create trigger b_valid before insert on public.print_documents for each row execute function public.tg_print_frozen_valid();

-- نسخة للمحتوى الحالي: آخر نسخة لو نفس المحتوى، وإلا نسخة جديدة
create or replace function public.print_template_version(p_template uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t public.print_templates; v public.print_template_versions; r uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('print_template:' || p_template, 0));
  select * into t from public.print_templates where id = p_template;
  if not found then return null; end if;
  select * into v from public.print_template_versions where template_id = t.id order by version desc limit 1;
  if v.id is not null and (v.mode, v.blocks, v.layout) is not distinct from (t.mode, t.blocks, t.layout) then return v.id; end if;
  insert into public.print_template_versions(shop_id, template_id, version, mode, blocks, layout, created_by)
  values (t.shop_id, t.id, coalesce(v.version, 0) + 1, t.mode, t.blocks, t.layout, (select p.id from public.profiles p where p.id = auth.uid())) returning id into r;
  return r;
end $$;
create or replace function public.tg_print_template_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- الاسترجاع: النسخ راجعة بنفسها (ولو نسخة قديمة من غيرها، بتتعمل أول طباعة)
  if not public.restoring() then perform public.print_template_version(new.id); end if;
  return null;
end $$;
create trigger zz_version after insert or update of mode, blocks, layout on public.print_templates for each row execute function public.tg_print_template_version();
-- القوالب الموجودة: نسخة أولى
select set_config('warsha.system', 'on', true);
select public.print_template_version(id) from public.print_templates;
select set_config('warsha.system', 'off', true);

-- بيانات ثابتة مرة واحدة لكل شكل
create or replace function public.print_identity(p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); h text := encode(sha256(convert_to(p_data::text, 'UTF8')), 'hex');
begin
  insert into public.print_identities(shop_id, hash, data) values (s, h, p_data) on conflict (shop_id, hash) do nothing;
  return (select id from public.print_identities where shop_id = s and hash = h);
end $$;

-- شكل المستند: أول مرة بيتجمّد (نسخة القالب وبيانات المحل)، وبعدها نفسه دايمًا
create or replace function public.print_document(p_doc text, p_ref uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id(); br uuid; iv public.repair_invoices; e public.journal_entries;
  pd public.print_documents; v public.print_template_versions; tpl uuid; ident jsonb; logo jsonb;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  -- نفس صلاحية المستند نفسه
  if p_doc = 'invoice' then
    select * into iv from public.repair_invoices where id = p_ref and shop_id = s;
    if not found then raise exception 'E_NOT_FOUND'; end if;
    perform public.device_require(iv.device_id, 'amounts');
    br := iv.branch_id;
  elsif p_doc in ('sale', 'voucher') then
    select * into e from public.journal_entries where id = p_ref and shop_id = s
      and case when p_doc = 'sale' then source_type = 'sale' else source_type in ('payment', 'capital', 'expense', 'supplier_payment', 'salary_payment', 'advance', 'drawing') end;
    if not found then raise exception 'E_NOT_FOUND'; end if;
    if public.current_app_role() <> 'owner' and not (public.can_branch(e.branch_id)
       and (public.has_perm('finance', 'view') or (p_doc = 'sale' and public.has_perm('sales', 'add')))) then raise exception 'E_FORBIDDEN'; end if;
    if p_doc = 'voucher' and public.private_level() < public.private_entry(e.id) then raise exception 'E_FORBIDDEN'; end if;
    br := e.branch_id;
  else
    raise exception 'E_BAD_INPUT';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('print_document:' || s || ':' || p_doc || ':' || p_ref, 0));
  select * into pd from public.print_documents where shop_id = s and doc = p_doc and ref_id = p_ref;
  if pd.id is null then
    -- قالب الفرع يكسب قالب المحل
    select t.id into tpl from public.print_templates t where t.shop_id = s and t.doc = p_doc and t.is_default and t.deleted_at is null
      and (t.branch_id = br or t.branch_id is null) order by t.branch_id nulls last limit 1;
    select jsonb_build_object('name', sh.name, 'phone', coalesce(nullif(b.phone, ''), sh.phone), 'address', coalesce(nullif(b.address, ''), sh.address),
        'terms', sh.receipt_terms, 'currency', sh.currency, 'name_en', g.name_en, 'tagline', g.tagline, 'phones', coalesce(to_jsonb(g.phones), '[]'::jsonb), 'whatsapp', g.whatsapp,
        'socials', coalesce(g.socials, '{}'::jsonb), 'show_powered_by', coalesce(g.show_powered_by, false), 'vat_no', nullif(trim(sh.extras -> 'vat' ->> 'reg_no'), '')),
      case when g.logo_color is not null or g.logo_thermal is not null then jsonb_build_object('logo_color', g.logo_color, 'logo_thermal', g.logo_thermal) end into ident, logo
      from public.shops sh left join public.branches b on b.id = br and (select count(*) from public.branches z where z.shop_id = s and z.deleted_at is null) > 1
      left join public.shop_branding g on g.shop_id = sh.id and g.deleted_at is null where sh.id = s;
    insert into public.print_documents(shop_id, doc, ref_id, version_id, identity_id, logo_id, created_by)
    values (s, p_doc, p_ref, case when tpl is not null then public.print_template_version(tpl) end, public.print_identity(ident), case when logo is not null then public.print_identity(logo) end, auth.uid()) returning * into pd;
  end if;
  select * into v from public.print_template_versions where id = pd.version_id and shop_id = s;
  return jsonb_build_object('id', pd.id, 'first_printed_at', pd.created_at, 'shop', jsonb_build_object('logo_color', null, 'logo_thermal', null)
      || (select i.data from public.print_identities i where i.id = pd.identity_id and i.shop_id = s) || coalesce((select i.data from public.print_identities i where i.id = pd.logo_id and i.shop_id = s), '{}'::jsonb),
    'template', case when v.id is not null then jsonb_build_object('version', v.version, 'mode', v.mode, 'blocks', v.blocks, 'layout', v.layout) end);
end $$;
revoke execute on function public.print_template_version(uuid), public.tg_print_template_version(), public.tg_print_frozen_valid(), public.print_identity(jsonb) from public, anon, authenticated;
revoke execute on function public.print_document(text, uuid) from public, anon;
grant execute on function public.print_document(text, uuid) to authenticated;

-- backup_snapshot: (src: 0081_repair_invoice.sql) + النسخ والوثايق
create or replace function public.backup_snapshot(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb := jsonb_build_object('format', 'warsha-backup', 'version', 1, 'generated_at', now(), 'shop_id', p_shop);
  t text;
  rows jsonb;
begin
  foreach t in array array['shops', 'branches', 'staff_branches', 'attendance', 'shop_branding', 'profiles', 'customers', 'devices', 'device_costs', 'status_log', 'device_notes', 'device_photos', 'device_checks',
                           'quote_decisions', 'message_templates', 'message_log', 'accounts', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'payments', 'drawer_closings',
                           'suppliers', 'categories', 'items', 'purchase_orders', 'purchase_order_lines', 'stock_counts', 'stock_count_lines', 'stock_moves', 'uncosted_sales', 'payment_plans', 'plan_installments', 'branch_goals', 'printers', 'print_templates', 'print_template_versions', 'print_identities', 'print_documents', 'check_templates', 'used_devices', 'commission_rules', 'purchases', 'labor_rates', 'specialties', 'staff_specialties', 'routes', 'repair_steps',
                           'repair_videos', 'device_ratings', 'issue_presets', 'partners', 'profit_distributions', 'party_links', 'shop_lists', 'audit_log'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.shop_id = $1', t) into rows using p_shop;
    res := res || jsonb_build_object(t, rows);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('device_id', device_id, 'kind', kind, 'erased_at', erased_at)), '[]'::jsonb)
    into rows from public.device_passcodes where shop_id = p_shop;
  return res || jsonb_build_object('device_passcodes', rows);
end $$;

-- restore_backup: (src: 0081_repair_invoice.sql) + النسخ والوثايق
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
                       'quote_decisions', 'repair_steps', 'repair_videos', 'device_ratings', 'journal_entries', 'journal_lines', 'repair_invoices', 'sale_lines', 'cheques', 'profit_distributions', 'payments',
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
     or exists (select 1 from public.stock_moves where shop_id = s)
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
$m0090$;
  insert into public.app_migrations(version, how) values ('0090_print_versions.sql', 'applied');
  raise notice 'applied %', '0090_print_versions.sql';
end $run$;
commit;

-- ============================== 0091_print_sticker.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0091_print_sticker.sql') then return; end if;
  execute $m0091$
-- 0091: (50.8) الستيكر في المصمم: فلوس الجهاز (التكلفة والمقدم والباقي) حقول في الستيكر زي الموجود،
-- وأي حقل حر ممكن يتكتب قبله اسمه (cap: "العميل: أحمد") عشان الورق الفاضي.

-- print_free_fields: (src: 0088_print_layout.sql) + price وpaid وremaining للستيكر
create or replace function public.print_free_fields(p_doc text) returns text[]
language sql immutable as $$
  select case
    when p_doc = 'sticker' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode', 'price', 'paid', 'remaining']
    when p_doc = 'label' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode']
    when p_doc = 'receipt-a4' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode', 'price', 'paid', 'remaining']
    when p_doc = 'invoice' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'orderNo', 'date', 'customer', 'phone', 'device', 'imei', 'issue', 'warranty', 'terms', 'qr', 'barcode', 'price', 'paid', 'remaining', 'parts']
    when p_doc = 'sale' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'entryNo', 'date', 'customer', 'phone', 'lines', 'price', 'paid', 'remaining', 'terms', 'barcode']
    when p_doc = 'voucher' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'entryNo', 'date', 'party', 'amount', 'method', 'memo']
    when p_doc = 'barcode' then array['shopName', 'logo', 'shopPhone', 'shopAddress', 'text', 'itemName', 'code', 'price', 'barcode']
    else '{}'::text[] end
$$;

-- print_template_error: (src: 0089_print_background.sql) + cap اختياري (true/false) في الحقل الحر
create or replace function public.print_template_error(p_doc text, p_mode text, p_blocks jsonb, p_layout jsonb) returns text
language plpgsql immutable as $$
declare
  b jsonb; k text; seen text[] := '{}'; size integer[]; free text[]; flow text[]; l numeric; t numeric; w numeric; h numeric;
begin
  if p_doc is null or not (p_doc = any (array['receipt', 'receipt-a4', 'invoice', 'statement', 'voucher', 'sale', 'barcode', 'sticker', 'label'])) then return 'doc'; end if;
  if p_mode is null or p_mode not in ('flow', 'free') then return 'mode'; end if;
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'array' or p_layout is null or jsonb_typeof(p_layout) <> 'object' then return 'type'; end if;
  if octet_length(p_blocks::text) > 68000 or octet_length(p_layout::text) > 68000 then return 'size'; end if;
  if not public.print_only_keys(p_layout, array['lang', 'paper', 'bg', 'fields']) then return 'key'; end if;
  if p_layout ? 'lang' and not coalesce(jsonb_typeof(p_layout -> 'lang') = 'string' and p_layout ->> 'lang' in ('app', 'ar', 'en'), false) then return 'lang'; end if;
  if p_layout ? 'bg' and jsonb_typeof(p_layout -> 'bg') <> 'null' and not public.print_bg_ok(p_layout -> 'bg') then return 'bg'; end if;
  if p_layout ? 'paper' then
    size := public.print_paper(p_layout -> 'paper');
    if size is null then return 'paper'; end if;
  end if;
  -- الصورة بعرض الورقة: طولها = طول الورقة بسماح نص مللي
  if jsonb_typeof(p_layout -> 'bg') = 'object' and not coalesce(size[2] is not null
     and 2 * abs(size[1] * (p_layout #>> '{bg,h}')::numeric - size[2] * (p_layout #>> '{bg,w}')::numeric) <= (p_layout #>> '{bg,w}')::numeric, false) then return 'bgsize'; end if;

  if p_mode = 'flow' then
    if p_layout ? 'fields' then return 'key'; end if;
    if jsonb_array_length(p_blocks) > 60 then return 'count'; end if;
    flow := public.print_flow_blocks(p_doc);
    for b in select x from jsonb_array_elements(p_blocks) x loop
      if jsonb_typeof(b) <> 'object' then return 'type'; end if;
      if not public.print_only_keys(b, array['key', 'show', 'size', 'align', 'bold', 'text', 'font', 'pt']) then return 'key'; end if;
      k := b ->> 'key';
      if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (flow)) then return 'field'; end if;
      if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
      seen := seen || k;
      if jsonb_typeof(b -> 'show') is distinct from 'boolean' or jsonb_typeof(b -> 'bold') is distinct from 'boolean'
         or not coalesce(b ->> 'size' in ('sm', 'md', 'lg') and b ->> 'align' in ('start', 'center', 'end'), false) then return 'value'; end if;
      if b ? 'font' and not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
      if b ? 'pt' and not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
      if not public.print_text_ok(b) then return 'text'; end if;
    end loop;
    return null;
  end if;

  free := public.print_free_fields(p_doc);
  if cardinality(free) = 0 then return 'mode'; end if;
  if jsonb_array_length(p_blocks) > 0 then return 'key'; end if;
  if size is null or size[2] is null then return 'paper'; end if;
  if jsonb_typeof(p_layout -> 'fields') is distinct from 'array' then return 'type'; end if;
  if jsonb_array_length(p_layout -> 'fields') not between 1 and 60 then return 'count'; end if;
  for b in select x from jsonb_array_elements(p_layout -> 'fields') x loop
    if jsonb_typeof(b) <> 'object' then return 'type'; end if;
    if not public.print_only_keys(b, array['key', 'x', 'y', 'w', 'h', 'font', 'pt', 'align', 'bold', 'text', 'cap']) then return 'key'; end if;
    k := b ->> 'key';
    if jsonb_typeof(b -> 'key') is distinct from 'string' or not (k = any (free)) then return 'field'; end if;
    if k <> 'text' and k = any (seen) then return 'duplicate'; end if;
    seen := seen || k;
    if jsonb_typeof(b -> 'bold') is distinct from 'boolean' or not coalesce(b ->> 'align' in ('start', 'center', 'end'), false)
       or (b ? 'cap' and jsonb_typeof(b -> 'cap') is distinct from 'boolean') then return 'value'; end if;
    if not coalesce(b ->> 'font' in ('sans', 'mono', 'system'), false) then return 'font'; end if;
    if not public.print_int(b -> 'pt', 5, 72) then return 'pt'; end if;
    l := public.print_tenths(b -> 'x'); t := public.print_tenths(b -> 'y'); w := public.print_tenths(b -> 'w'); h := public.print_tenths(b -> 'h');
    if l is null or t is null or w is null or h is null then return 'number'; end if;
    if l < 0 or t < 0 or w < 10 or h < 10 or l + w > size[1] * 10 or t + h > size[2] * 10 then return 'bounds'; end if;
    if not public.print_text_ok(b) then return 'text'; end if;
  end loop;
  return null;
end $$;
$m0091$;
  insert into public.app_migrations(version, how) values ('0091_print_sticker.sql', 'applied');
  raise notice 'applied %', '0091_print_sticker.sql';
end $run$;
commit;

-- ============================== 0092_customer_debt.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0092_customer_debt.sql') then return; end if;
  execute $m0092$
-- 0092: العميل عليه كام: تنبيه في الاستلام وفي ملف العميل (داخلي بس، مش في صفحة التتبع العامة).
-- رقم واحد من القيود: رصيد حساب الذمم (receivable) للعميل، نفس party_balances وكشف الحساب بالظبط (مكان واحد للحساب).
-- للاستقبال وصاحب المحل بس (grant_require: الفني ممنوع)، ومن غير صلاحية "الوضع المالي":
-- بيرجع رقم العميل ده بس، مش أي حاجة تانية من المالية. الموظف فرعه بس (قرار 2026-11-24، زي party_balances).
-- عليه رصيد ليه (دفع زيادة) = صفر، مش بالسالب.

create or replace function public.customer_debt(p_customer uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); br uuid := public.party_branch(); v bigint;
begin
  perform public.grant_require('customers', 'view');
  select coalesce(sum(case when public.account_sign(a.type) = 1 then l.debit - l.credit else l.credit - l.debit end), 0)::bigint into v
  from public.journal_lines l
  join public.accounts a on a.id = l.account_id
  join public.journal_entries e on e.id = l.entry_id
  where l.shop_id = s and l.party_id = p_customer and a.kind = 'receivable' and (br is null or e.branch_id = br);
  return greatest(v, 0);
end $$;

revoke execute on function public.customer_debt(uuid) from public, anon;
grant execute on function public.customer_debt(uuid) to authenticated;
$m0092$;
  insert into public.app_migrations(version, how) values ('0092_customer_debt.sql', 'applied');
  raise notice 'applied %', '0092_customer_debt.sql';
end $run$;
commit;

-- ============================== 0093_customer_money.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0093_customer_money.sql') then return; end if;
  execute $m0093$
-- 0093: رصيد العميل متقسّم (قرار صاحب المشروع 22 ديسمبر 2026، البند 4 من الخطوة 2):
--   دين فعلي (debt) + عربون على أجهزة لسه ما اتسلمتش (deposits) + رصيد ليه فعلًا (credit). ومفيش رقم بالسالب.
-- قراءة بس: مفيش أي تعديل في الجداول ولا في شكل القيد ولا في قواعد المحاسبة.
-- ليه: الذمم بتاخد تكلفة الجهاز وقت التسليم بس، فقبل التسليم العربون بيخلي رصيد الذمم بالسالب، وده مش "رصيد للعميل".
-- الجهاز "مفتوح" لو لسه ما اتسلمش (delivered_at فاضي)، ومش ممسوح، ومالوش قيد تسليم مش ملغي. أي حركة ذمم مربوطة بجهاز مفتوح
-- (دفعة، أو إلغاؤها بقيد عكسي بنفس device_id) بتتحسب عربون، والباقي (أجهزة اتسلمت، وبيع آجل، ودفعات على الحساب) دين أو رصيد.
-- الصلاحيات زي customer_debt (0092): الاستقبال وصاحب المحل (الفني ممنوع)، والموظف فرعه بس، ومحل تاني ما يشوفش حاجة.
-- قايمة كل العملاء (من غير p_customer) محتاجة كمان صلاحية المالية، زي party_balances.
-- الموظف اللي شايف فرعه بس: "الرصيد له" بيبان صفر (زي 0092)، لأن تسليم الجهاز ممكن يكون اتقيد في فرع تاني.

create or replace function public.customer_money(p_customer uuid default null)
returns table (customer_id uuid, debt bigint, deposits bigint, credit bigint)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.current_shop_id(); br uuid := public.party_branch();
begin
  perform public.grant_require('customers', 'view');
  if p_customer is null then perform public.grant_require('finance', 'view'); end if;
  return query
  with ar as (
    select l.party_id as cid,
           case when public.account_sign(a.type) = 1 then l.debit - l.credit else l.credit - l.debit end as amt,
           e.device_id
    from public.journal_lines l
    join public.accounts a on a.id = l.account_id
    join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and a.kind = 'receivable' and l.party_type = 'customer'
      and (p_customer is null or l.party_id = p_customer)
      and (br is null or e.branch_id = br)
  ), tagged as (
    select ar.cid, ar.amt,
           (ar.device_id is not null
            and exists (select 1 from public.devices dv where dv.id = ar.device_id and dv.delivered_at is null and dv.deleted_at is null)
            and not exists (
              select 1 from public.journal_entries d
              where d.shop_id = s and d.source_type = 'delivery' and d.source_id = ar.device_id
                and not exists (select 1 from public.journal_entries r where r.reverses_id = d.id))) as is_open
    from ar
  ), sums as (
    select t.cid,
           coalesce(sum(t.amt) filter (where t.is_open), 0) as open_bal,
           coalesce(sum(t.amt) filter (where not t.is_open), 0) as rest
    from tagged t group by t.cid
  )
  -- العربون = اللي اتدفع على أجهزة مفتوحة. لو رصيدها موجب (مش متوقع) بيتحسب دين عادي، عشان ما يختفيش
  select x.cid,
         greatest(x.rest + greatest(x.open_bal, 0), 0)::bigint,
         greatest(-x.open_bal, 0)::bigint,
         case when br is null then greatest(-(x.rest + greatest(x.open_bal, 0)), 0) else 0 end::bigint
  from sums x
  where x.rest <> 0 or x.open_bal <> 0;
end $$;

revoke execute on function public.customer_money(uuid) from public, anon;
grant execute on function public.customer_money(uuid) to authenticated;
$m0093$;
  insert into public.app_migrations(version, how) values ('0093_customer_money.sql', 'applied');
  raise notice 'applied %', '0093_customer_money.sql';
end $run$;
commit;

-- ============================== 0094_pickup_date.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0094_pickup_date.sql') then return; end if;
  execute $m0094$
-- 0094: ميعاد الاستلام المتوقع (قرار صاحب المشروع 23 ديسمبر 2026، بعد الخطوة 3).
-- تاريخ بس (من غير ساعة) بيتكتب في الاستلام أو بعد الفحص، وبيتطبع على إيصال الاستلام. فاضي = "يُحدد بعد الفحص".
-- عمود عادي في devices: نفس سياسات الجدول (عزل المحل والفرع وصلاحية الأجهزة)، ومفيش فلوس ولا قيود.

alter table public.devices add column if not exists pickup_on date;
$m0094$;
  insert into public.app_migrations(version, how) values ('0094_pickup_date.sql', 'applied');
  raise notice 'applied %', '0094_pickup_date.sql';
end $run$;
commit;

-- ============================== 0095_drawer_nonnegative.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0095_drawer_nonnegative.sql') then return; end if;
  execute $m0095$
-- 0095: الخزنة عمرها ما تبقى بالسالب (الخطوة 4 من ملف التعليمات، 22 ديسمبر 2026).
-- 1) أي سطر بيطلّع فلوس من خزنة (kind = 'cash': كاش أو أي طريقة دفع) ويخليها بالسالب بيترفض من القاعدة نفسها،
--    مهما كانت العملية: مصروف، تحويل، سحب، مرتب، سلفة، مورد، مرتجع، إلغاء دفعة بقيد عكسي، تعديل قيد.
--    الرسالة: E_DRAWER_NEGATIVE:<المتاح قبل العملية بالقروش>:<كود الخزنة>:<طريقة الدفع>:<اسمها>
-- 2) تقفيل خزنة رصيدها المحسوب بالسالب (بيانات قديمة من قبل الملف ده) ممنوع: E_DRAWER_CLOSE_NEGATIVE بنفس الشكل.
-- ما اتغيّرش: شكل القيد، والجداول، والتقارير اليومية. الاسترجاع (warsha.restore) بيدخّل القيود زي ما هي.
-- السباق: السطر بيقفل صف الخزنة لحد آخر الـ transaction، فصرفين في نفس اللحظة: التاني بيستنى ويشوف الأول.

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash' for update;
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal < 0 then
    raise exception 'E_DRAWER_NEGATIVE:%:%:%:%', bal + new.credit - new.debit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;
revoke execute on function public.tg_cash_nonnegative() from public, anon, authenticated;

drop trigger if exists zz_cash_nonnegative on public.journal_lines;
create trigger zz_cash_nonnegative after insert on public.journal_lines
  for each row when (new.credit > 0) execute function public.tg_cash_nonnegative();

create or replace function public.close_drawer(p_id uuid, p_cashbox uuid, p_counted bigint, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  exp bigint;
  d bigint;
  e uuid;
  r public.drawer_closings;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into r from public.drawer_closings where id = p_id and shop_id = public.current_shop_id();
  if found then return jsonb_build_object('expected', r.expected, 'counted', r.counted, 'diff', r.diff); end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- ما يحصلش تقفيلين في نفس اللحظة
  exp := public.ledger_balance(cb.id);
  -- 0095: رصيد محسوب بالسالب = قيود غلط؛ لازم تتصلح قبل التقفيل
  if exp < 0 then
    raise exception 'E_DRAWER_CLOSE_NEGATIVE:%:%:%:%', exp, coalesce(cb.code, ''), coalesce(cb.method, ''), coalesce(cb.name, '');
  end if;
  d := p_counted - exp;
  if d < 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('shortage'), -d, 0), public.ledger_line(cb.id, 0, -d)), null, p_id);
  elsif d > 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, d, 0), public.ledger_line(public.ledger_acc('overage'), 0, d)), null, p_id);
  end if;
  insert into public.drawer_closings(id, shop_id, cashbox_id, expected, counted, diff, entry_id, note, closed_by)
  values (p_id, cb.shop_id, cb.id, exp, p_counted, d, e, nullif(trim(p_note), ''), auth.uid());
  return jsonb_build_object('expected', exp, 'counted', p_counted, 'diff', d);
end $$;

-- transfer_cash: (src: 0038_roles_grant.sql) من غير فحص E_INSUFFICIENT العام: التريجر فوق بيرفض برسالة فيها اسم الخزنة والمتاح
create or replace function public.transfer_cash(p_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.accounts; b public.accounts; e uuid;
begin
  perform public.grant_require('cashbox', 'edit');
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  a := public.ledger_cashbox(p_from);
  b := public.ledger_cashbox(p_to);
  if a.id = b.id then raise exception 'E_SAME_CASHBOX'; end if;
  return public.ledger_post('transfer', p_id, p_note, jsonb_build_array(public.ledger_line(b.id, p_amount, 0), public.ledger_line(a.id, 0, p_amount)), null, p_id);
end $$;

-- owner_capital / owner_drawing: (src: 0008_ledger.sql) + السبب مطلوب (قرار صاحب المشروع 23 ديسمبر): من غيره E_REASON_REQUIRED
create or replace function public.owner_capital(p_id uuid, p_cashbox uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts; e uuid;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  if nullif(trim(p_note), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  cb := public.ledger_cashbox(p_cashbox);
  return public.ledger_post('capital', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, p_amount, 0), public.ledger_line(public.ledger_acc('capital'), 0, p_amount)), null, p_id);
end $$;
create or replace function public.owner_drawing(p_id uuid, p_cashbox uuid, p_amount bigint, p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cb public.accounts; e uuid;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  e := public.ledger_idem(p_id);
  if e is not null then return e; end if;
  perform public.ledger_amount(p_amount);
  if nullif(trim(p_note), '') is null then raise exception 'E_REASON_REQUIRED'; end if;
  cb := public.ledger_cashbox(p_cashbox);
  return public.ledger_post('drawing', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('drawings'), p_amount, 0), public.ledger_line(cb.id, 0, p_amount)), null, p_id);
end $$;
$m0095$;
  insert into public.app_migrations(version, how) values ('0095_drawer_nonnegative.sql', 'applied');
  raise notice 'applied %', '0095_drawer_nonnegative.sql';
end $run$;
commit;

-- ============================== 0096_bank_overdraft.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0096_bank_overdraft.sql') then return; end if;
  execute $m0096$
-- 0096: حساب البنك مستثنى من قاعدة "الخزنة ما تبقاش بالسالب" (0095) بطلب صاحب المشروع (23 ديسمبر 2026).
-- البنك ممكن يبقى بالسالب عادي: سحب على المكشوف، أو شيك لمورد اتكتب قبل ما الإيداع يتصرف.
-- القاعدة فاضلة زي ما هي للكاش والمحافظ (فودافون كاش، InstaPay، أي محفظة) لأنها فعليًا ما تبقاش بالسالب،
-- وكمان الكارت (POS) والتقسيط (ما اتطلبش استثناؤهم). البنك = method bank_transfer.
-- تقفيل حساب بنك رصيده بالسالب مسموح كمان (غير كده البنك اللي على المكشوف عمره ما يتقفل).

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash'
    and method is distinct from 'bank_transfer' for update;  -- 0096: البنك يقدر يبقى بالسالب
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal < 0 then
    raise exception 'E_DRAWER_NEGATIVE:%:%:%:%', bal + new.credit - new.debit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;

create or replace function public.close_drawer(p_id uuid, p_cashbox uuid, p_counted bigint, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  exp bigint;
  d bigint;
  e uuid;
  r public.drawer_closings;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into r from public.drawer_closings where id = p_id and shop_id = public.current_shop_id();
  if found then return jsonb_build_object('expected', r.expected, 'counted', r.counted, 'diff', r.diff); end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- ما يحصلش تقفيلين في نفس اللحظة
  exp := public.ledger_balance(cb.id);
  -- 0095: رصيد محسوب بالسالب = قيود غلط؛ لازم تتصلح قبل التقفيل
  if exp < 0 and cb.method is distinct from 'bank_transfer' then  -- 0096: البنك بالسالب بيتقفل عادي
    raise exception 'E_DRAWER_CLOSE_NEGATIVE:%:%:%:%', exp, coalesce(cb.code, ''), coalesce(cb.method, ''), coalesce(cb.name, '');
  end if;
  d := p_counted - exp;
  if d < 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('shortage'), -d, 0), public.ledger_line(cb.id, 0, -d)), null, p_id);
  elsif d > 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, d, 0), public.ledger_line(public.ledger_acc('overage'), 0, d)), null, p_id);
  end if;
  insert into public.drawer_closings(id, shop_id, cashbox_id, expected, counted, diff, entry_id, note, closed_by)
  values (p_id, cb.shop_id, cb.id, exp, p_counted, d, e, nullif(trim(p_note), ''), auth.uid());
  return jsonb_build_object('expected', exp, 'counted', p_counted, 'diff', d);
end $$;
$m0096$;
  insert into public.app_migrations(version, how) values ('0096_bank_overdraft.sql', 'applied');
  raise notice 'applied %', '0096_bank_overdraft.sql';
end $run$;
commit;

-- ============================== 0097_allow_negative.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0097_allow_negative.sql') then return; end if;
  execute $m0097$
-- 0097: "تسمح بالسالب" علامة على الخزنة نفسها (accounts.allow_negative) بدل اسم طريقة الدفع (0096 كان bank_transfer بس).
-- كده خزنة بنك تانية بطريقة دفع مختلفة يقدر صاحب المحل يسمح لها بالسالب من الإعدادات، بدل ما تترفض من غير سبب واضح.
-- * العمود: boolean not null. لو اتساب فاضي في الإدخال (خزنة جديدة، أو استرجاع نسخة قديمة مفيهاش العمود)
--   (أو تعديل بيكتب null زي استرجاع نسخة قديمة فوق صف موجود: بتفضل القيمة القديمة) بيتحدد لوحده: خزنة البنك (bank_transfer) = true، وأي حاجة تانية = false. ولو اتبعت صريح بيفضل زي ما هو.
-- * خزن البنك الموجودة: true (نفس سلوك 0096 بالظبط). الباقي false.
-- * التريجر (0095/0096) وclose_drawer بيقروا العلامة بس.
-- * update_account: باراميتر جديد p_allow_negative (لصاحب المحل بس، وللخزن بس). سجل النشاط شغال على accounts من 0008.

alter table public.accounts add column if not exists allow_negative boolean;
update public.accounts set allow_negative = coalesce(kind = 'cash' and method = 'bank_transfer', false) where allow_negative is null;
alter table public.accounts alter column allow_negative set not null;

create or replace function public.tg_account_allow_negative() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.allow_negative is null then
    -- تعديل من غير العمود (الاسترجاع بيكتب صفوف نسخة قديمة فوق الموجودة): القيمة القديمة تفضل
    new.allow_negative := case when tg_op = 'UPDATE' then old.allow_negative else coalesce(new.kind = 'cash' and new.method = 'bank_transfer', false) end;
  end if;
  return new;
end $$;
revoke execute on function public.tg_account_allow_negative() from public, anon, authenticated;
drop trigger if exists b_account_allow_negative on public.accounts;
create trigger b_account_allow_negative before insert or update on public.accounts for each row execute function public.tg_account_allow_negative();

create or replace function public.tg_cash_nonnegative() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.accounts; bal bigint;
begin
  if coalesce(current_setting('warsha.restore', true), 'off') = 'on' then return null; end if;
  select * into a from public.accounts where id = new.account_id and kind = 'cash'
    and not allow_negative for update;  -- 0097: العلامة على الخزنة نفسها (مش اسم طريقة الدفع)
  if not found then return null; end if;
  select coalesce(sum(debit - credit), 0) into bal from public.journal_lines where account_id = a.id;
  if bal < 0 then
    raise exception 'E_DRAWER_NEGATIVE:%:%:%:%', bal + new.credit - new.debit, coalesce(a.code, ''), coalesce(a.method, ''), coalesce(a.name, '');
  end if;
  return null;
end $$;

create or replace function public.close_drawer(p_id uuid, p_cashbox uuid, p_counted bigint, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cb public.accounts;
  exp bigint;
  d bigint;
  e uuid;
  r public.drawer_closings;
begin
  perform public.ledger_require(array['owner', 'reception']::public.app_role[]);
  select * into r from public.drawer_closings where id = p_id and shop_id = public.current_shop_id();
  if found then return jsonb_build_object('expected', r.expected, 'counted', r.counted, 'diff', r.diff); end if;
  cb := public.ledger_cashbox(p_cashbox);
  if public.current_app_role() <> 'owner' and cb.holder_id is distinct from auth.uid() then raise exception 'E_FORBIDDEN'; end if;
  if p_counted is null or p_counted < 0 or p_counted > 100000000000 then raise exception 'E_BAD_AMOUNT'; end if;
  perform 1 from public.accounts where id = cb.id for update;  -- ما يحصلش تقفيلين في نفس اللحظة
  exp := public.ledger_balance(cb.id);
  -- 0095: رصيد محسوب بالسالب = قيود غلط؛ لازم تتصلح قبل التقفيل
  if exp < 0 and not cb.allow_negative then  -- 0097: الخزنة المسموح لها بالسالب بتتقفل عادي
    raise exception 'E_DRAWER_CLOSE_NEGATIVE:%:%:%:%', exp, coalesce(cb.code, ''), coalesce(cb.method, ''), coalesce(cb.name, '');
  end if;
  d := p_counted - exp;
  if d < 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(public.ledger_acc('shortage'), -d, 0), public.ledger_line(cb.id, 0, -d)), null, p_id);
  elsif d > 0 then
    e := public.ledger_post('drawer_close', p_id, p_note, jsonb_build_array(public.ledger_line(cb.id, d, 0), public.ledger_line(public.ledger_acc('overage'), 0, d)), null, p_id);
  end if;
  insert into public.drawer_closings(id, shop_id, cashbox_id, expected, counted, diff, entry_id, note, closed_by)
  values (p_id, cb.shop_id, cb.id, exp, p_counted, d, e, nullif(trim(p_note), ''), auth.uid());
  return jsonb_build_object('expected', exp, 'counted', p_counted, 'diff', d);
end $$;

-- update_account: (src: 0008_ledger.sql) + p_allow_negative. التوقيع اتغيّر، فالقديمة بتتشال (غير كده تبقى نسختين)
drop function if exists public.update_account(uuid, text, uuid, boolean, boolean);
create or replace function public.update_account(p_id uuid, p_name text default null, p_holder uuid default null, p_active boolean default null, p_clear_holder boolean default false, p_allow_negative boolean default null)
returns void
language plpgsql security definer set search_path = public as $$
declare a public.accounts;
begin
  perform public.ledger_require(array['owner']::public.app_role[]);
  select * into a from public.accounts where id = p_id and shop_id = public.current_shop_id() and deleted_at is null;
  if not found or a.kind not in ('cash', 'expense') then raise exception 'E_BAD_ACCOUNT'; end if;
  if p_holder is not null and not exists (select 1 from public.profiles where id = p_holder and shop_id = a.shop_id and deleted_at is null) then raise exception 'E_NOT_FOUND'; end if;
  if p_active = false and a.kind = 'cash' and public.ledger_balance(a.id) <> 0 then raise exception 'E_CASHBOX_NOT_EMPTY'; end if;
  update public.accounts set
    name = coalesce(nullif(trim(p_name), ''), name),
    holder_id = case when p_clear_holder then null when a.kind = 'cash' then coalesce(p_holder, holder_id) else null end,
    active = coalesce(p_active, active),
    -- 0097: السماح بالسالب للخزن بس (بنك أو سحب على المكشوف)
    allow_negative = case when a.kind = 'cash' then coalesce(p_allow_negative, allow_negative) else allow_negative end
  where id = a.id;
end $$;
revoke execute on function public.update_account(uuid, text, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_account(uuid, text, uuid, boolean, boolean, boolean) to authenticated;
$m0097$;
  insert into public.app_migrations(version, how) values ('0097_allow_negative.sql', 'applied');
  raise notice 'applied %', '0097_allow_negative.sql';
end $run$;
commit;

-- ============================== 0098_print_full_design.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0098_print_full_design.sql') then return; end if;
  execute $m0098$
-- 0098: نوع ورق تالت للتصميم المرفوع: full = «تصميم كامل»: الصورة بتتطبع لوحدها، من غير ولا حقل من التطبيق (ولا اللوجو).
-- preprinted (البيانات بس على ورق مطبوع جاهز) وblank (الصورة وفوقها البيانات) زي ما هم.
-- print_bg_ok: (src: 0089_print_background.sql) + 'full'
create or replace function public.print_bg_ok(p jsonb) returns boolean
language sql immutable as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(public.print_only_keys(p, array['file', 'stock', 'w', 'h'])
    and jsonb_typeof(p -> 'file') = 'string' and p ->> 'file' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg)$'
    and jsonb_typeof(p -> 'stock') = 'string' and p ->> 'stock' in ('preprinted', 'blank', 'full')
    and public.print_int(p -> 'w', 1, 10000) and public.print_int(p -> 'h', 1, 10000), false) else false end
$$;
revoke execute on function public.print_bg_ok(jsonb) from public, anon;
grant execute on function public.print_bg_ok(jsonb) to authenticated;
$m0098$;
  insert into public.app_migrations(version, how) values ('0098_print_full_design.sql', 'applied');
  raise notice 'applied %', '0098_print_full_design.sql';
end $run$;
commit;

-- ============================== 0099_equity_scope.sql ==============================
begin;
do $run$ begin
  if exists (select 1 from public.app_migrations where version = '0099_equity_scope.sql') then return; end if;
  execute $m0099$
-- 0099: «حقوق الملكية» في الوضع المالي للمحل كله، زي المعادلة اللي فوقها.
-- كانت بتتحسب على الفرع المختار، والمعادلة على المحل كله، فالسطر كان بيبقى أحمر في عرض أي فرع لوحده.
-- دالة قراية بس: مفيش جداول ولا بيانات بتتغيّر. باقي أرقام الفرع والمعادلة وفحص التوازن زي ما هم.
-- financial_position: (src: 0087_private_finance.sql) + own_all: حقوق الملكية للمحل كله
create or replace function public.financial_position(p_from timestamptz, p_to timestamptz, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.current_shop_id();
  res jsonb;
  own boolean := public.current_app_role() = 'owner';
  lvl integer := public.private_level(); -- المرتبات ورأس المال
begin
  perform public.grant_require('finance', 'view');
  -- الموظف: فرع واحد من فروعه دايمًا، ومن غير إجماليات المحل كله
  if public.current_app_role() <> 'owner' and (p_branch is null or not public.can_branch(p_branch)) then p_branch := public.op_branch(); end if;
  with bal as (
    select a.id, a.code, a.name, a.type, a.kind, a.method, l.party_type, l.party_id,
           coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a
    -- B: فرع واحد: الخزن بتاعته (كل حركاتها)، وباقي الحسابات من قيود الفرع ده
    left join public.journal_lines l on l.account_id = a.id
      and (p_branch is null or a.kind = 'cash' or exists (select 1 from public.journal_entries be where be.id = l.entry_id and be.branch_id = p_branch))
    where a.shop_id = s and (p_branch is null or a.kind <> 'cash' or a.branch_id = p_branch)
    group by a.id, l.party_type, l.party_id
  ),
  -- المعادلة والتوازن دايمًا للمحل كله (الدفتر واحد)
  bal_all as (
    select a.type, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a left join public.journal_lines l on l.account_id = a.id
    where a.shop_id = s group by a.id, a.type
  ),
  eq_all as (
    select coalesce(sum(b) filter (where type = 'asset'), 0)::bigint as assets,
           coalesce(sum(b) filter (where type = 'liability'), 0)::bigint as liabilities,
           coalesce(sum(b) filter (where type = 'equity'), 0)::bigint as equity,
           (coalesce(sum(b) filter (where type = 'revenue'), 0) - coalesce(sum(b) filter (where type = 'expense'), 0))::bigint as earnings
    from bal_all
  ),
  -- حقوق الملكية للمحل كله ومن أول يوم، زي المعادلة: من غير p_branch
  own_all as (
    select a.code, a.kind, l.party_id, coalesce(sum((l.debit - l.credit) * public.account_sign(a.type)), 0)::bigint as b
    from public.accounts a left join public.journal_lines l on l.account_id = a.id
    where a.shop_id = s group by a.id, l.party_id
  ),
  acc as (select id, code, name, type, kind, method, sum(b)::bigint as b from bal group by id, code, name, type, kind, method),
  per as (
    select coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and (p_branch is null or e.branch_id = p_branch) and lvl >= public.private_account(a.kind, a.code)
  ),
  tot as (
    select coalesce(sum(debit), 0)::bigint as d, coalesce(sum(credit), 0)::bigint as c from public.journal_lines where shop_id = s
  ),
  unb as (
    select count(*)::int as n from (
      select e.id from public.journal_entries e left join public.journal_lines l on l.entry_id = e.id
      where e.shop_id = s group by e.id having coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) or count(l.id) < 2) x
  ),
  parts as (
    select
      coalesce(sum(b) filter (where kind = 'cash'), 0)::bigint as cash,
      coalesce(sum(greatest(b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)::bigint as receivables,
      (coalesce(sum(greatest(b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind in ('receivable', 'advances', 'cheque_in')), 0)
        + coalesce(sum(greatest(-b, 0)) filter (where kind = 'inventory'), 0))::bigint as payables,
      coalesce(sum(greatest(-b, 0)) filter (where kind in ('payable', 'salaries', 'tax', 'cheque_out')), 0)::bigint as payables_debit,
      coalesce(sum(greatest(b, 0)) filter (where kind = 'inventory'), 0)::bigint as inventory,
      coalesce(sum(b) filter (where kind = 'fixed_asset'), 0)::bigint as fixed_assets,
      -- أرباح اتوزعت على الشركاء ولسه ما اتسحبتش (حقوق ملكية، مش دين من بره)
      coalesce(sum(greatest(b, 0)) filter (where kind = 'partner_current'), 0)::bigint as partners_due
    from bal
    where lvl >= 1 or kind not in ('advances', 'salaries')
  ),
  days as (
    select (date_trunc('day', e.occurred_at at time zone 'Africa/Cairo'))::date as day,
           coalesce(sum(case when a.type = 'revenue' then l.credit - l.debit else 0 end), 0)::bigint as revenue,
           coalesce(sum(case when a.type = 'expense' then l.debit - l.credit else 0 end), 0)::bigint as expenses
    from public.journal_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
    where l.shop_id = s and e.occurred_at >= p_from and e.occurred_at < p_to and a.type in ('revenue', 'expense') and (p_branch is null or e.branch_id = p_branch) and lvl >= public.private_account(a.kind, a.code)
    group by 1
  )
  select jsonb_build_object(
    'cash', p.cash,
    'receivables', p.receivables + p.payables_debit,
    'payables', p.payables,
    -- مخزون فرع: قيمة حركاته (التحويل بين الفروع بيتقابل في حساب المخزون نفسه)
    'inventory', case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end,
    'revenue', per.revenue,
    'expenses', per.expenses,
    'profit', per.revenue - per.expenses,
    'fixed_assets', p.fixed_assets,
    'cheques_in', coalesce((select sum(b) from acc where kind = 'cheque_in'), 0),
    'cheques_out', coalesce((select sum(b) from acc where kind = 'cheque_out'), 0),
    -- الضريبة على المحل كله لصاحب المحل، وللموظف فرعه
    'vat_due', (select coalesce(sum(l.credit - l.debit), 0)::bigint from public.journal_lines l join public.accounts a on a.id = l.account_id where l.shop_id = s and a.kind = 'tax' and (own or exists (select 1 from public.journal_entries te where te.id = l.entry_id and te.branch_id = p_branch))),
    'partners_due', case when own then p.partners_due end,
    -- قيمة المحل = الأصول − الالتزامات اللي لناس من بره بس (رأس مال الشركاء وأرباحهم حقوق ملكية، فما بتقللهاش)
    'net_worth', case when own then p.cash + p.receivables + p.payables_debit + p.fixed_assets - p.payables
      + case when p_branch is null then p.inventory else (select coalesce(sum(m.value), 0)::bigint from public.stock_moves m where m.shop_id = s and m.branch_id = p_branch) end end,
    'branch', p_branch,
    -- حقوق الملكية بالتفصيل (من أول يوم): رأس مال صاحب المحل، والسحوبات، ورأس مال وجاري كل شريك، والأرباح المحتجزة
    'equity_parts', case when own then jsonb_build_object(
      'owner_capital', coalesce((select sum(b)::bigint from own_all where code = 'capital'), 0),
      'drawings', -coalesce((select sum(b)::bigint from own_all where code = 'drawings'), 0),
      'retained', eq_all.earnings + coalesce((select sum(b)::bigint from own_all where code = 'retained'), 0),
      'partners', coalesce((select jsonb_agg(jsonb_build_object('id', pt.id, 'name', pt.name, 'share_bp', pt.share_bp,
          'capital', coalesce((select sum(b.b) from own_all b where b.kind = 'partner_capital' and b.party_id = pt.id), 0),
          'current', coalesce((select sum(b.b) from own_all b where b.kind = 'partner_current' and b.party_id = pt.id), 0)) order by pt.share_bp desc, pt.name)
        from public.partners pt where pt.shop_id = s and (pt.deleted_at is null or exists (select 1 from own_all b where b.party_id = pt.id and b.b <> 0))), '[]'::jsonb)) end,
    'equation', case when own then jsonb_build_object('assets', eq_all.assets, 'liabilities', eq_all.liabilities, 'equity', eq_all.equity, 'earnings', eq_all.earnings) end,
    'debits', case when own then tot.d end, 'credits', case when own then tot.c end, 'unbalanced_entries', unb.n,
    'balanced', tot.d = tot.c and unb.n = 0 and eq_all.assets = eq_all.liabilities + eq_all.equity + eq_all.earnings,
    'cashboxes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'method', a.method, 'balance', a.b,
         'branch_id', (select x.branch_id from public.accounts x where x.id = a.id)) order by a.code nulls last, a.name)
       from acc a where a.kind = 'cash'), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', c.name, 'balance', sum(b.b)) as x
       from bal b join public.customers c on c.id = b.party_id where b.kind = 'receivable' and b.party_type = 'customer'
       group by b.party_id, c.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'top_suppliers', coalesce((select jsonb_agg(x order by (x ->> 'balance')::bigint desc) from (
       select jsonb_build_object('id', b.party_id, 'name', sp.name, 'balance', sum(b.b)) as x
       from bal b join public.suppliers sp on sp.id = b.party_id where b.kind = 'payable' and b.party_type = 'supplier'
       group by b.party_id, sp.name having sum(b.b) > 0 order by sum(b.b) desc limit 5) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'revenue', revenue, 'expenses', expenses, 'profit', revenue - expenses) order by day) from days), '[]'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, total) from (
       select p2.method, sum(p2.amount)::bigint as total from public.payments p2
       where p2.shop_id = s and p2.created_at >= p_from and p2.created_at < p_to
         and (p_branch is null or exists (select 1 from public.journal_entries pe where pe.id = p2.entry_id and pe.branch_id = p_branch))
         and not exists (select 1 from public.journal_entries r where r.reverses_id = p2.entry_id)
       group by p2.method) m), '{}'::jsonb),
    'delivered', (select count(*) from public.devices d where d.shop_id = s and d.delivered_at >= p_from and d.delivered_at < p_to and (p_branch is null or d.branch_id = p_branch)),
    'closings', coalesce((select jsonb_agg(jsonb_build_object('cashbox', dc.cashbox_id, 'expected', dc.expected, 'counted', dc.counted, 'diff', dc.diff, 'at', dc.created_at,
       'by', (select full_name from public.profiles where id = dc.closed_by)) order by dc.created_at)
       from public.drawer_closings dc where dc.shop_id = s and dc.created_at >= p_from and dc.created_at < p_to
         and (p_branch is null or exists (select 1 from public.accounts ca where ca.id = dc.cashbox_id and ca.branch_id = p_branch))), '[]'::jsonb)
  ) into res
  from parts p, per, tot, unb, eq_all;
  return res;
end $$;
$m0099$;
  insert into public.app_migrations(version, how) values ('0099_equity_scope.sql', 'applied');
  raise notice 'applied %', '0099_equity_scope.sql';
end $run$;
commit;

select 7 as part, 17 as parts, count(*) as applied_files, max(version) as latest,
  case when '0099_equity_scope.sql' in (select version from public.app_migrations) then
    'الجزء 7 خلص. اللي بعده: upgrade_part_8.sql'
  else 'فيه ملف ما اتطبقش' end as status
from public.app_migrations;
