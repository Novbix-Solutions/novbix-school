import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
export const fail = (status, message) => Object.assign(new Error(message), { status, publicMessage: message })
export const trialLength = 30 * 86400000
const text = (value, limit = 120) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : ''
export const normalizeIdentifier = value => text(value, 64).toLowerCase()
const audiences = ['Mixed', 'Boys', 'Girls']
export function assignedSections(member) {
  return Array.isArray(member.sectionIds) ? member.sectionIds : member.sectionId ? [member.sectionId] : []
}

function sectionFields(body) {
  const grade = text(body?.grade, 60)
  const section = text(body?.section, 60)
  const shift = text(body?.shift, 60)
  const audience = body?.audience ?? 'Mixed'
  if (!grade || !section || !audiences.includes(audience) || (body?.shift && !shift)) {
    throw fail(400, 'Enter a valid class, section, shift and student group.')
  }
  return { grade, section, shift, audience }
}

function assertUniqueSection(sections, item) {
  const identity = value => [value.grade, value.section, value.shift || '', value.audience || 'Mixed'].map(part => part.toLowerCase()).join('\0')
  if (sections.some(value => value.id !== item.id && identity(value) === identity(item))) {
    throw fail(409, 'That class and section already exist for this shift and group.')
  }
}

function memberProfile(body, role, today) {
  const profile = body?.profile
  if (profile === undefined) return {}
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw fail(400, 'Enter valid profile details.')
  const fields = { email: 160, phone: 30, address: 300, identityNumber: 15, ...(role === 'teacher'
    ? { qualification: 120, joiningDate: 10 } : { guardianName: 80, guardianPhone: 30, dateOfBirth: 10, joiningDate: 10 }) }
  const normalized = {}
  for (const [key, length] of Object.entries(fields)) {
    const value = profile[key]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.trim().length > length) throw fail(400, 'A profile field is invalid or too long.')
    if (value.trim()) normalized[key] = value.trim()
  }
  if (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)) throw fail(400, 'Enter a valid email address.')
  for (const key of ['phone', 'guardianPhone']) {
    if (normalized[key] && (!/^\+?[0-9() -]+$/.test(normalized[key]) || !/^\d{7,15}$/.test(normalized[key].replace(/\D/g, '')))) throw fail(400, 'Enter a valid phone number.')
  }
  if (normalized.identityNumber) {
    if (!/^(\d{13}|\d{5}-\d{7}-\d)$/.test(normalized.identityNumber)) throw fail(400, 'Enter a 13-digit CNIC or B-Form number.')
    normalized.identityNumber = normalized.identityNumber.replaceAll('-', '')
  }
  for (const key of ['joiningDate', 'dateOfBirth']) {
    const value = normalized[key]
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value || ((key === 'dateOfBirth' || role === 'student') && value > today()))) {
      throw fail(400, 'Enter a valid date in the profile.')
    }
  }
  const field = role === 'teacher' ? 'monthlySalary' : 'monthlyFee'
  const amount = profile[field]
  if (amount !== undefined && amount !== null && amount !== '') {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 10000000) throw fail(400, 'Enter a valid whole-rupee monthly amount.')
    normalized[field + 'Minor'] = amount * 100
  }
  return normalized
}

function teacherAssignments(body, sections) {
  const ids = body.sectionIds ?? (body.sectionId ? [body.sectionId] : [])
  if (!Array.isArray(ids) || !ids.length || ids.length > sections.length || new Set(ids).size !== ids.length ||
      ids.some(id => !sections.some(section => section.id === id))) throw fail(400, 'Select one or more sections from your school.')
  return { sectionId: ids[0], sectionIds: ids }
}
export function enforceEnrollmentLimit(state, extra = 1) {
  const limit = state.subscription?.studentLimit
  const count = (state.students?.length || 0) + state.admissions.filter(item => item.status === 'Enrolled').length
  if (limit && count + extra > limit) throw fail(409, 'Your subscription plan does not cover more students.')
}
export function rollAllocator(state, sectionId, existingStudents = state.students || [], excludeId) {
  const enrolled = state.admissions.filter(item => item.status === 'Enrolled')
  const key = roll => String(roll).toLowerCase().replace(/^0+(?=\d+$)/, '')
  const used = new Set([...existingStudents, ...enrolled]
    .filter(student => student.sectionId === sectionId && student.id !== excludeId && student.roll != null)
    .map(student => key(student.roll)))
  let next = existingStudents.length + enrolled.length + 1
  return value => {
    const supplied = value !== undefined && value !== ''
    const roll = supplied ? text(value, 24) : String(next++).padStart(2, '0')
    if (!/^[a-z0-9][a-z0-9-]{0,23}$/i.test(roll)) throw fail(400, 'Use up to 24 letters, numbers or hyphens for the roll number.')
    if (supplied && used.has(key(roll))) throw fail(409, 'That roll number is already in use in this section and shift.')
    let available = roll
    while (used.has(key(available))) available = String(next++).padStart(2, '0')
    used.add(key(available))
    return available
  }
}
export async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw fail(400, 'Use a password of 10 to 128 characters.')
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: (await derive(password, salt, 64)).toString('hex') }
}
export async function checkPassword(password, account) {
  if (!account || typeof password !== 'string' || password.length > 128) return false
  const candidate = await derive(password, account.salt, 64)
  return timingSafeEqual(candidate, Buffer.from(account.hash, 'hex'))
}

