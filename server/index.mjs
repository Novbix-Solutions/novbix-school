import express from 'express'
import { MongoClient } from 'mongodb'
import { timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createOperations, installOperations } from './operations.mjs'
import { assignedSections, installSchoolRoutes, sessionStore } from './school.mjs'
import { installImport } from './student-import.mjs'
import { installDocuments } from './documents.mjs'
import { installWorkflows } from './workflows.mjs'
import { installPayroll } from './payroll.mjs'
import { installFeeTransfers } from './fee-transfers.mjs'
import { isWeekend } from '../shared/attendance-calendar.mjs'
import { accessEnd, installPlatform, installSubscription, subscriptionStatus } from './platform.mjs'

let school = { name: 'Bright Future School', trialDays: 30 }
const production = process.env.NODE_ENV === 'production'
const enableDemo = process.env.ENABLE_DEMO === 'true' || (!production && process.env.ENABLE_DEMO !== 'false')
if (production && (!process.env.MONGODB_URI || !process.env.APP_ORIGIN || !process.env.APP_ORIGIN.startsWith('https://'))) {
  throw new Error('Production requires MONGODB_URI and an HTTPS APP_ORIGIN.')
}
if (production && enableDemo && !/^novbix_demo(?:_[a-z0-9]+)?$/.test(process.env.MONGODB_DB || '')) {
  throw new Error('Production demo seeding requires a dedicated novbix_demo database.')
}
let sections = [
  { id: '7-a', grade: 'Grade 7', section: 'Section A' },
  { id: '7-b', grade: 'Grade 7', section: 'Section B' },
]
let roster = [
  'Ayesha Khan', 'Hamza Ahmed', 'Maryam Ali', 'Bilal Hussain',
  'Fatima Noor', 'Ibrahim Malik', 'Zainab Raza', 'Usman Sheikh',
  'Hira Iqbal', 'Rayyan Shah', 'Sana Abbas', 'Omar Saeed',
].map((name, i) => ({ id: `s${i + 1}`, roll: String(i + 1).padStart(2, '0'), name, sectionId: i < 8 ? '7-a' : '7-b' }))
const statuses = ['Present', 'Absent', 'Late', 'Excused']
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' })
const today = () => dayFormat.format(new Date())
const previousDay = (offset) => {
  const day = new Date(today() + 'T12:00:00Z')
  day.setUTCDate(day.getUTCDate() - offset)
  return day.toISOString().slice(0, 10)
}
const makeSample = () => Array.from({ length: 5 }, (_, i) => previousDay(i + 1)).flatMap((date, i) =>
  sections.map(({ id: sectionId }, j) => ({
    date, sectionId, updatedBy: 'Ahmed Raza',
    entries: roster.filter(s => s.sectionId === sectionId).map(({ id }, k) => ({
      studentId: id, status: k === (i + 2) % (j ? 4 : 8) ? (i % 2 ? 'Late' : 'Absent') : 'Present',
    })),
  })))
const sample = makeSample()
let attendance, trialStarted, database, mongoClient
const folder = '.demo-data'
const file = folder + '/school.json'
if (process.env.MONGODB_URI) {
  const client = mongoClient = await new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 }).connect()
  const db = database = client.db(process.env.MONGODB_DB || 'novbix_learning')
  if (enableDemo) attendance = db.collection('attendance')
  if (attendance) {
    await attendance.createIndex({ date: 1, sectionId: 1 }, { unique: true })
    const settings = await db.collection('settings').findOneAndUpdate(
      { _id: 'demo-school' }, { $setOnInsert: { trialStarted: today(), sample, school, sections, roster } }, { upsert: true, returnDocument: 'after' })
    trialStarted = settings.trialStarted
    school = { ...settings.school, ...school }
    sections = settings.sections ?? sections
    roster = settings.roster ?? roster
    for (const record of settings.sample) {
      await attendance.updateOne({ date: record.date, sectionId: record.sectionId }, { $setOnInsert: record }, { upsert: true })
    }
  }
}
let local
if (!database) {
  await mkdir(folder, { recursive: true })
  try {
    local = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    local = { trialStarted: today(), records: sample }
    await writeFile(file, JSON.stringify(local, null, 2), { flag: 'wx' })
  }
  trialStarted = local.trialStarted
}
const accounts = [
  { role: 'principal', email: 'principal@novbix.demo', name: 'Sara Malik' },
  { role: 'teacher', email: 'teacher@novbix.demo', name: 'Ahmed Raza' },
  { role: 'student', email: 'student@novbix.demo', name: roster[0].name, studentId: roster[0].id },
]
let writes = Promise.resolve()
function save(record) {
  if (attendance) return attendance.updateOne({ date: record.date, sectionId: record.sectionId }, { $set: record }, { upsert: true })
  const next = writes.then(async () => {
    const records = local.records.filter(item => item.date !== record.date || item.sectionId !== record.sectionId)
    const updated = { ...local, records: [...records, record] }
    await writeFile(file + '.tmp', JSON.stringify(updated, null, 2))
    await rename(file + '.tmp', file)
    local = updated
  })
  writes = next.catch(() => {})
  return next
}
const operations = await createOperations(database?.collection('workspaces'), today, enableDemo)
const matches = (record, filter) => Object.entries(filter).every(([key, value]) => record[key] === value)
const records = async (req, filter) => {
  const items = req.workspaceId === 'demo' && attendance
    ? await attendance.find(filter, { projection: { _id: 0 } }).sort({ date: -1 }).toArray()
    : (req.workspaceId === 'demo' ? local.records : req.workspace.records).filter(record => matches(record, filter)).sort((a, b) => b.date.localeCompare(a.date))
  return items.filter(record => !isWeekend(record.date))
}

