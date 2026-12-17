import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import { MongoClient } from 'mongodb'
import { totpAt } from '../server/platform.mjs'
import { isWeekend } from '../shared/attendance-calendar.mjs'

function latestSchoolDay(value) {
  const date = new Date(value + 'T12:00:00Z')
  while (isWeekend(date.toISOString().slice(0, 10))) date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

const base = process.env.TEST_API_URL
const mongodb = process.env.TEST_MONGODB_URI
const database = process.env.TEST_MONGODB_DB
const api = base && new URL('/api/v1/', base)
const suffix = randomUUID().slice(0, 8)
function actor() {
  let cookie
  return async (route, status, method = 'GET', value) => {
    const response = await fetch(new URL(route, api), { method, headers: {
      ...(cookie ? { Cookie: cookie } : {}), ...(value ? { 'Content-Type': 'application/json' } : {}),
    }, body: value && JSON.stringify(value) })
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    if (response.headers.get('content-type')?.includes('json')) {
      const body = await response.json()
      assert.equal(response.status, status, route + ' ' + JSON.stringify(body))
      return body
    }
    assert.equal(response.status, status, route)
    return Buffer.from(await response.arrayBuffer())
  }
}

test('MongoDB school setup, membership, tenant boundaries, attendance, Excel, fees, results and trial expiry', { skip: !api, timeout: 90000 }, async () => {
  const anonymous = actor()
  const principal = actor()
  const other = actor()
  const teacher = actor()
  const student = actor()
  assert.equal((await anonymous('health', 200)).database, 'mongodb')
  await anonymous('school', 401)
  assert.equal((await fetch(new URL('register', api), { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  const register = (request, marker) => request('register', 201, 'POST', { schoolName: 'Integration ' + marker,
    name: 'Test Principal', email: suffix + marker + '@example.test', password: 'Fiction-Principal34!' })
  await register(principal, 'A')
  await register(other, 'B')
  assert.equal((await principal('school', 200)).access.onboarding, true)
  await principal('attendance', 403)
  const save = { profile: { address: 'Test address', phone: '03000000000' }, academic: { name: '2026-2027', start: '2026-08-01', end: '2027-06-01' } }
  await principal('onboarding', 200, 'PUT', { ...save, activate: false })
  assert.equal((await principal('onboarding', 200)).profile.address, 'Test address')
  await principal('onboarding', 400, 'PUT', { ...save, activate: true })
  const section = async (request, name) => (await request('sections', 201, 'POST', { grade: 'Grade 7', section: name })).section
  const a = await section(principal, 'A')
  const b = await section(principal, 'B')
  const foreign = await section(other, 'A')
  await other('onboarding', 200, 'PUT', { ...save, activate: true })
  const trial = await principal('onboarding', 200, 'PUT', { ...save, activate: true })
  const schoolCode = (await principal('onboarding', 200)).schoolCode
  assert.equal(Date.parse(trial.trialEndsAt) - Date.parse(trial.trialStartedAt), 30 * 86400000)
  assert.equal((await principal('onboarding', 200, 'PUT', { ...save, activate: true })).trialEndsAt, trial.trialEndsAt)
  assert.deepEqual((await principal('school', 200)).students, [])
  await principal('memberships', 400, 'POST', { role: 'student', name: 'Foreign', identifier: 'other01', sectionId: foreign.id })
  const initialDate = (await principal('school', 200)).today
  const member = (role, identifier, sectionId) => principal('memberships', 201, 'POST', { role, name: 'Sample ' + role, identifier, sectionId,
    ...(role === 'student' ? { profile: { joiningDate: latestSchoolDay(initialDate) } } : {}) })
  const teacherCredential = await member('teacher', 'teacher01', a.id)
  const studentCredential = await member('student', 'student01', a.id)
  await member('student', 'student02', b.id)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await principal('student-import/template', 200))
  workbook.worksheets[0].addRow(['import01', 'Imported Pupil'])
  const excel = Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64')
  const imported = { sectionId: b.id, format: 'xlsx', file: excel }
  assert.equal((await principal('student-import', 200, 'POST', { ...imported, confirm: false })).rows[0].error, null)
  assert.equal((await principal('student-import', 201, 'POST', { ...imported, confirm: true })).imported, 1)
  assert.match((await principal('student-import', 200, 'POST', { ...imported, confirm: true })).rows[0].error, /Duplicate/)
  const csv = Buffer.from('Admission number,Full name\nimport02,CSV Pupil').toString('base64')
  assert.equal((await principal('student-import', 201, 'POST', { ...imported, file: csv, format: 'csv', confirm: true })).imported, 1)
  const authenticate = async (request, credential) => {
    const basic = { schoolCode, identifier: credential.identifier }
    await request('login', 200, 'POST', { ...basic, password: credential.initialPassword })
    assert.equal((await request('school', 200)).access.mustChange, true)
    await request('operations', 403)
    await request('change-password', 200, 'POST', { currentPassword: credential.initialPassword, newPassword: 'After-Temporary45!' })
    await request('school', 401)
    await request('login', 200, 'POST', { ...basic, password: 'After-Temporary45!' })
  }
  await authenticate(teacher, teacherCredential)
  await authenticate(student, studentCredential)
  const view = await teacher('school', 200)
  assert.equal(view.students.length, 1)
  const pupil = view.students[0].id
  assert.equal((await student('school', 200)).students[0].id, pupil)
  await teacher('attendance?sectionId=' + b.id, 400)
  await teacher('preview-role', 403, 'POST', { role: 'principal' })
  const registerData = { date: latestSchoolDay(view.today), sectionId: a.id, entries: [{ studentId: pupil, status: 'Present' }] }
  assert.match((await teacher('attendance', 400, 'PUT', { ...registerData, date: '2024-01-06' })).error, /weekends/)
  await teacher('attendance', 200, 'PUT', registerData)
  await teacher('attendance', 200, 'PUT', registerData)
  assert.equal((await student('attendance', 200)).records.length, 1)
  assert.equal((await principal('attendance', 200)).records.length, 1)
  assert.equal((await other('attendance', 200)).records.length, 0)
  const month = view.today.slice(0, 7)
  const charge = { studentId: pupil, month, due: month + '-28', amount: 4500 }
  const { voucher } = await principal('vouchers', 201, 'POST', charge)
  await principal('vouchers', 409, 'POST', charge)
  await other('vouchers/' + voucher.id + '/pdf', 404)
  await student('vouchers/' + voucher.id + '/pdf', 200)
  await principal('vouchers/' + voucher.id + '/payments', 201, 'POST', { amount: 1500 })
  await principal('vouchers/' + voucher.id + '/payments', 409, 'POST', { amount: 3001 })
  await principal('vouchers/' + voucher.id + '/payments', 201, 'POST', { amount: 3000 })
  assert.equal((await student('operations', 200)).vouchers[0].payments.reduce((sum, payment) => sum + payment.amount, 0), 4500)
  assert.match((await student('vouchers/' + voucher.id + '/pdf', 200)).subarray(0, 4).toString(), /%PDF/)
  const result = { studentId: pupil, term: 'Final', scores: [84, 87, 94] }
  await teacher('results', 200, 'PUT', result)
  await student('results/' + pupil + '/Final/pdf', 404)
  await principal('results', 200, 'PATCH', result)
  assert.match((await student('results/' + pupil + '/Final/pdf', 200)).subarray(0, 4).toString(), /%PDF/)
  assert.equal((await student('operations', 200)).results.length, 1)
  await other('results/' + pupil + '/Final/pdf', 404)
  await principal('notices', 201, 'POST', { title: 'Test notice', body: 'School announcement' })
  assert.equal((await student('operations', 200)).notices.length, 1)
  await teacher('attendance', 409, 'PUT', { ...registerData, entries: [{ studentId: pupil, status: 'Late' }] })
  await principal('attendance', 200, 'PUT', { ...registerData, reason: 'Paper register correction', entries: [{ studentId: pupil, status: 'Late' }] })
  assert.equal((await principal('attendance', 200)).records[0].corrections.length, 1)
  const billing = { sectionId: b.id, month, confirm: false }
  await principal('monthly-billing', 200, 'PUT', { sectionId: b.id, amount: 2500, dueDay: 12 })
  assert.equal((await principal('monthly-billing/generate', 200, 'POST', billing)).invoicePreview.length, 3)
  assert.equal((await principal('monthly-billing/generate', 201, 'POST', { ...billing, confirm: true })).generated, 3)
  assert.equal((await principal('monthly-billing/generate', 201, 'POST', { ...billing, confirm: true })).generated, 0)
  const otherVoucher = (await principal('operations', 200)).vouchers.find(item => item.studentId !== pupil)
  await student('vouchers/' + otherVoucher.id + '/pdf', 404)
  await teacher('homework', 400, 'POST', { sectionId: b.id, subject: 'English', title: 'Read page 3', description: 'Read quietly', due: view.today })
  await teacher('homework', 201, 'POST', { sectionId: a.id, subject: 'English', title: 'Read page 3', description: 'Read quietly', due: view.today })
  await teacher('concerns', 201, 'POST', { studentId: pupil, category: 'Homework', description: 'Internal principal note' })
  assert.equal((await student('communications', 200)).concerns.length, 0)
  assert.equal((await other('communications', 200)).concerns.length, 0)
  const { id } = (await principal('communications', 200)).concerns[0]
  await principal('concerns/' + id, 200, 'PATCH', { status: 'Published', remark: 'Bring your reading notebook.' })
  const communications = await student('communications', 200)
  assert.equal(communications.concerns[0].remark, 'Bring your reading notebook.')
  assert.equal(communications.concerns[0].description, undefined)
  const report = await student('monthly-report?studentId=' + pupil + '&month=' + month, 200)
  const attendanceReport = registerData.date.startsWith(month) ? report :
    await student('monthly-report?studentId=' + pupil + '&month=' + registerData.date.slice(0, 7), 200)
  assert.equal(attendanceReport.attendance.Late, 1)
  assert.equal(report.results.length, 1)
  assert.equal(report.homework, 1)
  assert.equal(report.outstanding, 0)
  await other('monthly-report?studentId=' + pupil + '&month=' + month, 404)
  const teacherId = (await principal('memberships', 200)).members.find(item => item.identifier === teacherCredential.identifier).id
  const memberPath = 'memberships/' + teacherId
  await other(memberPath, 404, 'PATCH', { action: 'deactivate' })
  await principal(memberPath, 200, 'PATCH', { action: 'deactivate' })
  await teacher('school', 401)
  await teacher('login', 401, 'POST', { schoolCode, identifier: teacherCredential.identifier, password: 'After-Temporary45!' })
  await principal(memberPath, 200, 'PATCH', { action: 'activate' })
  const reset = await principal(memberPath, 200, 'PATCH', { action: 'reset-password' })
  await teacher('login', 200, 'POST', { schoolCode, identifier: reset.identifier, password: reset.initialPassword })
  assert.equal((await teacher('school', 200)).access.mustChange, true)
  if (mongodb && database?.startsWith('novbix_test_')) {
    const client = await MongoClient.connect(mongodb)
    try {
      await client.db(database).collection('workspaces').updateOne({ schoolCode }, { $set: { trialEndsAt: new Date(Date.now() - 1000).toISOString() } })
      await student('attendance', 402)
      await principal('operations', 402)
      assert.equal((await principal('school', 200)).access.expired, true)
      assert.equal((await other('school', 200)).access.expired, false)
      if (process.env.TEST_PLATFORM_ENABLED === 'true') {
        const platform = actor()
        await principal('platform/schools', 401)
        const model = await principal('subscription', 200)
        assert.equal(model.status, 'Expired')
        assert(model.plans.some(item => item.id === 'starter'))
        await student('subscription', 402)
        const proof = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aEioAAAAASUVORK5CYII='
        const claim = { planId: 'starter', method: 'Bank transfer', reference: 'TEST-' + suffix, proof }
        const { payment } = await principal('subscription', 201, 'POST', claim)
        assert.equal(payment.proof, undefined)
        await principal('subscription', 409, 'POST', claim)
        const code = totpAt(Buffer.from(process.env.TEST_PLATFORM_TOTP_SECRET, 'hex'), Math.floor(Date.now() / 30000))
        const login = { email: process.env.TEST_PLATFORM_EMAIL, password: process.env.TEST_PLATFORM_PASSWORD, code }
        await platform('platform/login', 401, 'POST', { ...login, code: 'invalid' })
        await platform('platform/login', 200, 'POST', login)
        await actor()('platform/login', 401, 'POST', login)
        const admin = await platform('platform/schools', 200)
        const school = admin.schools.find(item => item.schoolName === 'Integration A' && item.schoolCode === schoolCode)
        assert.equal(school.subscriptionPayments[0].proof, undefined)
        assert.equal(school.owner, undefined)
        assert.equal(school.roster, undefined)
        const paymentPath = 'platform/schools/' + school.schoolId + '/payments/' + payment.id
        await principal(paymentPath + '/proof', 401)
        assert.equal((await platform(paymentPath + '/proof', 200)).toString('base64'), proof)
        await actor()('attendance', 401)
        await platform(paymentPath, 200, 'PATCH', { status: 'Verified', note: 'Fictional test payment verified' })
        await platform(paymentPath, 409, 'PATCH', { status: 'Verified', note: 'Prevent duplicate approval' })
        assert.equal((await principal('subscription', 200)).status, 'Active')
        assert.equal((await principal('school', 200)).access.expired, false)
        const receipt = 'subscription/' + payment.id + '/receipt'
        await other(receipt, 404)
        assert.equal((await principal(receipt, 200)).subarray(0, 4).toString(), '%PDF')
        await student('attendance', 200)
        const duplicate = await other('subscription', 201, 'POST', claim)
        const otherSchool = (await platform('platform/schools', 200)).schools.find(item => item.subscriptionPayments.some(p => p.id === duplicate.payment.id))
        await platform('platform/schools/' + otherSchool.schoolId + '/payments/' + duplicate.payment.id, 409, 'PATCH',
          { status: 'Verified', note: 'Prevent cross-school reference reuse' })
      }
    } finally { await client.close() }
  }
})

test('shift-separated rosters, teacher assignments, private profiles and individual fees', { skip: !api, timeout: 90000 }, async () => {
  const principal = actor()
  const teacher = actor()
  await principal('register', 201, 'POST', { schoolName: 'Shift Integration School', name: 'Test Principal',
    email: suffix + '-shifts@example.test', password: 'Fiction-Principal34!' })
  const createSection = async (grade, section, shift, audience, status = 201) =>
    (await principal('sections', status, 'POST', { grade, section, shift, audience })).section
  const boys = await createSection('Class 7', 'A', 'Morning', 'Boys')
  const girls = await createSection('Class 7', 'A', 'Afternoon', 'Girls')
  const classOne = await createSection('Class 1', 'B', 'Morning', 'Mixed')
  await createSection('class 7', 'a', 'afternoon', 'Girls', 409)
  const edited = await principal('sections/' + classOne.id, 200, 'PATCH', { grade: 'Class 1', section: 'B', shift: 'First shift', audience: 'Mixed' })
  assert.equal(edited.section.id, classOne.id)
  await principal('onboarding', 200, 'PUT', { profile: { address: 'Test Address', phone: '03000000000' },
    academic: { name: 'Test session', start: '2026-08-01', end: '2027-06-01' }, activate: true })
  const { schoolCode } = await principal('onboarding', 200)
  const joiningDate = latestSchoolDay((await principal('school', 200)).today)
  const createStudent = (name, identifier, sectionId, profile) =>
    principal('memberships', 201, 'POST', { role: 'student', name, identifier, sectionId, profile: { ...profile, joiningDate } })
  const studentCredential = await createStudent('Test Student One', 'shift-one', boys.id, { monthlyFee: 3800, identityNumber: '00000-0000000-0',
    email: 'fictional@example.test', guardianName: 'Test Guardian', guardianPhone: '03001234567' })
  await createStudent('Test Student Two', 'shift-two', boys.id, { monthlyFee: 0 })
  await createStudent('Test Student Three', 'shift-three', girls.id, {})
  await createStudent('Test Student Four', 'shift-four', classOne.id, {})
  const salaryProfile = { monthlySalary: 45000, address: 'Test Street', phone: '03001234567' }
  const temp = await principal('memberships', 201, 'POST', { role: 'teacher', name: 'Test Teacher', identifier: 'shift-teacher',
    sectionIds: [boys.id, classOne.id], profile: salaryProfile })
  await principal('memberships', 400, 'POST', { role: 'teacher', name: 'Wrong Teacher', identifier: 'invalid-shift',
    sectionIds: [boys.id, 'section-from-another-school'] })
  const members = (await principal('memberships', 200)).members
  const teacherId = members.find(item => item.identifier === 'shift-teacher').id
  const studentId = members.find(item => item.identifier === 'shift-one').id
  assert(members.every(item => !item.profile))
  assert.equal((await principal('memberships/' + teacherId, 200)).profile.monthlySalaryMinor, 4500000)
  assert.equal((await principal('memberships/' + studentId, 200)).profile.identityNumber, '0000000000000')
  await principal('memberships/' + studentId, 400, 'PATCH', {
    action: 'edit-profile', name: 'Test Student One', profile: { identityNumber: '123' },
  })
  const login = { schoolCode, identifier: temp.identifier, password: temp.initialPassword }
  await teacher('login', 200, 'POST', login)
  await teacher('change-password', 200, 'POST', { currentPassword: temp.initialPassword, newPassword: 'Updated-Teacher89!' })
  await teacher('login', 200, 'POST', { ...login, password: 'Updated-Teacher89!' })
  let overview = await teacher('school', 200)
  assert.deepEqual(new Set(overview.sections.map(section => section.id)), new Set([boys.id, classOne.id]))
  assert.equal(overview.students.length, 3)
  assert(overview.students.every(item => !item.profile && !item.identityNumber))
  await teacher('memberships/' + teacherId, 403)
  assert.equal((await teacher('operations', 200)).studentFees, undefined)
  const student = actor()
  const studentLogin = { schoolCode, identifier: studentCredential.identifier }
  await student('login', 200, 'POST', { ...studentLogin, password: studentCredential.initialPassword })
  await student('change-password', 200, 'POST', { currentPassword: studentCredential.initialPassword, newPassword: 'Updated-Student89!' })
  await student('login', 200, 'POST', { ...studentLogin, password: 'Updated-Student89!' })
  assert.equal((await student('school', 200)).students.length, 1)
  await student('memberships/' + studentId, 403)
  assert.equal((await student('operations', 200)).studentFees, undefined)
  for (const sectionId of [boys.id, classOne.id]) {
    const entries = overview.students.filter(item => item.sectionId === sectionId).map(item => ({ studentId: item.id, status: 'Present' }))
    await teacher('attendance', 200, 'PUT', { date: latestSchoolDay(overview.today), sectionId, entries })
  }
  await teacher('attendance?sectionId=' + girls.id, 400)
  await principal('memberships/' + teacherId, 200, 'PATCH', { action: 'edit-profile', name: 'Test Teacher', sectionIds: [girls.id], profile: salaryProfile })
  overview = await teacher('school', 200)
  assert.deepEqual(overview.sections.map(item => item.id), [girls.id])
  assert.deepEqual((await teacher('attendance', 200)).records, [])
  const month = overview.today.slice(0, 7)
  await principal('monthly-billing', 200, 'PUT', { sectionId: boys.id, amount: 2500, dueDay: 10 })
  const billing = { sectionId: boys.id, month, confirm: false }
  const preview = await principal('monthly-billing/generate', 200, 'POST', billing)
  assert.deepEqual(preview.invoicePreview.map(item => [item.studentId, item.amount]), [[studentId, 3800]])
  assert.equal((await principal('monthly-billing/generate', 201, 'POST', { ...billing, confirm: true })).generated, 1)
  await principal('memberships/' + studentId, 200, 'PATCH', { action: 'edit-profile', name: 'Test Student One', profile: { monthlyFee: 4200 } })
  const operations = await principal('operations', 200)
  assert.equal(operations.studentFees[studentId], 4200)
  assert.equal(operations.vouchers[0].amount, 3800)
})
