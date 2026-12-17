# Feature checklist

Checked items passed the verification described in [Testing report](TESTING_REPORT.md). An unchecked phase remains open even if parts of it work.

## Phase 1. Foundation
- [x] Novbix School branding, original landing layout, three school roles and a separate platform sign-in.
- [x] MongoDB-backed registration, sessions, first-login password changes, school scope, sign-in deactivation/reactivation, principal-issued password resets, and basic resumable onboarding.
- [ ] Full onboarding wizard, secure recovery, email verification, persistent authentication audit and cluster-wide rate limits.

## Phase 2. School records
- [x] Create classes and sections and section-specific teacher/student accounts.
- [x] Excel and CSV template, preview, duplicate rejection, import and temporary credentials.
- [ ] Full student/teacher profiles, configuration of classes and subjects, more than one assignment per teacher, archive/transfer/promotion with enrollment history, student exports/search/pagination.

## Phase 3. Attendance
- [x] Teacher register, principal review, student history, duplicate-safe submission, principal correction reason and history.
- [ ] Saved drafts, correction requests, configurable workdays/holidays and late/leave rules, alerts, and attendance Excel import.

## Phase 4. Fees
- [x] Monthly amount and due day per section, manual bulk preview and generation, manual payment methods, balance validation and scoped voucher PDFs.
- [ ] Recurring job scheduler, multiple fee heads and discounts, reversals, detailed ledger, student payment receipts and financial exports.

## Phase 5. Results
- [x] Fixed-term marks entry, reviewed publication, student visibility rules and report card PDFs.
- [ ] Configurable exams, grading, draft/submission workflow, subject-level assignments, Excel marks import and transcript reporting.

## Phase 6. Communications
- [x] School notices, section homework, private concerns, approved student remarks and monthly summary.
- [ ] Attachments, homework completion, notifications, targeted announcement scheduling and a full activity timeline.

## Phase 7. SaaS business
- [x] One-time 30-day trial, server-side expiry, configurable monthly plans and proof-based manual approval.
- [x] Separate MFA platform sign-in, safe school summary, private proof delivery, duplicate payment protection, restored entitlement and subscription receipt.
- [ ] Yearly plans, audited trial extensions and suspension actions, revenue and support views, proof retention and migration to private storage, reminders, authorized expired-school exports.

## Phase 8. Verification and release
- [x] Production build, MongoDB integration, Edge registration/setup and mobile checks, fictional 100-student MongoDB seed.
- [ ] Reviewed production deployment, complete automated browser coverage, formal access/privacy audit, incident monitoring, backup restore drill and repeatable isolated demo reset.

## Phase 9. Additional features
- [ ] Timetables, calendar, WhatsApp adapter, SMTP integration, charts, PWA and localization.


## Teacher payroll

- [x] Core payroll transactions, private role access, salary PDFs, ledger exports, and test replica-set verification.
- [ ] Expanded payroll release scope. See [Payroll implementation plan](PAYROLL_IMPLEMENTATION_PLAN.md).