const app = express()
app.disable('x-powered-by')
app.use((req, res, next) => {
  if (/^\/api\/v1(?:\/|\?|$)/.test(req.url)) req.url = req.url.replace(/^\/api\/v1/, '/api')
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' })
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    (req.get('Sec-Fetch-Site') === 'cross-site' || !acceptsOrigin(req.get('Origin'), process.env.APP_ORIGIN, production))) {
    return res.status(403).json({ error: 'This request was blocked.' })
  }
  next()
})
app.use('/api/student-import', express.json({ limit: '800kb' }))
app.use('/api/subscription', express.json({ limit: '420kb' }))
app.post('/api/vouchers/:id/transfer-proofs', express.json({ limit: '2700kb' }))
app.use(express.json({ limit: '16kb' }))
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
const sessions = await sessionStore(database?.collection('sessions'))
const password = Buffer.from('NovbixDemo30!')
const cookie = { httpOnly: true, sameSite: 'strict', path: '/', secure: production || process.env.SECURE_COOKIE === 'true' }
const platform = await installPlatform(app, database, operations, sessions, cookie)
const token = req => (req.headers.cookie || '').match(/(?:^|;\s*)novbix=([a-f0-9]{64})(?:;|$)/)?.[1]
app.get('/api/health', (_, res) => res.json({ status: 'ok', database: database ? 'mongodb' : 'demo-file' }))
async function beginSession(req, res, account, status = 200) {
  await sessions.delete(token(req))
  const maxAge = 8 * 60 * 60 * 1000
  const key = await sessions.create(account, maxAge)
  res.cookie('novbix', key, { ...cookie, maxAge }).status(status).json({ user: { name: account.name, role: account.role } })
}
const authWindow = new Map()
app.use(['/api/login', '/api/register'], (req, res, next) => {
  const now = Date.now()
  for (const [key, value] of authWindow) if (value.until <= now) authWindow.delete(key)
  const identifier = String(req.body?.email || req.body?.identifier || '').slice(0, 160).toLowerCase()
  const keys = [req.ip, req.ip + '/' + identifier]
  if (authWindow.size >= 4096 || keys.some((key, i) => (authWindow.get(key)?.attempts || 0) >= (i ? 12 : 120))) {
    return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' })
  }
  for (const key of keys) {
    const entry = authWindow.get(key) || { attempts: 0, until: now + 300000 }
    authWindow.set(key, { ...entry, attempts: entry.attempts + 1 })
  }
  next()
})
app.post('/api/register', async (req, res) => beginSession(req, res, await operations.register(req.body), 201))
app.post('/api/login', async (req, res) => {
  const { email, password: supplied, schoolCode, identifier } = req.body || {}
  if (schoolCode !== undefined) {
    const member = await operations.memberLogin(schoolCode, identifier, supplied)
    if (!member) return res.status(401).json({ error: 'Check your school code, username or admission number, and password.' })
    return beginSession(req, res, member)
  }
  if (typeof email !== 'string' || email.length > 160) return res.status(401).json({ error: 'Check your email and password.' })
  if (!email.endsWith('@novbix.demo')) {
    const owner = await operations.login(email.trim().toLowerCase(), supplied)
    if (!owner) return res.status(401).json({ error: 'Check your email and password.' })
    return beginSession(req, res, owner)
  }
  const account = accounts.find(user => user.email === email)
  const candidate = Buffer.from(typeof supplied === 'string' ? supplied : '')
  if (!enableDemo || !account || candidate.length !== password.length || !timingSafeEqual(candidate, password)) return res.status(401).json({ error: 'Check your email and password.' })
  return beginSession(req, res, account)
})
app.use('/api', async (req, res, next) => {
  const session = await sessions.get(token(req))
  if (!session || session.account.role === 'super-admin') return res.status(401).json({ error: 'Please sign in.' })
  req.session = session
  req.workspaceId = session.account.workspaceId || 'demo'
  req.workspace = await operations.read(req.workspaceId)
  if (!req.workspace || (req.workspaceId === 'demo' && !enableDemo)) return res.status(401).json({ error: 'Please sign in.' })
  const real = Boolean(req.workspace.schoolId)
  const member = session.account.memberId ? req.workspace.members?.find(item => item.id === session.account.memberId) : req.workspace.owner
  if (real && (!member || member.active === false || member.version !== session.account.version)) return res.status(401).json({ error: 'Please sign in again.' })
  req.user = session.previewRole ? { ...session.account, ...accounts.find(a => a.role === session.previewRole) } : session.account
  if (real && member.role === 'student') req.user = { ...req.user, studentId: member.id }
  const ended = accessEnd(req.workspace)
  const expired = real && (req.workspace.subscription?.suspended || (ended && Date.parse(ended) <= Date.now()))
  const accountRoute = ['/school', '/logout', '/change-password'].includes(req.path)
  const billingRoute = (req.path === '/subscription' || /^\/subscription\/[^/]+\/receipt$/.test(req.path)) && req.user.role === 'principal'
  if (real && member.mustChange && !accountRoute) return res.status(403).json({ error: 'Change your temporary password first.' })
  if (expired && !accountRoute && !billingRoute) return res.status(402).json({ error: 'Your school subscription is unavailable. Contact your school administration.' })
  if (real && !req.workspace.trialStartedAt && !accountRoute && !['/onboarding', '/sections', '/memberships'].includes(req.path) && !req.path.startsWith('/sections/')) {
    return res.status(403).json({ error: 'Complete school onboarding first.' })
  }
  const assignments = real && req.user.role !== 'principal' ? new Set(assignedSections(member)) : null
  req.sections = real ? req.workspace.sections.filter(section => !assignments || assignments.has(section.id)) :
    sections.filter(section => req.user.role !== 'student' || roster.some(student => student.id === req.user.studentId && student.sectionId === section.id))
  req.baseRoster = real ? req.workspace.students : roster
  req.roster = [...req.baseRoster, ...req.workspace.admissions.filter(a => a.status === 'Enrolled')
    .map(({ id, name, roll, sectionId, enrolledOn }) => ({ id, name, roll, sectionId, enrolledOn }))]
  if (assignments) req.roster = req.roster.filter(student => assignments.has(student.sectionId))
  req.access = { onboarding: real && !req.workspace.trialStartedAt, expired: Boolean(expired), mustChange: Boolean(real && member.mustChange) }
  next()
})
app.post('/api/preview-role', async (req, res) => {
  const { role } = req.body || {}
  if (req.workspaceId === 'demo' || req.workspace.schoolId) return res.status(403).json({ error: 'Role preview is available only in legacy sample workspaces.' })
  if (!['teacher', 'student', 'principal'].includes(role)) return res.status(400).json({ error: 'Choose a workspace role.' })
  await sessions.preview(token(req), role === 'principal' ? null : role)
  res.json({ ok: true })
})
app.post('/api/logout', async (req, res) => {
  await sessions.delete(token(req))
  res.clearCookie('novbix', cookie).json({ ok: true })
})
app.get('/api/school', (req, res) => {
  const students = req.user.role === 'student' ? req.roster.filter(s => s.id === req.user.studentId) : req.roster
  const real = Boolean(req.workspace.schoolId)
  const restricted = req.access.expired || req.access.mustChange || req.access.onboarding
  const legacyStart = req.workspace.trialStarted || trialStarted
  const end = real ? req.workspace.trialEndsAt : legacyStart ? new Date(Date.parse(legacyStart) + school.trialDays * 86400000).toISOString() : null
  res.json({ user: { name: req.user.name, role: req.user.role }, school: { ...school, name: req.workspace.schoolName || school.name,
    trialEnds: end ? dayFormat.format(new Date(end)) : null, ...(real ? { status: subscriptionStatus(req.workspace),
      accessEnds: accessEnd(req.workspace) ? dayFormat.format(new Date(accessEnd(req.workspace))) : null } : {}) },
    access: req.access, real, payrollDemo: req.workspaceId === 'demo' && Boolean(req.workspace.payrollDemoTeachers),
    canPreview: req.workspaceId !== 'demo' && !real, isTrial: req.workspaceId !== 'demo', today: today(),
    students: restricted ? [] : students, sections: restricted ? [] : req.sections })
})
app.get('/api/attendance', async (req, res) => {
  const { date, sectionId } = req.query
  if ((date !== undefined && !validDate(date)) || (sectionId !== undefined && !req.sections.some(s => s.id === sectionId))) {
    return res.status(400).json({ error: 'Choose a valid date and section.' })
  }
  const filter = {}
  if (date) filter.date = date
  if (sectionId) filter.sectionId = sectionId
  if (req.user.role === 'student') {
    const student = req.roster.find(s => s.id === req.user.studentId)
    if (sectionId && student.sectionId !== sectionId) return res.status(403).json({ error: 'That section is unavailable.' })
    filter.sectionId = student.sectionId
    const own = (await records(req, filter)).flatMap(record => record.entries.filter(e => e.studentId === student.id)
      .map(entry => ({ date: record.date, sectionId: student.sectionId, entries: [entry] })))
    return res.json({ records: own })
  }
  const allowed = new Set(req.sections.map(s => s.id))
  res.json({ records: (await records(req, filter)).filter(record => allowed.has(record.sectionId)) })
})
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(date + 'T00:00:00Z')
  return !isNaN(parsed) && parsed.toISOString().slice(0, 10) === date && date <= today()
}
app.put('/api/attendance', async (req, res) => {
  if (req.user.role !== 'teacher' && !(req.workspace.schoolId && req.user.role === 'principal')) return res.status(403).json({ error: 'Your role cannot enter attendance.' })
  const { date, sectionId, entries, reason } = req.body || {}
  if (validDate(date) && isWeekend(date)) return res.status(400).json({ error: 'Attendance is unavailable on weekends.' })
  const students = req.roster.filter(s => s.sectionId === sectionId && (!s.enrolledOn || s.enrolledOn <= date))
  if (!validDate(date) || !students.length || !Array.isArray(entries) || entries.length !== students.length ||
      !students.every(student => entries.some(e => e?.studentId === student.id && statuses.includes(e.status)))) {
    return res.status(400).json({ error: 'Provide a status for every enrolled student and a valid attendance date.' })
  }
  const record = { date, sectionId, ...(req.workspace.schoolId ? { schoolId: req.workspace.schoolId } : {}),
    entries: entries.map(({ studentId, status }) => ({ studentId, status })), updatedBy: req.user.name }
  if (req.workspaceId === 'demo') await save(record)
  else await operations.change(req.workspaceId, state => {
    const previous = state.records.find(item => matches(item, { date, sectionId }))
    if (previous && state.schoolId) {
      const unchanged = previous.entries.length === record.entries.length && previous.entries.every(entry =>
        record.entries.some(item => item.studentId === entry.studentId && item.status === entry.status))
      if (unchanged) return state
      const correction = typeof reason === 'string' && reason.trim().length <= 500 ? reason.trim() : ''
      if (req.user.role !== 'principal' || !correction) {
        throw Object.assign(new Error('Attendance already submitted'), { status: 409, publicMessage: 'A principal must enter a reason to correct a submitted register.' })
      }
      record.corrections = [...(previous.corrections || []), { at: new Date().toISOString(), reason: correction,
        correctedBy: req.user.name, previousEntries: previous.entries }]
    }
    return { ...state, records: [...state.records.filter(item => !matches(item, { date, sectionId })), record] }
  })
  res.json({ record })
})
installOperations(app, operations, today)
installFeeTransfers(app, operations, today, database?.collection('feeTransferFiles'))
installSchoolRoutes(app, operations, today)
installImport(app, operations, today)
installDocuments(app)
installWorkflows(app, operations, today, records)
installSubscription(app, operations, platform)
await installPayroll(app, database, mongoClient, operations, today)
app.use('/api', (_, res) => res.status(404).json({ error: 'Endpoint unavailable.' }))
app.use((error, req, res, next) => {
  const status = error.status >= 400 && error.status <= 503 ? error.status : 500
  if (status === 500) console.error('API request failed:', error.name)
  res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : error.publicMessage || 'Invalid request.' })
})
app.listen(process.env.API_PORT || 4000, process.env.API_HOST || '127.0.0.1', error => {
  if (error) throw error
  console.log(`Novbix API ready (${database ? 'MongoDB' : 'local demo data'})`)
})
import { acceptsOrigin } from './request-origin.mjs'
