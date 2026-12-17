import { randomUUID, randomBytes } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { enforceEnrollmentLimit, passwordHash, checkPassword, normalizeIdentifier, rollAllocator } from './school.mjs'
import { methods } from './workflows.mjs'
import { addFeePayment } from './fee-transfers.mjs'

import { subjects, resultRows, summarizeMarks, examYear, validExamYear } from '../shared/results.mjs'
export const terms = ['Midterm', 'Final']
const problem = (status, message) => Object.assign(new Error(message), { status, publicMessage: message })
const clean = (value, length) => typeof value === 'string' && value.trim().length <= length ? value.trim() : ''
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function createOperations(collection, today, enableDemo) {
  const file = '.demo-data/operations.json'
  let local = {}
  if (!collection) {
    try { local = JSON.parse(await readFile(file, 'utf8')) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  if (collection) await collection.createIndex({ schoolCode: 1 }, { unique: true, sparse: true })

  function seed() {
    const date = today()
    const month = date.slice(0, 7)
    return {
      revision: 0,
      admissions: [{ id: 'example-admission', name: 'Noor Fatima', guardian: 'Amna Fatima', sectionId: '7-b', date, status: 'Pending' }],
      vouchers: [{ id: 'NVX-DEMO01', studentId: 's1', month, due: month + '-28', amount: 4500, payments: [{ amount: 1500, date }] }],
      results: [{ studentId: 's1', term: 'Midterm', scores: [86, 92, 89], published: true }],
      notices: [{ id: 'example-notice', title: 'Parent-teacher meeting', body: 'Please bring the latest report card to the next parent-teacher meeting.', date }],
      records: [],
    }
  }

  let writes = Promise.resolve()
  async function read(id) {
    return collection ? collection.findOne({ _id: id }) : local[id]
  }

  async function change(id, update) {
    if (collection) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const current = await read(id)
        if (!current) {
          const created = update(seed())
          try {
            await collection.insertOne({ ...created, _id: id })
            return created
          } catch (error) {
            if (error.code !== 11000) throw error
            continue
          }
        }
        const updated = { ...update(current), revision: current.revision + 1 }
        if ((await collection.replaceOne({ _id: id, revision: current.revision }, updated)).matchedCount) return updated
      }
      throw problem(409, 'The workspace changed. Please try again.')
    }
    const task = writes.then(async () => {
      const current = local[id]
      const updated = update(current || seed())
      const next = { ...local, [id]: updated }
      await writeFile(file + '.tmp', JSON.stringify(next, null, 2))
      await rename(file + '.tmp', file)
      local = next
      return updated
    })
    writes = task.catch(() => {})
    return task
  }

  async function register(body) {
    if (!collection) throw problem(503, 'School registration requires MongoDB. You can explore the demo in the meantime.')
    const name = clean(body?.name, 80)
    const schoolName = clean(body?.schoolName, 120)
    const email = clean(body?.email, 160).toLowerCase()
    const password = body?.password
    if (!name || !schoolName || !emailPattern.test(email) || email.endsWith('@novbix.demo') ||
      typeof password !== 'string' || password.length < 10 || password.length > 128) {
      throw problem(400, 'Enter a school name, your name, a valid email and a password of 10 to 128 characters.')
    }
    const credentials = await passwordHash(password)
    const id = 'trial:' + email
    const schoolId = randomUUID()
    const schoolCode = randomBytes(8).toString('hex').toUpperCase()
    const workspace = await change(id, state => {
      if (state.owner) throw problem(409, 'An account already uses this email. Sign in to open your workspace.')
      return { revision: state.revision, schoolId, schoolCode, schoolName, records: [], admissions: [], vouchers: [], results: [], notices: [],
        students: [], sections: [], members: [], profile: {}, academic: {}, trialStartedAt: null, trialEndsAt: null,
        owner: { name, email, ...credentials, version: 1 } }
    })
    return { role: 'principal', name, workspaceId: id, version: workspace.owner.version }
  }

  async function login(email, password) {
    const id = 'trial:' + email
    const workspace = await read(id)
    const owner = workspace?.owner
    if (!await checkPassword(password, owner)) return null
    return { role: 'principal', name: owner.name, workspaceId: id, version: owner.version }
  }

  async function memberLogin(code, identifier, password) {
    const schoolCode = typeof code === 'string' ? code.trim().toUpperCase() : ''
    if (!collection || !/^[A-F0-9]{16}$/.test(schoolCode)) return null
    const workspace = await collection.findOne({ schoolCode })
    const member = workspace?.members.find(item => item.identifier === normalizeIdentifier(identifier))
    if (member?.active === false || !await checkPassword(password, member)) return null
    return { role: member.role, name: member.name, memberId: member.id, workspaceId: workspace._id, version: member.version }
  }

  if (enableDemo) await change('demo', state => state)
  return { read, change, register, login, memberLogin }
}

