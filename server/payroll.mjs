import { randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import { fail } from './school.mjs'
import { accessEnd } from './platform.mjs'
import { applyPayroll, draftFor, effectAt, emptyPayroll, isMonth, outstanding, paid } from './payroll-engine.mjs'
import { download, header } from './documents.mjs'

const pkr = amount => 'PKR ' + (amount / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })
const demo = req => req.workspaceId === 'demo' && Array.isArray(req.workspace.payrollDemoTeachers)
const schoolKey = req => demo(req) ? 'demo-payroll' : req.workspace.schoolId
const activityLabels = {
  request: 'Advance requested', 'approve-request': 'Advance approved', 'reject-request': 'Advance rejected',
  disburse: 'Advance disbursement recorded', generate: 'Payroll draft generated', approve: 'Salary slip published',
  pay: 'Salary payment recorded', reverse: 'Salary payment reversed', reschedule: 'Advance recovery rescheduled',
  'leave-request': 'Leave requested', 'approve-leave': 'Leave approved', 'reject-leave': 'Leave rejected',
}
function ledgerFor(state) {
  const entries = []
  for (const record of state.records.filter(row => row.approval === 'Approved')) {
    entries.push({ id: record.id, date: record.approvedOn, period: record.month, type: 'Salary approved', salaryDelta: record.net, advanceDelta: 0 })
    for (const payment of record.payments) {
      entries.push({ id: payment.id, date: payment.date, period: record.month, type: 'Salary payment', salaryDelta: -payment.amount, advanceDelta: 0 })
      if (payment.reversal) entries.push({ id: payment.id + ':reversal', date: payment.reversal.date, period: record.month, type: 'Payment reversal', salaryDelta: payment.amount, advanceDelta: 0 })
    }
  }
  for (const advance of state.advances) {
    for (const payment of advance.disbursements) entries.push({ id: payment.id, date: payment.date,
      period: payment.date.slice(0, 7), type: 'Advance disbursed', salaryDelta: 0, advanceDelta: payment.amount })
    for (const item of advance.schedule) {
      for (const [index, event] of (item.recoveryEvents || []).entries()) entries.push({ id: item.id + ':' + index, date: event.date,
        period: item.month, type: event.reversed ? 'Advance recovery reversal' : 'Advance recovered', salaryDelta: 0,
        advanceDelta: event.reversed ? item.amount : -item.amount })
      if (item.settlement && !item.recoveryEvents?.length) entries.push({ id: item.id, date: item.settlement.date, period: item.month,
        type: 'Advance recovered', salaryDelta: 0, advanceDelta: -item.amount })
    }
  }
  let salaryBalance = 0
  let advanceBalance = 0
  return entries.sort((a,b) => a.date.localeCompare(b.date)).map(entry => ({
    ...entry, salaryBalance: salaryBalance += entry.salaryDelta, advanceBalance: advanceBalance += entry.advanceDelta,
  }))
}
const hr = req => {
  if ((!req.workspace.schoolId && !demo(req)) || !['principal', 'teacher'].includes(req.user.role)) throw fail(403, 'Payroll is available to registered principals and teachers.')
}
const principal = req => {
  hr(req)
  if (req.user.role !== 'principal') throw fail(403, 'A principal account is required.')
}