export async function sessionStore(collection) {
  const memory = new Map()
  if (collection) await collection.createIndex({ expires: 1 }, { expireAfterSeconds: 0 })
  const key = token => createHash('sha256').update(token).digest('hex')
  return {
    async get(token) {
      if (!token) return null
      const id = key(token)
      const data = collection ? await collection.findOne({ _id: id }) : memory.get(id)
      return data && data.expires.getTime() > Date.now() ? data : null
    },
    async delete(token) {
      if (!token) return
      if (collection) await collection.deleteOne({ _id: key(token) })
      else memory.delete(key(token))
    },
    async create(account, maxAge) {
      const token = randomBytes(32).toString('hex')
      const data = { _id: key(token), account, expires: new Date(Date.now() + maxAge) }
      if (collection) await collection.insertOne(data)
      else memory.set(data._id, data)
      return token
    },
    async preview(token, role) {
      if (collection) await collection.updateOne({ _id: key(token) }, { $set: { previewRole: role } })
      else memory.get(key(token)).previewRole = role
    },
  }
}

export function installSchoolRoutes(app, operations, today) {
  const principal = (req) => {
    if (req.user.role !== 'principal' || !req.workspace.schoolId) throw fail(403, 'This action requires a school principal account.')
  }
  app.get('/api/onboarding', (req, res) => {
    principal(req)
    const { profile, sections, academic, schoolCode, trialEndsAt, trialStartedAt } = req.workspace
    res.json({ profile, sections, academic, schoolCode, trialEndsAt, trialStartedAt })
  })
  app.put('/api/onboarding', async (req, res) => {
    principal(req)
    const { profile, academic, activate } = req.body || {}
    if (typeof activate !== 'boolean') throw fail(400, 'Choose whether to activate the school.')
    const address = text(profile?.address, 300)
    const phone = text(profile?.phone, 30)
    const registrationNumber = text(profile?.registrationNumber, 60)
    const name = text(academic?.name)
    const start = text(academic?.start, 10)
    const end = text(academic?.end, 10)
    const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day + 'T00:00Z').toISOString().slice(0, 10) === day
    if ((start && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start)) || !validDay(start))) ||
        (end && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number.isFinite(Date.parse(end)) || !validDay(end))) || (start && end && start >= end)) {
      throw fail(400, 'Enter valid session dates with the end after the start.')
    }
    const updated = await operations.change(req.workspaceId, state => {
      if (activate && (!address || !phone || !name || !start || !end || !state.sections.length)) {
        throw fail(400, 'Complete the school information and academic session and add at least one section.')
      }
      const started = activate && !state.trialStartedAt ? new Date().toISOString() : state.trialStartedAt
      return { ...state, profile: { address, phone, registrationNumber }, academic: { name, start, end }, trialStartedAt: started,
        trialEndsAt: started ? new Date(Date.parse(started) + trialLength).toISOString() : null }
    })
    res.json({ trialStartedAt: updated.trialStartedAt, trialEndsAt: updated.trialEndsAt })
  })
  app.post('/api/sections', async (req, res) => {
    principal(req)
    const item = { id: randomUUID(), ...sectionFields(req.body), schoolId: req.workspace.schoolId }
    await operations.change(req.workspaceId, state => {
      assertUniqueSection(state.sections, item)
      return { ...state, sections: [...state.sections, item] }
    })
    res.status(201).json({ section: item })
  })
  app.patch('/api/sections/:id', async (req, res) => {
    principal(req)
    const fields = sectionFields(req.body)
    const id = req.params.id
    const next = await operations.change(req.workspaceId, state => {
      const previous = state.sections.find(item => item.id === id)
      if (!previous) throw fail(404, 'That section could not be found.')
      const item = { ...previous, ...fields }
      assertUniqueSection(state.sections, item)
      return { ...state, sections: state.sections.map(section => section.id === id ? item : section) }
    })
    res.json({ section: next.sections.find(item => item.id === id) })
  })
  app.get('/api/memberships', (req, res) => {
    principal(req)
    res.json({ members: req.workspace.members.map(({ id, name, identifier, role, sectionId, sectionIds, active }) =>
      ({ id, name, identifier, role, sectionId, sectionIds: assignedSections({ sectionId, sectionIds }), active: active !== false })) })
  })
  app.get('/api/memberships/:id', (req, res) => {
    principal(req)
    const member = req.workspace.members.find(item => item.id === req.params.id)
    if (!member) throw fail(404, 'That school account could not be found.')
    const student = member.role === 'student' ? req.workspace.students.find(item => item.id === member.id) : undefined
    res.json({ name: member.name, role: member.role, sectionId: member.sectionId, sectionIds: assignedSections(member), profile: member.profile || {}, enrolledOn: student?.enrolledOn, roll: student?.roll })
  })
  app.post('/api/memberships', async (req, res) => {
    principal(req)
    const { role, sectionId } = req.body || {}
    const name = text(req.body?.name, 80)
    const identifier = normalizeIdentifier(req.body?.identifier)
    if (!name || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(identifier) || !['teacher', 'student'].includes(role)) throw fail(400, 'Enter a name, role and valid username or admission number.')
    const initialPassword = randomBytes(15).toString('base64url')
    const id = randomUUID()
    const credentials = await passwordHash(initialPassword)
    const profile = memberProfile(req.body, role, today)
    const enrolledOn = role === 'student' ? profile.joiningDate || today() : undefined
    if (role === 'student') delete profile.joiningDate
    const member = { id, schoolId: req.workspace.schoolId, name, identifier, role, profile, ...credentials, version: 1, mustChange: true }
    await operations.change(req.workspaceId, state => {
      if (state.members.some(item => item.identifier === identifier)) throw fail(409, 'That username or admission number is already in use.')
      if (role === 'teacher') return { ...state, members: [...state.members, { ...member, ...teacherAssignments(req.body, state.sections) }] }
      if (!state.sections.some(item => item.id === sectionId)) throw fail(400, 'Select a school section.')
      enforceEnrollmentLimit(state)
      const student = { id, schoolId: state.schoolId, name, sectionId, admissionNumber: identifier, enrolledOn,
        roll: rollAllocator(state, sectionId)(req.body.roll) }
      return { ...state, members: [...state.members, { ...member, sectionId }], students: [...state.students, student] }
    })
    res.status(201).json({ identifier, initialPassword })
  })
  app.patch('/api/memberships/:id', async (req, res) => {
    principal(req)
    const { action } = req.body || {}
    if (!['activate', 'deactivate', 'reset-password', 'edit-profile'].includes(action)) throw fail(400, 'Choose a valid account action.')
    const initialPassword = action === 'reset-password' ? randomBytes(15).toString('base64url') : null
    const credentials = initialPassword ? await passwordHash(initialPassword) : {}
    const next = await operations.change(req.workspaceId, state => {
      const member = state.members.find(item => item.id === req.params.id)
      if (!member) throw fail(404, 'That school account could not be found.')
      if (action === 'edit-profile') {
        const name = text(req.body.name, 80)
        if (!name) throw fail(400, 'Enter a full name.')
        const profile = memberProfile(req.body, member.role, today)
        if (member.role === 'student') delete profile.joiningDate
        const assignments = member.role === 'teacher' ? teacherAssignments(req.body, state.sections) : {}
        const updated = { ...member, name, profile, ...assignments }
        return { ...state, members: state.members.map(item => item.id === member.id ? updated : item),
          students: state.students.map(item => item.id === member.id ? {
            ...item, name, roll: req.body.roll !== undefined && req.body.roll !== '' && req.body.roll !== item.roll ?
              rollAllocator(state, item.sectionId, state.students, item.id)(req.body.roll) : item.roll,
          } : item) }
      }
      const updated = { ...member, version: member.version + 1, ...(initialPassword ? { ...credentials, mustChange: true } : { active: action === 'activate' }) }
      return { ...state, members: state.members.map(item => item.id === member.id ? updated : item),
        accountEvents: [...(state.accountEvents || []), { schoolId: state.schoolId, memberId: member.id, action,
          at: new Date().toISOString(), actor: req.user.name }] }
    })
    const member = next.members.find(item => item.id === req.params.id)
    res.json(initialPassword ? { identifier: member.identifier, initialPassword } : { ok: true })
  })
  app.post('/api/change-password', async (req, res) => {
    const { currentPassword, newPassword } = req.body || {}
    if (typeof currentPassword !== 'string' || currentPassword === newPassword) throw fail(400, 'Enter the current password and a different new password.')
    const identity = req.session.account
    const member = identity.memberId ? req.workspace.members?.find(item => item.id === identity.memberId) : req.workspace.owner
    if (!identity.version || !await checkPassword(currentPassword, member)) throw fail(401, 'Check your current password.')
    const credentials = await passwordHash(newPassword)
    await operations.change(req.workspaceId, state => {
      const source = identity.memberId ? state.members.find(item => item.id === identity.memberId) : state.owner
      if (source?.version !== identity.version) throw fail(409, 'Your password changed. Sign in again.')
      const updated = { ...source, ...credentials, version: source.version + 1, mustChange: false }
      return identity.memberId ? { ...state, members: state.members.map(item => item.id === updated.id ? updated : item) } : { ...state, owner: updated }
    })
    res.json({ ok: true })
  })
}
