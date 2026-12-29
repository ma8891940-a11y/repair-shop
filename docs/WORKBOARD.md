# WORKBOARD
This board tracks work for the Gawalak app. The owner reviews changes through pull requests.

## Current order (22 Dec 2026)
The owner's instruction file of 22 Dec 2026 is the source of the order. Where it disagrees with the lists below, the instruction file wins. One step = one branch = one PR; the advisor merges on the owner's behalf (see Rules).
State (24 Dec 2026): no open pull requests, before the item 5 PR and this board update were opened. The last merge is #111 (c6ad688, CLAUDE.md rules only).

1. Board back in line with reality (docs only). Done in #97 (ffc5b71).
2. Overpayment and one money definition. Customer balance split (point 4, owner decision 22 Dec): migration 0093 customer_money (read only) + statement, balances and dashboard alert; claude/customer-balance. Done in #99 (c910a8e) and #100 (555cdb9).
3. The paper the customer takes (receipt: paid, remaining, pickup date). claude/intake-receipt. Done in #101 (41df923), with #103 (7289cc8), #107 (af745e0) and #108 (dea8340) on top.
4. The drawer can never go below zero. claude/drawer-nonnegative. Done in #104 (fc0e4d9), with #106 (083ac44) and #109 (af50345) on top.
5. Today's revenue comes from the ledger. In progress in its own PR (claude/revenue-from-ledger).
6. Remove the AI assistant, the videos and the community. Screens done (#130). Database leftovers: 0102 in its own PR (claude/drop-unused-modules), waiting for the owner's merge, then run supabase/upgrade/upgrade_part_10.sql.
7. Delivery proof, stage order, IMEI and early cheques. Delivery proof: in its own PR (claude/review-fixes-20261226, #148), migrations 0106 and 0107, waiting for the owner's merge, then run supabase/upgrade/upgrade_part_13.sql and after it upgrade_part_14.sql. Stage order, IMEI and early cheques: not started.
    - What changed: intake and delivery each need exactly one proof (typed name, signature on the shop screen, or signature on the customer's own phone by QR), checked by the database; delivery and its proof are saved together; the typed name sits in a locked table technicians cannot read; the route is printed; reception sees "عليه" in the customers list.
    - Offline intake proof (offline brief 0.1): in its own PR (claude/offline-intake-proof), no SQL. A queued intake always carries its proof route (and the typed name); the sync drops the two proof columns only when the database says they do not exist (PGRST204).
8. Sticker designer: the new default, the reset, and the update prompt.
9. Phone screens, Arabic text, dates, and the demo checkbox.
10. The six icons that no part type can use.
11. Warranty: search, duration, alert, repeat faults.
12. Finance and shifts, phase one only. In progress in its own PR (claude/cash-shifts, migration 0104): waiting for the owner's merge, then run supabase/upgrade/upgrade_part_11.sql right away.
    - Financial screen labels: in their own PR (claude/finance-labels, after #148), no SQL. The equation terms are named net assets and net liabilities and marked as shop-wide when a branch is selected; the net worth card is named after the branch; no amounts changed.
    - Dashboard revenue and profit offline (offline brief 0.2): in its own PR (claude/dash-profit-branch), no SQL. Each branch keeps its own saved copy (dash-profit:<uid>:<branch|all>); with no copy the card shows a dash, never another branch's money. The dashboard copy is per branch too (dashboard:v3:<uid>:<branch|all>, owner decision 27 Dec 2026); v2 copies are never read, and a branch never opened on the device shows a "no saved data" state.
13. The public tracking page: a random token only, and only this ticket's own money. In its own PR (claude/tracking-token), migration 0105, waiting for the owner's merge, then run supabase/upgrade/upgrade_part_12.sql.
    - What changed: order number + last 4 phone digits opens nothing any more; the page shows the status with its dates, the model, and this ticket's total / paid / remaining, never the customer's name, phone, other tickets or overall debt.
14. Forgotten devices at 30 days, and the roles gap. Forgotten devices: not started. Roles gap: in its own PR (claude/invite-roles, after #148), no SQL.
    - What changed: the invite form offers the five preset roles by their names in the shop, plus marketing manager; a cashier, accountant or branch manager joins with that role directly; the pending invite shows the chosen role.
15. The deal partner module.
16. Two extra themes: labni and ramadi.
17. Profit against cash actually collected, and "حلّل شغلي".
18. The full test, and the restore test.
19. A cleared cheque can be unlocked, and overpayment is blocked in the database. Done in #157 (9f7df77), migration 0109; part 16 has been run (reported on 28 Dec 2026).
    - What changed: a cheque cleared by mistake goes back to pending with one reversing entry (cheque_unclear, reason required, owner or a user with the correction permission); the cash box and the balances return to what they were.
    - What changed: record_payment refuses a payment above what is owed (device: final cost minus paid; on account: the customer's debt) unless the user confirms the extra as customer credit, and the confirmation is written to the activity log. A device with no final cost still takes any deposit.
20. An offline payment rejected as an overpayment can be recorded. Done in #158 (6534ef4), no SQL.
    - What changed: the sync window shows the customer, the amount paid, what was owed and the extra. After ticking "record the extra as customer credit" the same payment is sent again with the same id, so it is recorded once. Only the owner and reception see it; a technician sees no amount and no name.
    - Owner decision (28 Dec 2026): nobody can discard a rejected payment; it stays in the list until it is recorded.

## Rules
- At the start of every session, read this board and work through "Now" in order. One PR per item, never merge.
- After each item, update its status here in the same PR and summarize what changed.
- Accounting logic, features, design and WhatsApp flows are decided by the owner's advisor and are listed here; ask the owner only for real customer data, auth settings, secrets, SQL on real data and paid subscriptions.
- Claude Code never merges. The advisor reviews the PR, confirms the checks are green, and merges on the owner's behalf. The owner still approves every code change before it is written.

## Roadmap (merged Dec 2, security first; one phase = one PR-sized item)

Sources merged here: the owner's six-phase request (Dec 2), the Dec 2 overnight audit of the demo account, the accounting/finance spec (phases F1-F4), the market study, and the items already listed below under "Now" and "Next". The detailed "Now" list further down stays as it is; this section sets the ORDER. Where an item exists below, it is referenced as "board item N" and not duplicated.

How to read the tags:
- [FREE] code only, no cost, no keys.
- [OWNER] a step only the owner can do (his keys, his Supabase/Vercel dashboards, real devices). Claude Code prepares the code and a short how-to, and stops.
- [PAID] costs money. Nothing paid is switched on by Claude Code. The owner decides.
- [SENSITIVE] touches money, roles/permissions, SQL or customer data. Owner reviews the PR before merge, and SQL on real data is run by the owner.

Hard rules for every item below: never merge; never delete data; no secret (Gemini key, Supabase keys, passwords) in code, PR text or chat; the owner puts keys in the dashboards himself; one phase per PR with "what changed" and "how to test" written as a PR comment; real customer data stays out until R1-R4 are done (the current data is demo data).

### R0. Merge what is already open (owner reviews, Claude Code never merges)
- Status (22 Dec 2026): done. #55 and #81 to #93, #95, #96 are merged; there are no open PRs. #94 was a temporary break-protection check for #93, closed on purpose, never merged.
Order: #82 (click-to-select, has a conflict to fix, then "ready to merge"), then #84 (default 40x30 sticker), then #55 (unified select menu, desktop only). #83 and #81 follow their own status. Everything below that touches the receipt or sticker starts only after #82 and #84 are merged, to avoid conflicts in the print designer.

### Security and release safety (first)
R1. Security review. [FREE] [SENSITIVE]
- Review RLS policies on every table and list any table without RLS, or with a policy that lets one shop see another shop's rows.
- Scan the code and the built bundle for secret keys (service role key, Gemini key, any token). Only the public anon key may appear in the client.
- Output: a report in the PR comment (table by table). Fixes that change RLS go in a migration file for the owner to read; the owner runs SQL on production.

R2. AI assistant: stop showing server/terminal steps to users. [FREE] (audit bug 9, board item 9)
- Superseded (24 Dec 2026): the assistant is removed from the app (step 6). Kept below as history.
- Hide the assistant until it is configured; show "coming soon" to non-owners. Remove the "open Terminal / npx supabase functions deploy / GEMINI_API_KEY" text from the assistant page and from device pages.
- [OWNER] Deploying the assistant Edge Function and adding the Gemini key as a Supabase secret is done by the owner in his own Supabase dashboard (or his own CLI). Claude Code must not ask for the key or store it. [PAID?] Gemini usage may be billed depending on the plan and volume; the owner checks the current Google AI pricing before turning it on. Until then the assistant stays hidden.
- Status: done in #91. The model instructions forbid commands, code, SQL and developer steps; a UI filter replaces any code block or command/SQL/Terminal line with "contact support"; the "not enabled" note has no technical steps (owner: contact support, staff: coming soon); two more developer texts removed (Settings > assistant setup, motion tips). The instruction change reaches users only after the owner redeploys the assistant Edge Function; the UI filter works as soon as Vercel deploys.

R3. Backup and restore. [OWNER] [PAID?]
- Supabase does not take automatic daily backups on the Free plan; they start on the Pro plan (7-day retention). Point-in-time recovery is a further paid add-on. Source: https://supabase.com/kb/faqs/platform/free-plan-backups and https://supabase.com/features/database-backups (checked Dec 2, 2026; prices change, confirm on the Supabase pricing page).
- [FREE] part for Claude Code: an owner-facing "backup and restore" page in the app (export of shop data to a file, clear statement of when the last export ran) and a written restore procedure tested on the demo project. No plan upgrade, no billing change, no SQL on real data.
- [OWNER] Decision: upgrade Supabase to Pro (paid) or rely on manual exports. Not decided here.

R4. Blank screen after a new deploy. [FREE] (audit bug 4)
- Catch the "Failed to fetch dynamically imported module" error and reload once automatically (or show "new version, tap refresh"), and add an Error Boundary so a screen is never blank.
- Status: done in #90. Cause: a screen file that fails to load (old file gone after a deploy) made React clear the whole page, because there was no error boundary. Fix: an error boundary around the app reloads once (at most once per 30 s) when a screen file fails to load, then shows a friendly Arabic message with a refresh button instead of a blank page; any other crash shows a "something went wrong" message.

### Roles and reception (owner's phases 2 and 4)
R5. Roles and permissions. [SENSITIVE]
- Use one set of role names in the invite form and the permissions page.
- Reception sees only: receiving, delivery, customers, payments. Other sections are hidden, and also blocked at the data level (RLS/RPC), not only hidden in the menu.
- Technician sees only his own devices, with no prices and no finance (audit feature 10: verify with a real test technician account).
- [OWNER] Creating test users for each role in Supabase Auth is done by the owner (Auth settings are his). Claude Code adds a test checklist per role.

R6. Reception interface. [FREE]
- Short side menu by role (today more than 20 sections), larger and higher-contrast small text, check the light theme.
- Overlaps board item "Mobile bottom-sheet menu" and #55: do it after #55 is merged and keep the desktop select menu from #55.

R6b. Optional color themes "labni" (light blue) and "ramadi" (grey). [FREE]
- Owner approved (Dec 2). Two extra optional themes next to the current look. The current look stays the default and is not changed. Each theme is one hue only (labni = light blue, ramadi = grey), dark text on light surfaces, strong accent, readable in bright sunlight.
- Add "labni" and "ramadi" as values of data-theme, in the same place that sets light/dark today, and make them selectable in Settings.
- Each theme is one block html[data-theme="labni"] { ... } with the SAME variable names as the current themes. The html background rule and the body background gradient rule today live outside the variables (html[data-theme="light"]{background:...} and html[data-theme="light"] body{background:...}), so they MUST be repeated per theme (included below).
- --st-in_repair follows the theme accent. All other status colors (--st-received, --st-inspecting, --st-awaiting_approval, --st-awaiting_part, --st-repaired, --st-ready, --st-delivered, --st-warranty_return, --st-unrepairable) and --danger, --warn, --ok stay exactly as in the current light theme. The dashboard donut reads the status palette, so it keeps working.
- Do after R6 (reception UI), so the contrast check covers the new menu. Check both themes on the main screens and the print preview.
- Token file (CSS, ready to use):

```css
html[data-theme="labni"] {
  --bg: #e8f1fa;
  --bg-2: #e0ebf7;
  --surface: #ffffff;
  --raised: #f4f9fd;
  --overlay: #ffffff;
  --sunken: #dcebf7;
  --glass: #fffc;
  --glass-strong: #ffffffd6;
  --glass-border: #0b3a6114;
  --glass-border-strong: #0b3a6124;
  --glass-highlight: #fffffff2;
  --line: #cfe1f2;
  --line-strong: #b3cde6;
  --text: #0d2338;
  --text-2: #3a546d;
  --text-3: #5b7490;
  --accent: #1668b4;
  --accent-hover: #11558f;
  --accent-rgb: 22 104 180;
  --accent-soft: #1668b417;
  --accent-glow: #1668b447;
  --on-accent: #ffffff;
  --focus: #1668b4;
  --trace: #1668b417;
  --trace-pad: #1668b426;
  --shadow-glow: 0 0 0 1px #1668b447, 0 10px 28px -8px #1668b44d;
  --page-gradient:
    radial-gradient(1100px 600px at 85% -10%, #7db8ea40, transparent 60%),
    radial-gradient(900px 600px at 0% 110%, #9cc8ee38, transparent 60%),
    linear-gradient(180deg, #eef5fc, #e2edf9);
  --st-in_repair: #1668b4;
}
html[data-theme="labni"] { background: #e8f1fa; }
html[data-theme="labni"] body {
  background:
    radial-gradient(1100px 600px at 85% -10%, rgba(125,184,234,.28), transparent 60%) fixed,
    radial-gradient(900px 600px at 0% 110%, rgba(156,200,238,.22), transparent 60%),
    linear-gradient(#eef5fc, #e2edf9);
}

html[data-theme="ramadi"] {
  --bg: #ececec;
  --bg-2: #e4e4e4;
  --surface: #ffffff;
  --raised: #f6f6f6;
  --overlay: #ffffff;
  --sunken: #e2e2e2;
  --glass: #fffc;
  --glass-strong: #ffffffd6;
  --glass-border: #00000014;
  --glass-border-strong: #00000024;
  --glass-highlight: #fffffff2;
  --line: #d8d8d8;
  --line-strong: #c2c2c2;
  --text: #1a1a1a;
  --text-2: #474747;
  --text-3: #606060;
  --accent: #3f444b;
  --accent-hover: #2f343a;
  --accent-rgb: 63 68 75;
  --accent-soft: #3f444b17;
  --accent-glow: #3f444b47;
  --on-accent: #ffffff;
  --focus: #3f444b;
  --trace: #3f444b17;
  --trace-pad: #3f444b26;
  --shadow-glow: 0 0 0 1px #3f444b47, 0 10px 28px -8px #3f444b4d;
  --page-gradient:
    radial-gradient(1100px 600px at 85% -10%, #9a9a9a30, transparent 60%),
    radial-gradient(900px 600px at 0% 110%, #b0b0b028, transparent 60%),
    linear-gradient(180deg, #f2f2f2, #e6e6e6);
  --st-in_repair: #3f444b;
}
html[data-theme="ramadi"] { background: #ececec; }
html[data-theme="ramadi"] body {
  background:
    radial-gradient(1100px 600px at 85% -10%, rgba(154,154,154,.19), transparent 60%) fixed,
    radial-gradient(900px 600px at 0% 110%, rgba(176,176,176,.16), transparent 60%),
    linear-gradient(#f2f2f2, #e6e6e6);
}
```

### Receipt, sticker and printing (merged: owner's phase 3 + board items 1-2 + audit bugs 1-2 + UX 1, 2, 5)
R7. Money truth on the ticket, receipt and sticker. [SENSITIVE: shows money]
- Ticket money card: when the final cost is empty, remaining = estimate - paid, labelled "remaining (estimate)". Never show 0 when an estimate exists (audit bug 1; also the board item 1 money-box inconsistency).
- Unpriced job shows "waiting for inspection and pricing", never 0.
- Add fields to the print designer: cost (estimate/final), paid (deposit), remaining, expected pickup date (audit bug 2).
- Customer receipt: short clear text, no internal fees or internal costs.
- Add "last pickup date" and the sentence that after that date the shop's responsibility for the device ends. [OWNER] approves the exact wording and the number of days (legal/commercial decision).
- Fix the spacing between the shop phone number and the address.
- Intake form: add deposit and payment method on the same screen; payment dialog shows cost, paid before, remaining after, and warns when the amount is more than the remaining (UX 1, 5).
- Do after #82 and #84 are merged.

R8. Sticker templates and print flow. [FREE]
- Board item 2: size presets 40x30, 50x30, 60x40 and the small template gallery; compact 40x30 label has no money fields; the 60x40 label can show cost/paid/remaining.
- Board item 1 leftovers: minimum size/font check for 40x30, success modal fixes (empty "saved number" field, horizontal scroll, form cleared after save).
- Uploaded sticker design, third mode (claude/sticker-full-design, merged in #110 (5bdf02d), migration 0098): «تصميم كامل» prints the image alone with no app fields and no logo, with a warning in the designer. «خلفية» (image + data) and «ورق مطبوع جاهز» (data only on pre-printed labels) are unchanged; the three are named plainly in Arabic.
- Rename "printed" to "sent to print" and add "reprint" (audit bug 8).
- Printing for two USB printers on Windows (one receipt, one device sticker) with browser printing only (direct QZ Tray printing was cancelled). [OWNER] Real test print on the actual printers and a photo of the result; Claude Code cannot print from the cloud.

### Forgotten devices and correctness
R9. Forgotten devices. [FREE] (owner's phase 5, audit UX 6-7)
- Clear alert for devices not picked up after more than 30 days; "overdue" filter on the dashboard.
- Split "late on the technician" from "waiting for the customer" so ready devices are not counted as late. Rename "under maintenance" so devices that were only received are not counted.

R10. Small correctness fixes. [FREE]
- Invalid IMEI: explicit warning "this number looks wrong" with a "save anyway" button, in intake and in used-device purchase (audit bug 3).
- Duplicated device name "iPhone iPhone 13" (audit bug 7). Used-device name no longer merges the IMEI and used devices are excluded from purchase suggestions (audit bug 11).
- Inventory categories required or suggested on item creation (audit bug 10); first stock-count card can be skipped (audit bug 12).

R11. Debt and deposit numbers must agree. [SENSITIVE]
- One definition used by the dashboard, the finance page and the report: a customer deposit is a liability to the customer, not a negative debt; no negative liabilities; supplier credit balances shown separately (audit bug 5).
- Block, or clearly warn on, a cashbox going negative (bank cashbox at -200 in the demo) in every outflow, not only in transfers (audit bug 6).
- Accounting entries are never edited; fixes use reversing entries. [OWNER] reviews every change that touches money logic.

R12. Full end-to-end test. [OWNER for test accounts] (owner's phase 6)
- One complete device through receive, inspect, price, repair, ready, deliver and payment, with an owner, reception, technician and cashier account each. Check the receipt and sticker on real printers, and the 390px mobile width (not yet tested).
- Output: the list of problems still open. This gates real customer data.

### Finance module (finance spec; each phase starts only after the previous one's acceptance tests pass) [SENSITIVE]
Defaults in the spec (50 EGP drawer difference, 200 approval, 300 refund, 1000 receipt) are suggestions; the owner changes them in settings. Idempotency key on every money action; money stored as integer piasters; Africa/Cairo time.
- F1. Daily money base: drawer closing by shift and employee, all cashboxes shown even at zero (wallets), difference approval limits, every cash movement tied to a shift. (Board item 3.)
- F2. Ticket and profit: payment types, split payment, transfer reference with duplicate check, approved refund, ticket profit from final costs, "parts eating profit" report.
- F3. Debts and communication: customer credit limit and promise to pay, WhatsApp reminder with preview and send log (free wa.me path, board item 7), customer account statement through a secure expiring link, supplier payment scheduling.
- F4. Controls and reports: unusual expense, repeated shortage and due-soon debt alerts, period comparison, owner daily report, one Excel/PDF export across reports.

### Product features from the board and the market study (after F1, in this order)
- Board items 4 (repair Kanban), 6 (warranty lookup), 5 (appointments), 8 (loading skeletons), 10 (mobile select truncation), and the "Next" list as it stands.
- Customer tracking page (QR): opened by the ticket's random token only (owner decision, 3 Dec 2026; see item 13 in the current order). It shows the status and its dates, the model, and this ticket's own total / paid / remaining. Never the customer's name, phone, other tickets or overall debt. The customer statement link comes later (F3), with expiring and revocable links. [SENSITIVE]
- Automatic WhatsApp on status change needs the WhatsApp Business API. [PAID] Owner decision; not started. The free one-tap wa.me path (board item 7) comes first.
- Public pricing, free trial and plan tiers are business decisions, not code tasks. The study's price suggestion (349 / 649 / 1199 EGP per month) is a suggestion, not market fact. [OWNER]
- ETA e-invoicing: paid/compliance track, owner decision (see "Later").

### Items that cost money or need the owner's keys (summary)
- Supabase Pro for automatic backups (R3): paid; owner decides.
- Supabase Auth settings and test users (R5, R12): owner.
- Running SQL on production data (R1, R11, F1-F4 migrations): owner.
- Real printer tests (R7, R8): owner with the hardware.
- WhatsApp Business API (automatic status messages): paid; not started.
- Exact wording and days for the pickup-deadline sentence (R7): owner.

## Now (in order)
1. Sticker print flow fixes (found in the Dec 1 live audit of the demo account):
   - The print page (#/print/sticker/<id>) opens the browser print dialog automatically and re-opens it on focus; the "رجوع" path does not leave it without a full reload. Print only on button click and make leaving the page work.
     - Status: done in #83. Prints only on the button (no auto print, so nothing re-opens on focus); Back works, also from a new tab.
   - The uploaded sticker image loads late on the print page (first render has no image), so auto-print can print without the design. Wait for the image to load before printing.
     - Status: done in #83. Print waits for all images (uploaded design, logo, QR), 3 s max; the button stays disabled until the page is ready.
   - The print page shows the 40x30 sticker small on a white page with an English "None" margin hint and no real-size preview. Add a real-size/sheet preview.
     - Status: partly done in #83. "None" removed; a "real-size preview: W × H mm" line added, and the sticker is shown at 1:1 mm. A sheet-style preview is not done.
   - The designer allows overlapping fields with no warning (they save and print overlapped), and a plain click does not select a field (only drag does). Add click-to-select, an overlap warning or snapping, and a minimum size/font check for 40x30.
     - Status: overlap warning done in #81 (red outline + field names; saving still allowed).
     - Status: click-to-select done in #82 (one click on a field in the preview or on its row).
     - Status: minimum size/font check done in #87 (warning, not a block: font under 6 pt, or a box shorter than one line of its font).
   - After saving a ticket, the success modal has an empty unexplained "رقم محفوظ / اطبعه على الاستيكر" input and scrolls horizontally; the intake form is not cleared after save.
     - Status: done in #88. The saved-number box is hidden behind a short link with a one-line explanation (opens by itself if a number was saved before), it wraps instead of scrolling sideways, and the intake form is cleared as soon as the save succeeds.
   - Money box inconsistency: ticket page shows "التكلفة النهائية —" and remaining 0 while the estimate is 850, yet the printed sticker shows remaining 850.
     - Status: done in #89. With no final cost, the ticket page shows the estimated cost and the estimated remaining (estimate − paid), the same rule the sticker uses. Display only: the ledger and the delivery rule are unchanged.
   - Note: the two owner-reported bugs (uploaded sticker becomes non-editable; first sticker never changes) could NOT be reproduced on the current build; likely fixed by #64-#76. Close them after the owner confirms.
2. Sticker templates: add size presets (40x30, 50x30, 60x40) instead of typed mm only, plus a small template gallery:
   - Status: done in #92. Two fixed tickets from the approved design: intake sticker (no QR, no money, shop name/logo in the QR spot) and delivery sticker (total/deposit/remaining, QR to the optional "Shop page link" in Settings > Shop). Black and white, lines >= 0.3 mm, all 7 sticker sizes. A saved designer template still wins for the intake sticker.
   - Status: interim fix done in #84 (spacing only: at least 0.5 mm between lines of the current 8-field 40x30 default). The compact 40x30 and 60x40 templates in this item replace it later.
   - Compact 40x30 device label: big ticket number, short fault, model, customer first name, due date, QR to the tracking page. No cost/paid/remaining (too crowded; the current default crams 8 fields with no QR).
   - 60x40 label: the same plus cost, paid and remaining.
   - Live preview on a real ticket (pick one), not only the sample 2026-0001.
   - Cost/paid/remaining belong on the customer receipt, not necessarily the device label.
3. Daily closing, remaining gaps (verified live Dec 1: the daily report already splits collections repairs + POS sales per payment method, each method has its own cashbox with an opening + in − out = closing reconciliation, wallet methods exist: Vodafone Cash, InstaPay, card, bank):
   - Add shift-based drawer closing: each reception shift closes its own drawer (like MobiCareX drawer shifts), so two cashiers on the same day each answer for their own count.
   - Cashboxes with no activity (the wallets) do not appear in the daily report reconciliation section. Show every active payment method's cashbox, even when zero, so the owner sees the wallets were checked.
   - Verify with a real wallet payment that the wallet row appears in the collections table and its cashbox in the reconciliation.
4. Repair board (Kanban): status columns with drag-and-drop; dragging a device card changes its status through the existing transitions and status_log. The devices table stays available.
5. Appointments: let staff book a customer appointment (drop-off or pickup, date/time, linked to a customer or ticket), see the day's appointments, and get a reminder list.
6. Warranty lookup: a screen where staff enter a phone number, IMEI or ticket number and immediately see whether the device is in warranty, the end date, and the fault it covers. Today this needs Ctrl+K and opening the device page.
7. WhatsApp on status change: today a status change shows a one-tap "ابعت للعميل" wa.me message. Fully automatic sending needs the paid WhatsApp Business API (owner decision: paid subscription). Improve the free path meanwhile: send the right template per status with one tap from the devices list too, and record "sent" only when the shop confirms.
8. Loading polish: lists and dashboard cards show zeros for seconds before filling, and first load sits on a splash ~15-25 s. Add skeletons and cut the splash.
9. AI assistant in intake shows "assistant needs a server key" to all users. Closed: the assistant is removed (step 6).
10. Mobile (390px): settings selects truncate text (e.g. "صال الاستلام (حراري)"). Fix truncation; layout itself fits.
11. Overpayment: block a payment above the remaining unless it is confirmed as customer credit, recorded once (step 2).
    - Status: done in claude/money-overpayment (merged in #99 (c910a8e)). One helper ticketMoney (src/lib/money.ts) for total/paid/remaining/credit, used by the device money panel, the payment dialog, the printed papers and the sticker data. A payment above the remaining shows "المبلغ أكبر من الباقي" and needs "تسجيل الزيادة كرصيد للعميل". The ledger entry is unchanged (the full amount goes to receivables once), so the excess is customer credit with no second liability. Item 4 (customer balance split into debt / deposits on open devices / real credit) needed a read-only SQL function, because receivables only get the ticket cost at delivery; done since in #100 (555cdb9), migration 0093. POS has no typed amount and intake has no deposit field, so nothing to guard there.
12. Paper receipt money: the intake receipt shows paid, remaining and the expected pickup date (step 3).
    - Status: done in claude/intake-receipt (merged in #101 (41df923)). The 80mm and A4 intake receipts print cost, paid, remaining and expected pickup right under the cost line, with the same numbers as the device card (final cost if set, else the estimate; remaining from ticketMoney). No price yet prints "في انتظار الفحص والتسعير" (the card too, not 0). Money in tabular figures. No SQL. Pickup date: owner said yes (23 Dec); migration 0094 devices.pickup_on, entered at intake or on the device page, printed dd/mm/yyyy, empty = "يُحدد بعد الفحص" (claude/pickup-date-2, merged in #103 (7289cc8)).
    - Receipt layout fixes from a real print (claude/receipt-layout, merged in #107 (af745e0)): a real space between the shop address and phone; on 80mm the pickup label sits above its date; the 80mm receipt keeps the printer margin (3mm) inside itself, so nothing is cut if the printer ignores the page margin.
    - Pickup date field dd/mm/yyyy (claude/pickup-date-format, merged in #108 (dea8340)): the intake and device-page field is typed and shown dd/mm/yyyy like the receipt, whatever the phone or PC language (the browser date box showed mm/dd/yyyy). Arabic digits work and slashes are added while typing; stored as yyyy-mm-dd as before.
13. Negative drawer guard: no spend or close below zero, enforced on the server too (step 4).
    - Status: done in claude/drawer-nonnegative (merged in #104 (fc0e4d9)). Migration 0095: a trigger on every ledger line that takes money out of a cashbox (any method) refuses it if the cashbox would go below zero, whatever the operation (expense, transfer, purchase, salary, supplier, cheque, return, reversal). The message names the cashbox and the available balance. Closing a drawer whose computed balance is negative is refused until the entries are fixed; the drawer screen shows it in red and disables the close button. Restore imports old data as-is. There is no shift and no manual balance edit in the app, so rule 3 holds already (e2e checks it); whether to build open/close shifts is an Advisor question in the PR. Owner decision (23 Dec): no separate cash adjustment; the real opening balance goes in through «إضافة رأس مال» and «سحب صاحب المحل», which now require a reason (database E_REASON_REQUIRED and the form). Both post a balanced entry, are in the activity log and are owner only.
    - Follow-up (claude/allow-negative, merged in #109 (af50345)): migration 0097 adds accounts.allow_negative (default false; true for the existing bank_transfer boxes, and a new bank_transfer box starts true). The trigger and close_drawer read the flag instead of the method name (0096). The owner sets it per cashbox in Settings → «الخزن والمصروفات» → «تسمح بالسالب (بنك)»; the negative-balance message points there.
14. Ledger revenue: "today's revenue" and profit from the ledger, the same as the daily report (step 5).
15. Removals: the AI assistant, the videos and the community (step 6).
    - Status: done (#130). Sidebar entries, routes, screens, the assistant settings tab, the assistant panels and the edge function source are gone. Old links open the dashboard (the marketing role has no dashboard, so it opens Settings). Kept because they are local and use no AI: the "?" screen help, intake suggestions from shop history, purchase suggestions, the built-in fault guide.
    - Database (claude/drop-unused-modules, SQL 0102, owner decision): drops community_posts and community_reports with their rows, for good, and the functions community_feed, community_post, community_report, admin_reports, admin_moderate, add_video, review_video, ai_take, ai_take_area, assistant_info, assistant_settings, assistant_area_roles, has_private_data. Right after the merge, run supabase/upgrade/upgrade_part_10.sql. Kept on purpose: ai_usage, plans.ai_daily and plans.max_videos (read by plan_usage), repair_videos (read by tech_report, plan_usage and the backup) and the repair-videos bucket (the only copy of the uploaded files).
    - Still open, owner decision: the policies videos_upload and videos_read on the repair-videos bucket still let a signed-in owner or technician upload directly.
    - Owner: delete the deployed "assistant" edge function and its secrets in the Supabase dashboard; decide whether the marketing role stays.
    - Marketing role (claude/marketing-role, SQL 0103): it stays, with one job: the marketing reminders list (consented customers, last delivery 180+ days ago) and Settings (appearance). No table access; the server gives it marketing_due, log_marketing_message and reading the message templates only.
16. Tracking-page token: a long random token per ticket, the only way in, and this ticket's own amounts only (step 13).
17. Deal partner: a partner share per device, from the final cost and price only (step 15).
18. Themes: labni and ramadi, see R6b (step 16).
19. Profit vs cash: accounting profit next to cash collected, plus "حلّل شغلي" (step 17).
20. Warranty module: search, duration per fault type, 21-day alert, repeat-fault counter (step 11).
21. Shifts phase 1: open and close per payment method, difference with a reason (step 12).
    - Status: built in claude/cash-shifts (0104). One open shift per cashbox; every movement is tagged with the open shift by the database; cash is refused without a shift (default on, can be switched off); cash limit per cashbox (warning, or block if the shop chooses); closing shows counted, expected and difference before confirming, posts the difference, and prints a summary.
22. An offline payment is booked on the day and in the shift it was collected.
    - Status: in #159 (claude/offline-payment-time), migration 0110; run supabase/upgrade/upgrade_part_17.sql right after the merge. If that shift is already closed it is reported on, not rewritten: its stored figures stay as they are, the payment settles against the closing's overage first and the rest goes into the open drawer, and the shift report shows a "late payments" line. A closing whose overage was used that way cannot be reversed until the late payment is reversed.
    - Left out: offline sales (record_sale), a separate later PR.
    - Owner decision (28 Dec 2026): editing an old payment books both the correction and its reversal on the payment's own date; the drawer effect stays in the shift open now. A plain reversal is still dated today.

## Verified already working (Dec 1 code + live check; do NOT rebuild)
- Customer tracking page with QR on the label.
- Intake condition photos and customer cost approval on the tracking page.
- Daily report: collections (repairs + POS sales) per payment method, per-cashbox reconciliation; wallet payment methods (Vodafone Cash, InstaPay, card, bank) each with their own cashbox; blind-count drawer closing.
- Parts on a ticket deduct from inventory at cost (setting "ربط المخزون بالصيانة" is ON; manual mode exists when off).
- Used devices: buy/sell tracked by IMEI with Luhn validation warning (warn-only, does not block saving).
- Warranty: duration per fault type, intake alert when the IMEI is still in warranty, warranty status and IMEI history on the device page, warranty returns attributed to the same technician.
- WhatsApp: per-status templates with one-tap wa.me send after a status change.
- Technician commissions (rates, bonuses, penalties, settled statement) since C5; payment plans (installments) with due tracking.

## Next (from the MobiCareX / QuickSale competitor study, merged with the above)
- Customer debt reminder (owner request, Dec 3): done in #93. One server number per customer (ledger receivable, same as the statement), warning banner on intake and the customer profile for owner/reception, hidden from technicians and the public tracking page. SQL: 0092_customer_debt.sql (upgrade_part_7.sql).
- Mobile bottom-sheet menu (task 66 part 2): its own PR, tested on a real phone first. #55 ships the new menu on desktop only.
- Technician accounts: compare with MobiCareX's settled statement view (advances, bonuses, penalties, withdrawals in one screen) and close the gap only.
- Customer live account statement (QuickSale): a secure link where a regular customer sees their own devices, payments and balance. The wholesale portal exists; the regular customer history does not.
- Installments: payment plans exist; check QuickSale's contracts, automatic reminders and printable payment schedules for gaps.
- Online store: the catalog link exists (C8); compare with MobiCareX's storefront (banners, brands, offers) only if the owner wants more.
- In-app tutorial videos per screen (QuickSale) and a changelog page.

## Check in the MobiCareX trial before it expires (about Dec 4)
- Cash drawer shift closing, answered by the phase 1 brief: the owner or the cashbox holder opens and closes; the count is typed first, then the expected amount and the difference are shown before confirming; one shift per cashbox (so per method). Still open: whether reception should stay fully blind.
- Technician commission statement: fields and settlement flow.
- ETA e-invoicing: what data is sent, per invoice or bulk, and where it appears.
- Online Store instalment companies setup.
- Sticker designer and the "parts eating your profit" report.

## Later
- ETA e-invoicing (Egyptian Tax Authority): legal requirement and a strong selling point; DB placeholder exists. Paid/compliance track, owner decision.
- Web Push notifications and optional Telegram notifications for the owner.
- Master password for sensitive operations (exists per C3; verify it covers reversing entries and price edits).

## Done
- Print designer 50.7a-d, sticker redesign 50.10a-d (#68-#76), PROGRESS update (#77).
- Rules and board: #79, #80, #85, #86. Unified select menu (desktop): #55.
- Print flow (#83), sticker overlap/size warnings (#81, #87), click-to-select (#82), interim 40x30 spacing (#84), intake-saved dialog (#88), estimated-remaining money box (#89), blank-screen reload (#90), assistant without terminal steps (#91), two ticket stickers (#92), customer-debt banner (#93), part icons in the inventory list (#95, #96).
