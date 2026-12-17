# Payroll implementation plan

Keep the existing Next.js, Express, MongoDB, school session and PDFKit infrastructure. Teacher membership remains the identity source. Payroll uses a separate tenant-scoped collection and immutable monthly snapshots. The existing student fee ledger and student attendance stay independent.

- [x] Effective-dated salary structures and scoped access
- [x] Draft generation, backend calculations, review and approval
- [x] Advance requests, disbursement and scheduled settlement
- [x] Partial and full salary payments, reversals and PDFs
- [x] Teacher and principal interfaces and reports
- [x] Basic staff attendance, leave approval and private activity feed
- [x] Fictional fixtures and local automated verification

Store money as integer PKR minor units. Advance recovery posts only upon full salary settlement and is reversed if that settlement is reopened by reversing a payment. Use a MongoDB transaction-capable deployment for financial mutations. No route initiates a money transfer.

## Run and show payroll

1. Use a transaction-capable MongoDB Atlas deployment or a local replica set. Payroll edits are blocked on standalone MongoDB and the file-based showcase.
2. Sign in as principal of an activated school and open **Payroll Management**. Open the teacher row's three-dot menu and choose **Salary structures** to confirm a teacher's first effective date, basic pay, allowances, and recurring deductions. Existing pay schedules are retained. A first salary structure uses the 5th as its default pay day.
3. Choose **Monthly payroll** from a teacher row, or **Generate payroll for all** from the table toolbar. Preview the selection, create drafts, add any authorized adjustments, mark reviewed, and approve. The approved salary snapshot is independent of later raises.
4. Use **Advances** to review a teacher's request or create one, then record the actual disbursement and recovery schedule. Use **Monthly payroll** to record actual salary payments. Use the ledger and downloadable documents to verify the remaining balances.
5. Teachers sign in with their usual credentials and open **My Salary** for their own approved history, slips, payments, advances, and staff attendance.

For fictional records, run the existing seed in a dedicated `novbix_demo_<suffix>` database, then open **Live demo** as principal or teacher. Showcase payroll is read-only. Automated payroll generation starts when enabled in **Settings**, checks at API startup and every five minutes, and catches up from the stored first month. It prepares drafts only.

## Payroll conventions

- PKR is stored in integer minor units. A draft uses the applicable version at the start of the first payable day. An increment effective later in the month starts in the following payroll period. The first active salary structure may begin mid-month.
- Calendar-day proration uses inclusive joining, first structure and employment end dates. With proration disabled, an eligible month uses the full configured amount.
- An approved advance affects balances after a disbursement is recorded. The schedule divides that amount across fixed monthly installments, with the remainder in the final installment.
- Drafts and partial salary payments reserve or describe recovery without posting it. Final salary payment or a zero-net approved settlement posts recovery. Reversal reopens the balance and appends a matching recovery reversal.
- Salary payable and salary cash payments use their own balance. Advance disbursements and recoveries use a separate balance. Subsidies, taxes, and statutory calculations require school policy before rollout.
- Staff attendance and approved leave are stored separately from student attendance. They do not automatically deduct salary.
- The per-teacher MongoDB aggregate keeps linked mutation, recovery and audit data under one tenant key. The index prevents duplicate aggregates and the transaction prevents duplicate monthly rows and overpayments. Plan archival or normalization for large retention windows before wide rollout.

## Remaining scope

[ ] Confidential payment account details and proof attachments with signed private storage.  
[ ] Bulk recording and bulk slip downloads, cross-teacher daily attendance and export, advanced reports and pagination.  
[ ] Standalone advance repayments, advance disbursement reversal, amount-level custom recovery schedules and cancellation.  
[ ] Working-days or fixed-divisor proration, statutory calculations, and previewed attendance-based deductions.  
[ ] Scheduled reminders, external notifications, and accounting-provider integration.  
[ ] Production backups, monitoring, retention and school-specific rollout verification.