export function installOperations(app, operations, today) {
  const requireRole = (user, ...roles) => {
    if (!roles.includes(user.role)) throw problem(403, 'Your role cannot perform this action.')
  }
  const studentFor = (req, id) => {
    if (!req.roster.some(student => student.id === id)) throw problem(400, 'Choose an enrolled student.')
    return id
  }
  const missing = () => { throw problem(404, 'That record could not be found.') }
  const dateValid = date => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false
    const parsed = new Date(date + 'T12:00:00Z')
    return !isNaN(parsed) && parsed.toISOString().slice(0, 10) === date
  }

  app.get('/api/operations', async (req, res) => {
    const { role, studentId } = req.user
    const { admissions, vouchers, results, notices } = req.workspace
    res.json({
      admissions: role === 'principal' ? admissions : [],
      ...(role === 'principal' && req.workspace.schoolId ? { studentFees: Object.fromEntries(req.workspace.members
        .filter(member => member.role === 'student' && member.profile?.monthlyFeeMinor !== undefined)
        .map(member => [member.id, member.profile.monthlyFeeMinor / 100])),
        sectionFees: Object.fromEntries((req.workspace.feeStructures || []).map(({ sectionId, amountMinor, dueDay }) =>
          [sectionId, { amountMinor, dueDay }])) } : {}),
      vouchers: role === 'principal' ? vouchers : role === 'student' ? vouchers.filter(v => v.studentId === studentId) : [],
      results: role === 'student' ? results.filter(r => r.studentId === studentId && r.published) :
        results.filter(r => req.roster.some(student => student.id === r.studentId)),
      notices, subjects, terms,
      ...(req.query.view === 'results' ? {
        resultRoster: {
          sections: (role === 'teacher' && req.workspace.schoolId ? req.workspace.sections : req.sections)
            .map(({ id, grade, section, shift, audience }) => ({ id, grade, section, shift, audience })),
          assignedSectionIds: req.sections.map(section => section.id),
          students: req.roster.filter(student => role !== 'student' || student.id === studentId)
            .map(({ id, name, roll, sectionId }) => ({ id, name, roll, sectionId })),
        },
      } : {}),
      resultTemplates: role === 'student' ? [] : (req.workspace.resultTemplates || [])
        .filter(template => req.sections.some(section => section.id === template.sectionId)),
    })
  })

  app.post('/api/admissions', async (req, res) => {
    requireRole(req.user, 'principal')
    const { sectionId } = req.body || {}
    const name = clean(req.body?.name, 80)
    const guardian = clean(req.body?.guardian, 80)
    if (!name || !guardian || !req.sections.some(section => section.id === sectionId)) throw problem(400, 'Enter a student name and guardian name and choose a section.')
    const admission = { id: randomUUID(), name, guardian, sectionId, date: today(), status: 'Pending' }
    if (req.workspace.schoolId) admission.schoolId = req.workspace.schoolId
    await operations.change(req.workspaceId, state => ({ ...state, admissions: [admission, ...state.admissions] }))
    res.status(201).json({ admission })
  })

  app.patch('/api/admissions/:id', async (req, res) => {
    requireRole(req.user, 'principal')
    const status = req.body?.status
    if (!['Enrolled', 'Declined'].includes(status)) throw problem(400, 'Choose whether to enroll or decline the application.')
    const { id } = req.params
    await operations.change(req.workspaceId, state => {
      const admission = state.admissions.find(a => a.id === id)
      if (!admission) missing()
      if (admission.status !== 'Pending') throw problem(409, 'This application has already been reviewed.')
      if (status === 'Enrolled') enforceEnrollmentLimit(state)
      const update = status === 'Enrolled' ? { ...admission, status,
        roll: rollAllocator(state, admission.sectionId, state.students ?? req.baseRoster)(), enrolledOn: today() } : { ...admission, status }
      return { ...state, admissions: state.admissions.map(a => a.id === id ? update : a) }
    })
    res.json({ ok: true })
  })

  app.post('/api/vouchers', async (req, res) => {
    requireRole(req.user, 'principal')
    const { studentId, month, due, amount } = req.body || {}
    studentFor(req, studentId)
    if (typeof month !== 'string' || !monthPattern.test(month) || typeof due !== 'string' || !dateValid(due) ||
      !Number.isSafeInteger(amount) || amount < 1 || amount > 10000000) throw problem(400, 'Enter a valid fee month, due date and whole-rupee amount.')
    const enrollment = req.roster.find(student => student.id === studentId)?.enrolledOn
    if (enrollment && enrollment.slice(0, 7) > month) throw problem(400, 'The fee month must be on or after the student’s enrollment month.')
    const voucher = { id: 'NVX-' + randomUUID().toUpperCase(), studentId, month, due, amount, amountMinor: amount * 100, issued: today(), payments: [] }
    if (req.workspace.schoolId) voucher.schoolId = req.workspace.schoolId
    await operations.change(req.workspaceId, state => {
      if (state.vouchers.some(v => v.studentId === studentId && v.month === month)) throw problem(409, 'A voucher already exists for this student and month.')
      return { ...state, vouchers: [voucher, ...state.vouchers] }
    })
    res.status(201).json({ voucher })
  })

  app.post('/api/vouchers/:id/payments', async (req, res) => {
    requireRole(req.user, 'principal')
    const { amount, method = 'Cash' } = req.body || {}
    const reference = clean(req.body?.reference, 120)
    if (!Number.isSafeInteger(amount) || amount < 1) throw problem(400, 'Enter a positive whole-rupee payment.')
    if (!methods.includes(method) || (method !== 'Cash' && !reference)) throw problem(400, 'Choose a payment method and enter a reference for non-cash payments.')
    const payment = { id: randomUUID(), amount, amountMinor: amount * 100, method, reference, date: today(), receivedBy: req.user.name }
    await operations.change(req.workspaceId, state => {
      const voucher = state.vouchers.find(v => v.id === req.params.id)
      if (!voucher) missing()
      const updated = addFeePayment(state, voucher, payment)
      return { ...state, vouchers: state.vouchers.map(v => v.id === voucher.id ? updated : v) }
    })
    res.status(201).json({ ok: true })
  })

  function validateMarks(rows, withScores) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 30) throw problem(400, 'Enter between 1 and 30 subjects.')
    const seen = new Set()
    return rows.map(row => {
      const subject = clean(row?.subject, 80)
      const key = subject.replace(/\s+/g, ' ').toLowerCase()
      const { maximum, earned } = row || {}
      if (!subject || seen.has(key) || !Number.isInteger(maximum) || maximum < 1 || maximum > 1000 ||
        (withScores && (!Number.isInteger(earned) || earned < 0 || earned > maximum))) {
        throw problem(400, 'Use unique subject names, maximum marks from 1 to 1000, and obtained marks within each maximum.')
      }
      seen.add(key)
      return withScores ? { subject, maximum, earned } : { subject, maximum }
    })
  }

  app.put('/api/result-templates', async (req, res) => {
    requireRole(req.user, 'teacher', 'principal')
    const { sectionId, term, year = Number(today().slice(0, 4)), subjects: rows } = req.body || {}
    if (!validExamYear(year) || !terms.includes(term) || !req.sections.some(section => section.id === sectionId)) throw problem(400, 'Choose an assigned section, term and valid exam year.')
    const template = { sectionId, term, year, subjects: validateMarks(rows, false) }
    await operations.change(req.workspaceId, state => ({
      ...state, resultTemplates: [...(state.resultTemplates || []).filter(item => item.sectionId !== sectionId || item.term !== term || examYear(item) !== year), template],
    }))
    res.json({ ok: true })
  })

  app.put('/api/results', async (req, res) => {
    requireRole(req.user, 'teacher')
    const { studentId, term, year = Number(today().slice(0, 4)), scores, marks } = req.body || {}
    studentFor(req, studentId)
    if (!terms.includes(term) || !validExamYear(year)) throw problem(400, 'Choose a valid exam term and year.')
    if (marks === undefined && (!Array.isArray(scores) || scores.length !== subjects.length)) throw problem(400, 'Enter marks for each subject.')
    const rows = validateMarks(marks === undefined ? resultRows({ scores }) : marks, true)
    await operations.change(req.workspaceId, state => {
      const match = r => r.studentId === studentId && r.term === term && examYear(r) === year
      if (state.results.some(r => match(r) && r.published)) throw problem(409, 'Ask the principal to reopen this published result before making changes.')
      return { ...state, results: [...state.results.filter(r => !match(r)), {
        studentId, term, year, marks: rows, scores: rows.map(row => row.earned), ...summarizeMarks(rows),
        published: false, ...(state.schoolId ? { schoolId: state.schoolId } : {}),
      }] }
    })
    res.json({ ok: true })
  })

  app.patch('/api/results', async (req, res) => {
    requireRole(req.user, 'principal')
    const { studentId, term, year = Number(today().slice(0, 4)), published = true } = req.body || {}
    studentFor(req, studentId)
    if (!terms.includes(term) || !validExamYear(year) || typeof published !== 'boolean') throw problem(400, 'Choose a valid term, exam year and publication action.')
    await operations.change(req.workspaceId, state => {
      const match = r => r.studentId === studentId && r.term === term && examYear(r) === year
      if (!state.results.some(match)) missing()
      return { ...state, results: state.results.map(r => match(r) && r.published !== published ?
        { ...r, year, published, publishedAt: published ? today() : null } : r) }
    })
    res.json({ ok: true })
  })

  app.post('/api/notices', async (req, res) => {
    requireRole(req.user, 'principal')
    const title = clean(req.body?.title, 100)
    const body = clean(req.body?.body, 600)
    if (!title || !body) throw problem(400, 'Enter a title and message for the announcement.')
    const notice = { id: randomUUID(), title, body, date: today() }
    if (req.workspace.schoolId) notice.schoolId = req.workspace.schoolId
    await operations.change(req.workspaceId, state => ({ ...state, notices: [notice, ...state.notices] }))
    res.status(201).json({ notice })
  })
}