export async function installPayroll(app, db, client, operations, today) {
  const collection = db?.collection('teacherPayroll')
  if (collection) await collection.createIndex({ schoolId: 1, teacherId: 1 }, { unique: true })
  const topology = collection ? await db.command({ hello: 1 }) : null
  const writable = Boolean(topology && (topology.setName || topology.msg === 'isdbgrid'))
  const scope = (schoolId, teacherId) => ({ schoolId, teacherId })
  const read = async (schoolId, teacherId) => await collection?.findOne(scope(schoolId, teacherId)) || emptyPayroll()
  function requireWrites() {
    if (!writable) throw fail(503, 'Payroll writes require a transaction-capable MongoDB deployment.')
  }
  function requireSchoolWrites(req) {
    if (demo(req)) throw fail(403, 'Showcase payroll is read-only.')
    requireWrites()
  }

  async function write(workspace, teacher, command, actor) {
    requireWrites()
    const key = scope(workspace.schoolId, teacher.id)
    // Initialize outside the transaction. The unique index handles simultaneous first use.
    try { await collection.updateOne(key, { $setOnInsert: { ...key, ...emptyPayroll() } }, { upsert: true }) }
    catch (error) { if (error.code !== 11000) throw error }
    return client.withSession(session => session.withTransaction(async () => {
      const current = await collection.findOne(key, { session, projection: { _id: 0 } })
      const next = applyPayroll(current, teacher, command, actor, today(), workspace.payrollSettings)
      if (current === next) return false
      await collection.replaceOne(key, next, { session })
      return true
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }))
  }

  const teacherFor = (req, id) => {
    hr(req)
    const requested = req.user.role === 'teacher' ? (demo(req) ? 'payroll-demo-1' : req.user.memberId) : id
    if (id && id !== requested) throw fail(404, 'Teacher could not be found.')
    const teacher = (demo(req) ? req.workspace.payrollDemoTeachers : req.workspace.members)
      .find(member => member.role === 'teacher' && member.id === requested)
    if (!teacher) throw fail(404, 'Teacher could not be found.')
    return teacher
  }
  const teachersFor = req => {
    hr(req)
    return req.user.role === 'teacher' ? [teacherFor(req)] : (demo(req) ? req.workspace.payrollDemoTeachers : req.workspace.members).filter(member => member.role === 'teacher')
  }
  const actingUser = req => ({ id: req.user.memberId || 'principal', name: req.user.name, role: req.user.role })

  app.get('/api/payroll/dashboard', async (req, res) => {
    const teachers = teachersFor(req)
    const isTeacher = req.user.role === 'teacher'
    const states = await Promise.all(teachers.map(async person => {
      const state = await read(schoolKey(req), person.id)
      return { id: person.id, name: person.name, active: person.active !== false,
        salarySuggestion: isTeacher ? undefined : person.profile?.monthlySalaryMinor,
        joiningDate: person.profile?.joiningDate, structures: state.structures,
        records: state.records.filter(record => !isTeacher || record.approval === 'Approved'), advances: state.advances,
        attendance: state.attendance || [], leave: state.leave || [],
        activity: state.audit.filter(entry => activityLabels[entry.action] && (!isTeacher || entry.action !== 'generate')).slice(-30)
          .map(entry => ({ at: entry.at, label: activityLabels[entry.action] })),
        ...(isTeacher ? {} : { audit: state.audit.slice(-30).map(({ key, ...entry }) => entry) }),
      }
    }))
    res.json({ teachers: states, writable: writable && !demo(req), demo: demo(req), today: today(), settings: req.workspace.payrollSettings || { generationDay: 1, proration: 'Calendar days' } })
  })
  app.put('/api/payroll/settings', async (req, res) => {
    principal(req)
    requireSchoolWrites(req)
    const { generationDay, proration, automatic, maxAdvance = 0, maxPercent = 0, maxActive = 0, maxInstallments = 0 } = req.body || {}
    if (!Number.isInteger(generationDay) || generationDay < 1 || generationDay > 28 ||
      !['Calendar days', 'None'].includes(proration) || typeof automatic !== 'boolean') throw fail(400, 'Enter a generation day and proration policy.')
    if ([[maxAdvance, 1000000000], [maxPercent, 100], [maxActive, 100], [maxInstallments, 60]]
      .some(([value, limit]) => !Number.isSafeInteger(value) || value < 0 || value > limit)) throw fail(400, 'Enter valid advance limits.')
    await operations.change(req.workspaceId, state => ({ ...state, payrollSettings: { generationDay, proration, automatic,
      maxAdvance, maxPercent, maxActive, maxInstallments,
      startMonth: state.payrollSettings?.startMonth || today().slice(0, 7) } }))
    res.json({ ok: true })
  })
  app.post('/api/payroll/generate', async (req, res) => {
    principal(req)
    const { teacherIds, month, confirm } = req.body || {}
    if (!isMonth(month) || typeof confirm !== 'boolean' || (teacherIds !== undefined &&
      (!Array.isArray(teacherIds) || teacherIds.some(id => typeof id !== 'string')))) throw fail(400, 'Choose a month and teachers.')
    const teachers = teacherIds ? [...new Set(teacherIds)].map(id => teacherFor(req, id)) : teachersFor(req).filter(t => t.active !== false)
    if (confirm) requireSchoolWrites(req)
    const result = []
    for (const teacher of teachers) {
      const state = await read(schoolKey(req), teacher.id)
      const existing = state.records.find(item => item.month === month)
      const preview = existing || draftFor(state, teacher, month, req.workspace.payrollSettings)
      let status = existing ? 'Exists' : preview ? 'Ready' : 'Missing active salary'
      if (confirm && status === 'Ready') {
        status = await write(req.workspace, teacher, { action: 'generate', month, key: 'generate:' + month }, actingUser(req)) ? 'Created' : 'Exists'
      }
      result.push({ teacherId: teacher.id, name: teacher.name, status, net: preview?.net })
    }
    res.json({ result })
  })
  app.post('/api/payroll/teachers/:id', async (req, res) => {
    const teacher = teacherFor(req, req.params.id)
    requireSchoolWrites(req)
    await write(req.workspace, teacher, req.body, actingUser(req))
    res.json({ ok: true })
  })
  app.get('/api/payroll/teachers/:id/slips/:recordId', async (req, res) => {
    const teacher = teacherFor(req, req.params.id)
    const state = await read(schoolKey(req), teacher.id)
    const record = state.records.find(item => item.id === req.params.recordId && item.approval === 'Approved')
    if (!record) throw fail(404, 'Approved salary slip could not be found.')
    const received = paid(record)
    download(res, 'novbix-school-salary-slip.pdf', doc => {
      header(doc, req, 'Salary slip / ' + record.month)
      doc.fontSize(11).text('Reference ' + record.id).text(record.teacherName + ' / ' + (record.designation || 'Teacher'))
        .text('Teacher ID ' + teacher.identifier).text('Basic salary ' + pkr(record.basic)).text('Transport ' + pkr(record.transport))
        .text('Medical ' + pkr(record.medical)).text('Recurring deductions ' + pkr(record.recurring))
      if (record.otherAllowance) doc.text((record.allowanceLabel || 'Other allowance') + ' ' + pkr(record.otherAllowance))
      for (const item of record.adjustments) doc.text(item.kind + ' / ' + item.description + ' / ' + pkr(item.amount))
      doc.moveDown().text('Gross salary ' + pkr(record.gross)).text('Deductions ' + pkr(record.deductions))
        .text('Scheduled advance recovery ' + pkr(record.advance)).text('Net salary ' + pkr(record.net))
        .text('Received ' + pkr(received)).text('Outstanding ' + pkr(record.net - received))
        .text('Payment status ' + (record.settledOn ? 'Settled on ' + record.settledOn : received ? 'Partially paid' : 'Pending'))
        .moveDown(2).text('Principal signature __________________').moveDown().fontSize(9).text('Powered by Novbix School')
    })
  })
  app.get('/api/payroll/teachers/:id/receipts/:paymentId', async (req, res) => {
    const teacher = teacherFor(req, req.params.id)
    const state = await read(schoolKey(req), teacher.id)
    const item = [...state.records.flatMap(record => record.payments), ...state.advances.flatMap(advance => advance.disbursements)]
      .find(payment => payment.id === req.params.paymentId)
    if (!item) throw fail(404, 'Payment receipt could not be found.')
    const salary = state.records.some(record => record.payments.some(payment => payment.id === item.id))
    download(res, 'novbix-school-payroll-receipt.pdf', doc => {
      header(doc, req, salary ? 'Salary payment receipt' : 'Advance disbursement receipt')
      doc.fontSize(11).text('Teacher ' + teacher.name).text('Reference ' + item.id).text('Date ' + item.date)
        .text('Amount ' + pkr(item.amount)).text('Method ' + item.method)
      if (item.reference) doc.text('Transaction reference ' + item.reference)
      if (item.reversal) doc.text('Reversed on ' + item.reversal.date)
      doc.moveDown().fontSize(9).text('Powered by Novbix School')
    })
  })
  app.get('/api/payroll/teachers/:id/ledger', async (req, res) => {
    const teacher = teacherFor(req, req.params.id)
    const state = await read(schoolKey(req), teacher.id)
    const { month, format } = req.query
    if (month !== undefined && !isMonth(month)) throw fail(400, 'Choose a payroll month.')
    const entries = ledgerFor(state).filter(entry => !month || entry.period === month)
    if (format === 'pdf') return download(res, 'novbix-school-payroll-ledger.pdf', doc => {
      header(doc, req, 'Payroll ledger / ' + teacher.name)
      for (const entry of entries) doc.fontSize(10).text([
        entry.date, entry.type, 'Salary change ' + pkr(entry.salaryDelta), 'Advance change ' + pkr(entry.advanceDelta),
        'Salary balance ' + pkr(entry.salaryBalance), 'Advance balance ' + pkr(entry.advanceBalance), 'Reference ' + entry.id,
      ].join(' / ')).moveDown(.3)
    })
    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook()
      const sheet = workbook.addWorksheet('Payroll ledger')
      sheet.addRow(['Date', 'Reference', 'Period', 'Transaction', 'Salary change PKR', 'Advance change PKR', 'Salary balance PKR', 'Advance balance PKR'])
      for (const item of entries) sheet.addRow([item.date, item.id, item.period, item.type, item.salaryDelta / 100,
        item.advanceDelta / 100, item.salaryBalance / 100, item.advanceBalance / 100])
      return res.attachment('novbix-school-payroll-ledger.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .send(Buffer.from(await workbook.xlsx.writeBuffer()))
    }
    res.json({ entries })
  })
  app.get('/api/payroll/reports', async (req, res) => {
    principal(req)
    if (!isMonth(req.query.month)) throw fail(400, 'Choose a payroll month.')
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Monthly payroll')
    sheet.addRow(['Teacher', 'Month', 'Approval', 'Gross PKR', 'Deductions PKR', 'Scheduled recovery PKR', 'Net PKR', 'Paid PKR', 'Outstanding PKR', 'Outstanding advances PKR'])
    for (const teacher of teachersFor(req)) {
      const state = await read(schoolKey(req), teacher.id)
      for (const record of state.records.filter(item => item.month === req.query.month)) {
        const received = paid(record)
        sheet.addRow([teacher.name, record.month, record.approval, record.gross / 100, record.deductions / 100, record.advance / 100,
          record.net / 100, received / 100, (record.net - received) / 100, state.advances.reduce((n, a) => n + outstanding(a), 0) / 100])
      }
    }
    res.attachment('novbix-monthly-payroll.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from(await workbook.xlsx.writeBuffer()))
  })

  if (writable) {
    let running = false
    const generateDue = async () => {
      if (running) return
      running = true
      try {
        const date = today()
        const [year, month, day] = date.split('-').map(Number)
        for await (const school of db.collection('workspaces').find({ schoolId: { $exists: true }, 'payrollSettings.automatic': true })) {
          if (school.subscription?.suspended || Date.parse(accessEnd(school)) <= Date.now() || !school.trialStartedAt) continue
          const settings = school.payrollSettings
          const [startYear, startMonth] = (settings.startMonth || date.slice(0, 7)).split('-').map(Number)
          for (let period = startYear * 12 + startMonth - 1; period <= year * 12 + month - 1; period++) {
            if (period === year * 12 + month - 1 && day < settings.generationDay) continue
            const billing = Math.floor(period / 12) + '-' + String(period % 12 + 1).padStart(2, '0')
            for (const teacher of school.members.filter(member => member.role === 'teacher' && member.active !== false)) {
              const state = await read(school.schoolId, teacher.id)
              const firstStructure = effectAt(state, billing + '-01')
              if (state.records.some(item => item.month === billing) || (!firstStructure && !state.structures.length) || !draftFor(state, teacher, billing, settings)) continue
              await write(school, teacher, { action: 'generate', month: billing, key: 'generate:' + billing },
                { id: 'scheduler', name: 'Payroll scheduler', role: 'principal' })
            }
          }
        }
      } catch (error) {
        console.error('Payroll schedule check failed:', error.name)
      } finally { running = false }
    }
    setInterval(generateDue, 300000).unref()
    void generateDue()
  }
}
