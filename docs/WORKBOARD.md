# WORKBOARD
This board tracks work for the Gawalak app. The owner reviews changes through pull requests.

## Rules
- At the start of every session, read this board and work through "Now" in order. One PR per item, never merge.
- After each item, update its status here in the same PR and summarize what changed.
- Accounting logic, features, design and WhatsApp flows are decided by the owner's advisor and are listed here; ask the owner only for real customer data, auth settings, secrets, SQL on real data and paid subscriptions.
- Claude Code never merges; the owner merges after review.

## Now (in order)
1. Sticker print flow fixes (found in the Dec 1 live audit of the demo account):
   - The print page (#/print/sticker/<id>) opens the browser print dialog automatically and re-opens it on focus; the "رجوع" path does not leave it without a full reload. Print only on button click and make leaving the page work.
     - Status: done in #83 (waiting for owner review). Prints only on the button (no auto print, so nothing re-opens on focus); Back works, also from a new tab.
   - The uploaded sticker image loads late on the print page (first render has no image), so auto-print can print without the design. Wait for the image to load before printing.
     - Status: done in #83. Print waits for all images (uploaded design, logo, QR), 3 s max; the button stays disabled until the page is ready.
   - The print page shows the 40x30 sticker small on a white page with an English "None" margin hint and no real-size preview. Add a real-size/sheet preview.
     - Status: partly done in #83. "None" removed; a "real-size preview: W × H mm" line added, and the sticker is shown at 1:1 mm. A sheet-style preview is not done.
   - The designer allows overlapping fields with no warning (they save and print overlapped), and a plain click does not select a field (only drag does). Add click-to-select, an overlap warning or snapping, and a minimum size/font check for 40x30.
     - Status: overlap warning done in #81 (red outline + field names; saving still allowed). Click-to-select: #82. Minimum size/font check for 40x30: not done yet.
   - After saving a ticket, the success modal has an empty unexplained "رقم محفوظ / اطبعه على الاستيكر" input and scrolls horizontally; the intake form is not cleared after save.
   - Money box inconsistency: ticket page shows "التكلفة النهائية —" and remaining 0 while the estimate is 850, yet the printed sticker shows remaining 850.
   - Note: the two owner-reported bugs (uploaded sticker becomes non-editable; first sticker never changes) could NOT be reproduced on the current build; likely fixed by #64-#76. Close them after the owner confirms.
2. Sticker templates: add size presets (40x30, 50x30, 60x40) instead of typed mm only, plus a small template gallery:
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
9. AI assistant in intake shows "assistant needs a server key" to all users. Show it only to the owner, or hide it until configured.
10. Mobile (390px): settings selects truncate text (e.g. "صال الاستلام (حراري)"). Fix truncation; layout itself fits.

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
- Mobile bottom-sheet menu (task 66 part 2): its own PR, tested on a real phone first. #55 ships the new menu on desktop only.
- Technician accounts: compare with MobiCareX's settled statement view (advances, bonuses, penalties, withdrawals in one screen) and close the gap only.
- Customer live account statement (QuickSale): a secure link where a regular customer sees their own devices, payments and balance. The wholesale portal exists; the regular customer history does not.
- Installments: payment plans exist; check QuickSale's contracts, automatic reminders and printable payment schedules for gaps.
- Online store: the catalog link exists (C8); compare with MobiCareX's storefront (banners, brands, offers) only if the owner wants more.
- In-app tutorial videos per screen (QuickSale) and a changelog page.

## Check in the MobiCareX trial before it expires (about Dec 4)
- Cash drawer shift closing: the exact flow (who closes, blind count or not, per-method breakdown).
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
