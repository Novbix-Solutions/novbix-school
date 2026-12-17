# Database schema

The backend uses the existing native MongoDB driver. Workspace identity comes from the authenticated session. A school code is resolved on member login only. A client cannot choose the current school by submitting a school ID.

| Collection | Contents and indexes |
| --- | --- |
| `workspaces` | One aggregate for each existing trial or registered school. New schools have a UUID `schoolId`, a unique school code, owner password hash/salt/version, profile, academic dates, activation dates, sections, members, students, attendance, admissions, vouchers, results, notices, homework, concerns and subscription history. A sparse unique index protects each school code and school ID. |
| `sessions` | SHA-256 digest of the session token, minimal account identity, optional legacy preview role, and expiration as a BSON date. TTL index removes expired documents. The API checks expiry independently. |
| `subscriptionPlans` | Plan ID, name, monthly price in integer minor units, student limit, and availability. The default plans are inserted only when missing. |
| `platformState` | Last used authenticator step for administrator code replay protection. |
| `settings` | The isolated showcase roster, sections, attendance seed, and setup date. |
| `attendance` | Historical showcase registers, with a unique date-and-section index. Registered school attendance lives in the workspace aggregate. |

Real operational records are scoped under their workspace and carry the school ID. Workspace updates use an optimistic revision comparison and atomic MongoDB document replacement. Monthly invoice uniqueness, overpayment prevention, confirmed import uniqueness, and subscription approval are checked inside the update. New finance amounts retain a whole-rupee compatibility field and an integer minor-unit field. A sparse unique multikey index prevents a verified subscription reference from being accepted across two schools.

Password hashes, session records, private concern descriptions, and proof attachments are omitted from general scoped responses. The platform school list projects counts and subscription metadata rather than student records.

## Evolution and backups

This release keeps the existing workspace aggregate for compatibility. Aggregate growth, embedded proof payloads and whole-document updates make it inappropriate as a long-term model for large schools. Before commercial rollout, split records into indexed collections with compound `schoolId` keys, migrate behind the existing service layer, and move attachments to private object storage. Preserve revision and history records and verify each migration on a backup restored to a separate database.

## Shift and profile fields

Sections retain stable IDs and optionally store a custom shift and a student group (Boys, Girls or Mixed). Within the school, class, section, shift and group together identify the section. A teacher membership can store multiple section IDs. Legacy teacher memberships use their existing single section until edited. A student's enrollment still points to one section.

Optional account contact details, identity numbers, guardian information and compensation fields are stored in the principal-only membership profile. Monthly salary and fees use integer minor units. An explicit zero student fee waives monthly generation. Existing vouchers retain their issued totals.

## Teacher payroll

`teacherPayroll` stores one financial aggregate per school and teacher. A compound unique index covers `schoolId` and `teacherId`. Salary structure versions, monthly snapshots, payments, requests, disbursements, installments, actual recoveries, staff attendance, leave and audit records are embedded. Financial mutations use MongoDB transactions with majority writes. The single aggregate serializes updates for a teacher, including generation and concurrent final settlement. Ledger balances are derived from posted entries. The optional payroll settings are on the school workspace. The read-only demo uses a separate MongoDB database and a dedicated seed tenant key.
