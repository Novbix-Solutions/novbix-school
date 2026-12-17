# Novbix School development plan

The repository uses Next.js App Router, React, Express and the native MongoDB driver. The landing, role chooser, attendance, admissions, fees, results and notices already work in the showcase. Keep the existing UI and API behavior for the fictional demo. The main risks in the starting project are process-local sessions, shared fixture identities, missing employee and student accounts, no subscription enforcement, and aggregate documents that need redesign before larger schools are onboarded.

| Phase | Delivery |
| --- | --- |
| 1 | Rename the product, separate real registrations from the demo, establish MongoDB sessions, secure school identities and onboarding, enforce trial expiry |
| 2 | Build classes, sections, subject assignments, academic sessions, teacher and student profiles, and validated bulk import |
| 3 | Add attendance drafts, confirmations, corrections, calendar rules, reports and export |
| 4 | Add fee structures, recurring invoices, receipts, PDF vouchers, payment audit and ledger |
| 5 | Add configurable examinations, mark submission, result approval and PDF report cards |
| 6 | Add private student concerns, homework, targeted notices and monthly reports |
| 7 | Add platform administration, MFA, configurable plans and manually verified subscription payments |
| 8 | Add representative seed data, accessibility and regression tests, monitoring, backup and deployment verification |
| 9 | Expand timetable, calendars, messaging integrations and analytics |

Keep existing demo data isolated. Migrate legacy school records explicitly after backups, and require MongoDB for real registration. Use versioned routes and verify authorization and persistence before checking off each phase.

## Continuation

Start with the academic data model and an explicit MongoDB migration in a new test database. Introduce tenant-indexed academic years, courses/subjects, and multi-section teacher assignments. Preserve existing section IDs and write migration tests before switching the roster and attendance queries. Then implement full enrollment history and teacher/student profile management. In parallel with future release preparation, replace embedded proofs with a private object store and add recovery, an authentication audit, and cluster-wide throttling. Keep Phase 9 behind those release prerequisites.
