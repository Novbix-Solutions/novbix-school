# Testing report

## Passed against a temporary MongoDB server

`npm test` exercised the Express API in a dedicated MongoDB test database. The completed run included these assertions.

- Real school onboarding resumes, refuses incomplete activation, and starts one exact 30-day trial. New schools start without fictional records.
- Authentication rejects anonymous calls and cross-site mutation, and teacher/student credentials require a password change on first use. Updating a password invalidates the earlier session. Principal-issued resets, deactivation, reactivation, and rejection of cross-school account actions passed.
- Records, attendance, reports, vouchers, and proofs are scoped by school, section and role. Student access to another student's voucher and a draft result was rejected.
- Excel template download, Excel preview and commit, CSV import and duplicate rejection passed.
- Attendance submission is duplicate-safe. An unauthorized correction is rejected, and principal correction records the reason and former entries.
- Per-section monthly voucher generation previews and commits without generating duplicates. Fee payments cover partial and full payments, reject overpayment, and produce authorized voucher PDFs.
- Publishing results unlocks scoped PDF report cards. Homework, internal concerns, student-facing remarks and monthly reports were checked.
- Expired-school authorization returns a restriction without deleting records. Platform MFA rejects invalid and replayed codes. A verified proof restores subscription access and yields a receipt. Duplicate approvals and cross-school reuse of the same verified payment reference are rejected.
- The larger showcase seed was checked through its API for 100 students, six classes, eight sections, 80 registers, 100 vouchers and eight homework records.

A headless Edge pass exercised the branded landing page, trial registration, section creation, school activation, teacher account creation, the subscription page, the administrator MFA form, and a 390 px viewport. Manual payment verification in this suite used fictional fixtures. No bank transaction, external mail, SMS, or WhatsApp delivery was performed.

The final production build passed and the production dependency audit reported zero known vulnerabilities. ExcelJS uses a targeted patched UUID override. Excel import and template downloads were retested after that change.

## Reproduction

Start the API with a disposable database whose name begins with `novbix_test_`. Set the following variables in the terminal that runs `npm test`.

| Variable | Test behavior |
| --- | --- |
| `TEST_API_URL` | URL of the running test Express API |
| `TEST_MONGODB_URI` and `TEST_MONGODB_DB` | Same connection and database used by the test API. Allows a fixture to expire its trial. |
| `TEST_PLATFORM_ENABLED=true` | Runs the manual verification and MFA assertions |
| `TEST_PLATFORM_EMAIL`, `TEST_PLATFORM_PASSWORD`, `TEST_PLATFORM_TOTP_SECRET` | Fictional credentials matching the test server's platform environment. The secret is hex. |

The server must also have one configured manual payment method for the platform test. The test runner skips integration when no test URL is configured. Platform code replay protection is persistent, so a second platform run in the same 30-second window needs a fresh code or database.

## Limits

The suite does not constitute a production security audit. Commercial deployment, email recovery, external providers, storage migration, backups and restore, sustained load, and unsupported modules in the checklist were not verified.



## Shift and profile verification

The MongoDB integration suite passed separate Boys and Girls shifts, duplicate section rejection, legacy single-section account behavior, multiple teacher assignments and removal of access after reassignment. It also passed principal-only profile access, CNIC field validation, individual fee overrides, waived fees and preservation of previously issued voucher amounts. In Edge, shift creation, multiple assignment selection, teacher profile editing, student fee entry and the 390 px layout passed.

## Payroll verification

The payroll suite ran against an isolated MongoDB replica set. It verified that two simultaneous attempts at the final salary payment yield one successful settlement and one rejected overpayment. The suite also checked that partial payment does not settle advance recovery, a reversal restores the advance balance, and other teachers, students and other schools cannot read restricted records. Authorized salary-slip and receipt PDFs and Excel reports passed. The unit suite covers effective-dated structures, prorated joining, protected approvals, recurring and one-time additions, installment rounding, role restrictions and approved leave without implicit wage deductions. A startup check generated two due draft periods from persisted settings and found eight separately seeded fictional teacher payroll records.

To reproduce, run the API against a disposable replica set database and set `TEST_API_URL`, `TEST_MONGODB_URI`, `TEST_MONGODB_DB` and `TEST_PAYROLL_ENABLED=true` before `npm test`.
The final suite passed all eight tests. Edge on the local replica-set setup verified principal navigation, salary structure creation, preview, draft generation and the mobile viewport.
