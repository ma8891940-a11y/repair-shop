# المصطلحات

الأعمدة: المصطلح زي ما بيظهر في الواجهة، ومعناه، وفين في الكود أو الجداول. كل صف اتأكد من الكود على كوميت `3726f06`.

| المصطلح | معناه | في الكود / الجداول |
| --- | --- | --- |
| **خزنة** | حساب فلوس (نقدي أو محفظة أو إنستاباي)، وكل فرع ليه خزنه | جدول `accounts` بـ `kind = 'cash'` (+ `method`، `branch_id`، `holder_id`)؛ شاشة `DrawerScreen` |
| **هالك** | قطعة خرجت من المخزون بتكلفتها ومش هتتباع، بتتسجل مصروف | دالة `write_off`؛ `fin.src.write_off` و`invop.title.write_off` في `src/i18n/ar.json` |
| **جرد** | عدّ فعلي للمخزون ومقارنته بالنظام، وبيعتمد بفرق | جداول `stock_counts` و`stock_count_lines`؛ دوال `stock_count_sheet` و`post_stock_count` |
| **استلام** | تسجيل جهاز داخل المحل وفتح أمر شغل | `src/screens/IntakeScreen.tsx`؛ حالة `devices.status = 'received'` و`received_at` |
| **تسليم** | تسليم الجهاز للعميل وقفل أمر الشغل | حالة `devices.status = 'delivered'` و`delivered_at`؛ `device.confirmDeliver` في الواجهة |
| **وردية** | فترة شغل على خزنة: بتتفتح بعدّ الفلوس وبتتقفل بعدّ تاني، والفرق بيتسجل. غير حضور وانصراف الموظف | جدول `shifts` و`journal_entries.shift_id`؛ دوال `open_shift` و`close_shift`؛ `ShiftDialog` في شاشة `DrawerScreen` |
| **أمر شغل** | الجهاز الواحد من لحظة استلامه لحد تسليمه؛ الواجهة بتسميه «رقم الطلب» | جدول `devices` وعمود `order_no` (فريد لكل محل)، والترقيم من `order_counters` |
| **عميل** | صاحب الجهاز | جدول `customers`؛ ملف العميل `CustomerProfileScreen` |
| **فرع** | فرع من فروع المحل، وله خزنه ومخزونه | جدول `branches`؛ `devices.branch_id` و`devices.transfer_to`؛ `accounts.branch_id` |
| **قيد** | حركة مالية مسجلة بسطور مدين ودائن | جدولي `journal_entries` و`journal_lines`؛ `0008_ledger.sql` |
| **رصيد** | مجموع اللي على حساب أو طرف، محسوب من القيود مش متخزن | `ledger_balance`، `party_balances`؛ شاشة `BalancesScreen` |
| **دفعة مقدمة** | فلوس دفعها العميل قبل التسليم (الواجهة بتسميها «عربون» أو «المقدم»)؛ وسلفة الموظف حاجة تانية اسمها «سلفة» | `payments` (دفعة مربوطة بقيد)؛ سلف الموظف على حساب `accounts.kind = 'advances'` |
