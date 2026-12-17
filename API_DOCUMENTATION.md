# API documentation

Use `/api/v1`. The existing `/api` paths remain compatible with the original demo. All authenticated routes use a SameSite HTTP-only cookie, with Secure enabled for a production server. The platform administrator uses a separate cookie. JSON errors use `{ "error": "message" }`. Common status codes are 400 validation, 401 missing or invalid session, 402 expired school access, 403 insufficient permissions, 404 unavailable record, 409 conflict, and 429 rate limiting.

| Method and path | Access and behavior |
| --- | --- |
| GET `/health` | Backend and selected data store status |
| POST `/register` | Principal name, school name, email and password. Creates an empty MongoDB school and session |
| POST `/login` | Principal email/password or member schoolCode/identifier/password |
| POST `/logout`, POST `/change-password` | Revoke current session or change password and invalidate previous sessions |
| GET `/school` | Scoped school, user, section and student summary. Restricted sessions receive access status without rosters |
| GET/PUT `/onboarding`, POST `/sections` | Principal school profile, academic dates, section creation and one-time activation |
| GET/POST `/memberships`, PATCH `/memberships/:id` | Principal teacher and student account administration, first-use credentials, deactivation/reactivation and password reset |
| GET `/student-import/template`, POST `/student-import` | Principal Excel template. Send sectionId, format, base64 file and a confirm flag to preview or commit |
| GET/PUT `/attendance` | Read scoped registers. Teacher submits complete register. Principal corrections require a reason |
| GET `/operations`, POST `/admissions`, PATCH `/admissions/:id` | Scoped module state, admissions capture and decision |
| GET/PUT `/monthly-billing`, POST `/monthly-billing/generate` | Principal fee configuration per section, preview and duplicate-safe manual generation |
| POST `/vouchers`, POST `/vouchers/:id/payments`, GET `/vouchers/:id/pdf` | Fee voucher, authorized PDF, recorded manual payment with amount and reference validation |
| PUT/PATCH `/results`, GET `/results/:studentId/:term/pdf` | Teacher marks, principal publishing and authorized published report cards |
| POST `/notices`, GET `/communications` | School notice, section-specific homework and scoped concerns |
| POST `/homework`, POST `/concerns`, PATCH `/concerns/:id` | Teacher homework and confidential concern. Principal review can publish a separate student-facing remark |
| GET `/monthly-report?studentId=...&month=YYYY-MM` | Scoped monthly summary of attendance, published results, homework, remarks and fee status where authorized |
| GET/POST `/subscription`, GET `/subscription/:id/receipt` | Principal plan selection, PNG/JPEG proof and reference submission, billing history and verified PDF receipts |
| POST `/platform/login`, POST `/platform/logout` | Platform login with password and one-time authenticator code |
| GET `/platform/schools`, PUT `/platform/plans/:id` | Platform counts, safe school metadata, collected subscription amounts, plan configuration |
| GET `/platform/schools/:schoolId/payments/:id/proof`, PATCH `/platform/schools/:schoolId/payments/:id` | Platform-only payment proof download and verification decision with mandatory note |

For the isolated historical demo, POST `/preview-role` remains available to legacy trial owners with fictional data. Registered schools use independently authenticated teacher and student memberships.


## Shifts and profile editing

- Section creation and PATCH `/sections/:id` accept grade, section, optional shift, and audience (Mixed, Boys or Girls).
- Account creation accepts sectionIds for teachers and sectionId for students. The optional profile supports contact, identity, guardian or employment fields and role-appropriate PKR amounts.
- GET `/memberships/:id` returns one private profile to its school principal. PATCH with action `edit-profile` replaces the profile and updates the teacher's section assignments. Student enrollment stays in its existing section.

## Payroll

- GET `/payroll/dashboard` returns role-scoped salary structures, payroll records, advances, staff attendance, leave and private activity.
- PUT `/payroll/settings` configures automatic draft generation, calendar proration and advance limits.
- POST `/payroll/generate` accepts month, optional teacherIds and confirm. Omit teacherIds for all active teachers.
- POST `/payroll/teachers/:id` applies a named action with a stable request key. Monetary values use integer PKR minor units. Principals can create structures, adjust/review/approve drafts, record payments, reverse payroll payments, approve or disburse advances, reschedule recovery, and manage staff attendance and leave. Teachers can request their own advance or leave.
- GET `/payroll/teachers/:id/slips/:recordId`, GET `/payroll/teachers/:id/receipts/:paymentId` provide authorized PDFs.
- GET `/payroll/teachers/:id/ledger` supports month and format (JSON default, pdf or xlsx). GET `/payroll/reports?month=YYYY-MM` exports the principal monthly Excel report.

The APIs infer the tenant from the current authenticated workspace and require a replica set or sharded deployment for payroll writes.
