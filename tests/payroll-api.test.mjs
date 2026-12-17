import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.TEST_API_URL
const suite = process.env.TEST_PAYROLL_ENABLED === 'true' && base
function actor() {
  let cookie
  return async (path, method = 'GET', body) => {
    const response = await fetch(new URL('/api/v1/' + path, base), {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    })
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    return { status: response.status, data: response.headers.get('content-type')?.includes('json') ?
      await response.json() : Buffer.from(await response.arrayBuffer()) }
  }
}
async function check(request, status, ...args) {
  const response = await request(...args)
  assert.equal(response.status, status, args[0] + ' ' + JSON.stringify(response.data))
  return response.data
}

test('replica-set payroll enforces ownership, posts one concurrent settlement, downloads PDFs and reverses recovery', { skip: !suite, timeout: 90000 }, async () => {
  const principal = actor()
  const other = actor()
  const teacher = actor()
  const student = actor()
  const create = async (request, name) => {
    await check(request, 201, 'register', 'POST', { name: 'Test Principal', schoolName: name, email: randomUUID() + '@example.test', password: 'Principal-Payroll42!' })
    const section = await check(request, 201, 'sections', 'POST', { grade: 'Class 1', section: 'A' })
    await check(request, 200, 'onboarding', 'PUT', { activate: true, profile: { address: 'Test street', phone: '03000000000' },
      academic: { name: 'Year', start: '2026-01-01', end: '2027-01-01' } })
    const { schoolCode } = await check(request, 200, 'onboarding')
    return { schoolCode, sectionId: section.section.id }
  }
  const school = await create(principal, 'Payroll QA Fictional School')
  await create(other, 'Payroll QA Other School')
  const add = (identifier, role) => check(principal, 201, 'memberships', 'POST', { role, name: identifier, identifier, sectionId: school.sectionId })
  const td = await add('finance-teacher', 'teacher')
  const pupil = await add('finance-student', 'student')
  await add('additional-teacher', 'teacher')
  const login = async (request, credential) => {
    const data = { schoolCode: school.schoolCode, identifier: credential.identifier }
    await check(request, 200, 'login', 'POST', { ...data, password: credential.initialPassword })
    await check(request, 200, 'change-password', 'POST', { currentPassword: credential.initialPassword, newPassword: 'Updated-Payroll45!' })
    await check(request, 200, 'login', 'POST', { ...data, password: 'Updated-Payroll45!' })
  }
  await login(teacher, td)
  await login(student, pupil)
  const dashboard = () => check(principal, 200, 'payroll/dashboard')
  const model = await dashboard()
  assert.equal(model.writable, true)
  const id = model.teachers.find(t => t.name === 'finance-teacher').id
  const otherId = model.teachers.find(t => t.name === 'additional-teacher').id
  const endpoint = 'payroll/teachers/' + id
  const now = model.today
  const month = now.slice(0,7)
  const command = (request, status, action, values = {}) =>
    check(request, status, endpoint, 'POST', { key: randomUUID(), action, ...values })
  await check(student, 403, 'payroll/dashboard')
  await check(other, 404, endpoint + '/slips/missing')
  await check(teacher, 404, 'payroll/teachers/' + otherId + '/slips/missing')
  await command(teacher, 403, 'structure', {})
  await command(principal, 200, 'structure', { effective: month + '-01', employment: 'Full-time', basic: 2500000, payDay: 25, method: 'Cash' })
  await command(teacher, 200, 'request', { amount: 1000000, reason: 'Test advance' })
  const state = () => dashboard().then(x => x.teachers.find(t => t.id === id))
  const advanceId = (await state()).advances[0].id
  await command(principal, 200, 'approve-request', { id: advanceId, amount: 800000, reason: 'Approved in part' })
  await command(principal, 200, 'disburse', { id: advanceId, amount: 800000, count: 2, month, method: 'Cash' })
  const generate = { month, teacherIds: [id], confirm: true }
  assert.equal((await check(principal, 200, 'payroll/generate', 'POST', generate)).result[0].status, 'Created')
  assert.equal((await check(principal, 200, 'payroll/generate', 'POST', generate)).result[0].status, 'Exists')
  const record = (await state()).records[0]
  assert.equal(record.net, 2100000)
  assert.deepEqual((await check(teacher, 200, 'payroll/dashboard')).teachers[0].records, [])
  await check(teacher, 404, endpoint + '/slips/' + record.id)
  await command(principal, 200, 'review', { id: record.id })
  await command(principal, 200, 'approve', { id: record.id })
  await command(principal, 200, 'pay', { id: record.id, amount: 1000000, method: 'Cash' })
  assert.equal((await state()).advances[0].schedule[0].settlement, undefined)
  const attempts = await Promise.all([0,1].map(() => principal(endpoint, 'POST', {
    key: randomUUID(), action: 'pay', id: record.id, amount: 1100000, method: 'Cash',
  })))
  assert.deepEqual(attempts.map(r => r.status).sort(), [200,409])
  const settled = await state()
  assert.equal(settled.records[0].payments.length, 2)
  assert.equal(settled.advances[0].schedule[0].settlement.payrollId, record.id)
  const slip = await check(teacher, 200, endpoint + '/slips/' + record.id)
  assert.equal(slip.subarray(0,4).toString(), '%PDF')
  const paymentId = settled.records[0].payments[1].id
  assert.equal((await check(teacher, 200, endpoint + '/receipts/' + paymentId)).subarray(0,4).toString(), '%PDF')
  await check(other, 404, endpoint + '/receipts/' + paymentId)
  await command(principal, 200, 'reverse', { id: record.id, paymentId, reason: 'Duplicate receipt corrected' })
  assert.equal((await state()).advances[0].schedule[0].settlement, undefined)
  const ledger = await check(teacher, 200, endpoint + '/ledger?month=' + month)
  assert(ledger.entries.some(item => item.type === 'Advance recovery reversal'))
  assert.equal(ledger.entries.at(-1).salaryBalance, 1100000)
  assert.equal(ledger.entries.at(-1).advanceBalance, 800000)
  assert.equal((await check(teacher, 200, endpoint + '/ledger?format=xlsx')).subarray(0,2).toString(), 'PK')
  await check(other, 404, endpoint + '/ledger?format=pdf')
  assert.equal((await check(principal, 200, 'payroll/reports?month=' + month)).subarray(0,2).toString(), 'PK')
})
