# Novbix School

**Smart School Management, Made Simple.**  
A product of Novbix IT Solutions.

Novbix School is a school management SaaS application for Pakistani schools. The current release supports a fictional showcase and registered MongoDB schools with principal, teacher, and student access. The production build is available for local verification. See [Feature checklist](FEATURE_CHECKLIST.md) for the remaining release work.

## Local development

Install Node.js 22 or later and run these commands from the project folder.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open [the landing page](http://localhost:3000). Set `MONGODB_URI` in `.env.local` to a running MongoDB server or Atlas connection string before registering a school. The built-in fictional demo can run locally with file storage for presentations. Real registration and new school data require MongoDB.

For local development, `http://localhost:3000` and `http://127.0.0.1:3000` both work with `APP_ORIGIN=http://localhost:3000`. If you use a different port, update `APP_ORIGIN` and restart the app. Production requires the exact public HTTPS origin.

## School setup and showcase

- **Live demo** opens the fictional **Bright Future School**. Sign out to switch roles and follow an attendance register, fee voucher, or published result between portals.
- **Start free trial** registers a real school in an empty MongoDB workspace. Add a class and section in **School setup**, then use **Profile** to save the school information and academic session and activate the trial.
- **Students** and **Teachers** contain separate directories with search and section filters. Use **Add student** or **Add teacher** to open the account dialog. Excel and CSV import is available in **Students**. Share the school code from **Profile** and the generated temporary credentials privately. The teacher or student sets a new password at first sign-in.
- **Fees** lets a principal configure a monthly charge by section, preview the upcoming vouchers, and generate them. Record payments against the voucher and download the PDF.
- **Results** lets the teacher enter marks and the principal publish them. Students can download their published report card. **Homework**, **Student concerns**, and **Reports** showcase school activity by role.

### Separate shifts and school profiles

In **School setup**, add separate section entries for groups that share a class and section name. For example, add Class 7 / A / Morning / Boys and Class 7 / A / Afternoon / Girls. Use **Edit section** to add a shift label to an existing section while keeping its roster and records.

In **Teachers**, select every class/section/shift that the teacher is assigned. In **Students**, select one class/section/shift when adding a student. Use **Edit profile** to update details or a teacher's assignments. Profile contact details, identity numbers and salary amounts are available through the principal's account only.

A student fee left blank uses the section rate. An individual amount overrides that rate when generating monthly vouchers. Use 0 to waive the monthly fee. Changes apply to future vouchers and preserve existing invoices. The teacher's monthly salary is a profile amount.

### Larger fictional dataset

Choose a fresh MongoDB database named `novbix_demo` or `novbix_demo_<suffix>`. Set `MONGODB_DB` to that database and `ENABLE_DEMO=true`, then run `npm run seed:demo` **before** starting the app. The seed creates 100 fictional students, six classes, eight sections, eight teacher fixtures, and school records. The role chooser has one shared teacher login for this dataset. The seed is development-only and preserves an existing dataset. Keep the showcase database separate from school accounts.

### Platform and manual payments

Open `/platform` after configuring `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD` (at least 16 characters), and `PLATFORM_TOTP_SECRET_HEX` (at least 20 random bytes as hex). Enroll the same secret in an authenticator, Base32 encoded if the authenticator expects it, using a 30-second period, six digits, and HMAC-SHA1. Keep password and seed in deployment secrets. Configure payment instructions with `PAYMENT_BANK_TRANSFER`, `PAYMENT_JAZZCASH`, or `PAYMENT_EASYPAISA`.

The principal can submit a transaction reference and PNG or JPEG proof. The platform administrator checks the actual transaction externally before recording a verification decision. Approved payments extend access and generate a receipt. No automated gateway or external payment transaction occurs.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js and Express |
| `npm run build` | Build the Next.js production frontend |
| `npm start` | Run the built frontend and Express on one machine |
| `npm run start:api` | Run only Express using deployment environment variables |
| `npm run seed:demo` | Create the larger dataset in a separate development MongoDB database |
| `npm test` | Run the integration suite against `TEST_API_URL` when configured |

See [Testing report](TESTING_REPORT.md) for database, expiry and platform test configuration.

## Deployment preparation

Set `NODE_ENV=production`, `APP_ORIGIN` to the public HTTPS frontend origin, `MONGODB_URI` to the production connection string, and `MONGODB_DB` to the intended database. If the backend is separate, bind `API_HOST=0.0.0.0` on the backend host and set the allocated `API_PORT`. Set `API_UPSTREAM` to the backend endpoint when building the frontend. Browser API calls go through the same-origin Next.js proxy. Keep demo disabled on the school deployment. Configure managed backups and test a restore into a separate database before onboarding schools.

The [API](API_DOCUMENTATION.md), [database schema](DATABASE_SCHEMA.md), and [development plan](DEVELOPMENT_PLAN.md) describe implemented behavior and the next implementation phases. Hosting, external email, messaging, storage, and recovery drills have yet to be verified.


## Teacher payroll

Open **Payroll Management** as an activated principal or **My Salary** as a teacher. Live writes require Atlas or a transaction-capable replica set. **Salary structures** uses the amount from the teacher profile as a starting suggestion. Confirm a structure before payroll generation. For onboarding, settlement rules, the development seed and pending features, see [Payroll implementation plan](PAYROLL_IMPLEMENTATION_PLAN.md).
