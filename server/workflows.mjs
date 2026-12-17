import { randomUUID } from 'node:crypto'
import { examYear, resultRows, summarizeMarks } from '../shared/results.mjs'
import { fail } from './school.mjs'

const methods = ['Cash', 'Bank transfer', 'JazzCash', 'Easypaisa']
const categories = ['Homework', 'Academic', 'Behavior', 'Late arrival', 'Attendance', 'Classroom discipline', 'Other']
const monthValid = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const clean = (value, limit) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : ''
const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)
const feeTotal = voucher => voucher.payments.reduce((sum, item) => sum + (item.amountMinor ?? item.amount * 100), 0)

export { methods, feeTotal }

function sectionBilling(state, sectionId, month) {
  const fee = state.feeStructures?.find(item => item.sectionId === sectionId)
  const billed = new Set(state.vouchers.filter(item => item.month === month).map(item => item.studentId))
  const fees = new Map(state.members.filter(item => item.role === 'student').map(item => [item.id, item.profile?.monthlyFeeMinor]))
  const candidates = [...state.students, ...state.admissions.filter(item => item.status === 'Enrolled')]
    .filter(student => student.sectionId === sectionId && (!student.enrolledOn || student.enrolledOn.slice(0, 7) <= month))
  const summary = { sectionId, enrolled: candidates.length, issued: 0, waived: 0, remaining: 0, ready: 0,
    fee: fee ? { amountMinor: fee.amountMinor, dueDay: fee.dueDay } : null }
  const invoicePreview = []
  for (const student of candidates) {
    if (billed.has(student.id)) summary.issued++
    else if (fees.get(student.id) === 0) summary.waived++
    else {
      summary.remaining++
      if (!fee) continue
      invoicePreview.push({ studentId: student.id, name: student.name,
        amount: (fees.get(student.id) ?? fee.amountMinor) / 100, due: month + '-' + String(fee.dueDay).padStart(2, '0') })
    }
  }
  summary.ready = invoicePreview.length
  return { summary, invoicePreview }
}

export function installWorkflows(app, operations, today, records) {
  function authorize(req, role) {
    if (req.user.role !== role || !req.workspace.schoolId) throw fail(403, 'This action requires a registered ' + role + ' account.')
  }

  app.get('/api/monthly-billing', (req, res) => {
    authorize(req, 'principal')
    res.json({ fees: req.workspace.feeStructures || [] })
  })
  app.get('/api/monthly-billing/coverage', (req, res) => {
    authorize(req, 'principal')
    const { month } = req.query
    if (!monthValid(month)) throw fail(400, 'Choose a billing month.')
    res.json({ sections: req.sections.map(section => sectionBilling(req.workspace, section.id, month).summary) })
  })
  app.put('/api/monthly-billing', async (req, res) => {
    authorize(req, 'principal')
    const { sectionId, amount, dueDay } = req.body || {}
    if (!req.sections.some(s => s.id === sectionId) || !Number.isSafeInteger(amount) || amount < 1 || amount > 10000000 ||
      !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw fail(400, 'Enter a valid section, whole-rupee fee and due day from 1 to 28.')
    const fee = { sectionId, amountMinor: amount * 100, dueDay, schoolId: req.workspace.schoolId }
    await operations.change(req.workspaceId, state => ({ ...state, feeStructures: [...(state.feeStructures || []).filter(item => item.sectionId !== sectionId), fee] }))
    res.json({ fee })
  })
  app.post('/api/monthly-billing/generate', async (req, res) => {
    authorize(req, 'principal')
    const { sectionId, month, confirm } = req.body || {}
    if (!monthValid(month) || !req.sections.some(s => s.id === sectionId) || typeof confirm !== 'boolean') throw fail(400, 'Choose a valid month and section.')
    function eligible(state) {
      const { summary, invoicePreview } = sectionBilling(state, sectionId, month)
      if (!summary.fee) throw fail(400, 'Set a monthly fee for this section first.')
      return invoicePreview
    }
    if (!confirm) return res.json({ invoicePreview: eligible(req.workspace) })
    const generation = randomUUID()
    const next = await operations.change(req.workspaceId, state => ({ ...state, vouchers: [
      ...eligible(state).map(({ studentId, amount, due }) => ({ id: 'NVX-' + randomUUID().toUpperCase(), studentId, amount,
        amountMinor: amount * 100, due, month, issued: today(), generation, schoolId: state.schoolId, payments: [] })),
      ...state.vouchers,
    ] }))
    res.status(201).json({ generated: next.vouchers.filter(item => item.generation === generation).length })
  })

  app.get('/api/communications', (req, res) => {
    const sections = new Set(req.sections.map(section => section.id))
    const concerns = req.workspace.concerns || []
    const { role, memberId, studentId } = req.user
    res.json({
      homeworkSections: req.sections.map(({ id, grade, section, shift, audience }) => ({ id, grade, section, shift, audience })),
      homework: (req.workspace.homework || []).filter(item => sections.has(item.sectionId)),
      concerns: role === 'principal' ? concerns : role === 'teacher' ? concerns.filter(item => item.teacherId === memberId) :
        concerns.filter(item => item.studentId === studentId && item.status === 'Published')
          .map(({ id, category, date, remark }) => ({ id, category, date, remark })),
      categories,
    })
  })
  app.post('/api/homework', async (req, res) => {
    authorize(req, 'teacher')
    const { sectionId, due } = req.body || {}
    const subject = clean(req.body?.subject, 60)
    const title = clean(req.body?.title, 100)
    const description = clean(req.body?.description, 1000)
    if (!req.sections.some(section => section.id === sectionId) || !validDay(due) || due < today() || !subject || !title || !description) {
      throw fail(400, 'Enter a subject, title, description and valid due date for your assigned section.')
    }
    const item = { id: randomUUID(), schoolId: req.workspace.schoolId, sectionId, subject, title, description, due, date: today(), teacherId: req.user.memberId }
    await operations.change(req.workspaceId, state => ({ ...state, homework: [item, ...(state.homework || [])] }))
    res.status(201).json({ ok: true })
  })
  app.post('/api/concerns', async (req, res) => {
    authorize(req, 'teacher')
    const { studentId, category } = req.body || {}
    const description = clean(req.body?.description, 1000)
    const student = req.roster.find(item => item.id === studentId)
    if (!student || !categories.includes(category) || !description) throw fail(400, 'Choose a student, category and description.')
    const item = { id: randomUUID(), schoolId: req.workspace.schoolId, studentId, sectionId: student.sectionId, category, description,
      date: today(), teacherId: req.user.memberId, status: 'Pending' }
    await operations.change(req.workspaceId, state => ({ ...state, concerns: [item, ...(state.concerns || [])] }))
    res.status(201).json({ ok: true })
  })
  app.patch('/api/concerns/:id', async (req, res) => {
    authorize(req, 'principal')
    const remark = clean(req.body?.remark, 600)
    const status = req.body?.status
    if (!['Published', 'Closed'].includes(status) || (status === 'Published' && !remark)) throw fail(400, 'Enter a student-facing remark or close the concern.')
    await operations.change(req.workspaceId, state => {
      const item = state.concerns?.find(value => value.id === req.params.id)
      if (!item) throw fail(404, 'That concern could not be found.')
      if (item.status !== 'Pending') throw fail(409, 'This concern has already been reviewed.')
      return { ...state, concerns: state.concerns.map(value => value.id === item.id ? { ...value, status, ...(remark ? { remark } : {}) } : value) }
    })
    res.json({ ok: true })
  })

  app.get('/api/monthly-report', async (req, res) => {
    const { studentId, month } = req.query
    const student = req.roster.find(item => item.id === studentId && (req.user.role !== 'student' || item.id === req.user.studentId))
    if (!student) throw fail(404, 'That student could not be found.')
    if (!monthValid(month)) throw fail(400, 'Choose a valid month.')
    const entries = (await records(req, {})).filter(record => record.date.startsWith(month))
      .flatMap(record => record.entries.filter(entry => entry.studentId === student.id).map(entry => ({ date: record.date, status: entry.status })))
    const attendance = Object.fromEntries(['Present', 'Absent', 'Late', 'Excused'].map(status => [status, entries.filter(item => item.status === status).length]))
    const vouchers = req.workspace.vouchers.filter(item => item.studentId === student.id && item.month === month)
    const results = req.workspace.results.filter(item => item.studentId === student.id && item.published && item.publishedAt?.startsWith(month))
      .map(result => ({ term: result.term, year: examYear(result), scores: result.scores, ...summarizeMarks(resultRows(result)) }))
    const homework = (req.workspace.homework || []).filter(item => item.sectionId === student.sectionId && item.date.startsWith(month)).length
    const remarks = (req.workspace.concerns || []).filter(item => item.studentId === student.id && item.status === 'Published' && item.date.startsWith(month))
      .map(({ date, remark }) => ({ date, remark }))
    res.json({ entries, attendance, results, homework, remarks,
      ...(req.user.role === 'teacher' ? {} : { outstanding: vouchers.reduce((sum, voucher) => sum + (voucher.amountMinor ?? voucher.amount * 100) - feeTotal(voucher), 0) / 100 }),
    })
  })
}
