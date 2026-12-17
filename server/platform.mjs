import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { fail, trialLength } from './school.mjs'

const paymentMethods = ['Bank transfer', 'JazzCash', 'Easypaisa']
const defaultPlans = [
  { id: 'starter', name: 'Starter', monthlyMinor: 149900, studentLimit: 150, enabled: true },
  { id: 'standard', name: 'Standard', monthlyMinor: 249900, studentLimit: 400, enabled: true },
  { id: 'premium', name: 'Premium', monthlyMinor: 399900, studentLimit: 800, enabled: true },
]
const string = (value, length) => typeof value === 'string' && value.trim().length <= length ? value.trim() : ''
export function accessEnd(workspace) {
  return workspace.subscription?.endsAt || workspace.trialEndsAt
}
export function subscriptionStatus(workspace, now = Date.now()) {
  if (workspace.subscription?.suspended) return 'Suspended'
  const end = Date.parse(accessEnd(workspace))
  if (end > now) return workspace.subscription?.endsAt ? 'Active' : 'Trialing'
  if (workspace.subscriptionPayments?.some(item => item.status === 'Pending')) return 'Payment Pending'
  return workspace.trialStartedAt ? 'Expired' : 'Setup'
}

function publicPayment({ proof, ...record }) { return record }
function same(a, b) {
  const first = Buffer.from(a)
  const second = Buffer.from(b)
  return first.length === second.length && timingSafeEqual(first, second)
}
export function totpAt(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', secret).update(counter).digest()
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}

export async function installPlatform(app, db, operations, sessions, cookie) {
  const plans = db?.collection('subscriptionPlans')
  const workspaces = db?.collection('workspaces')
  const platform = db?.collection('platformState')
  const fromEnv = {
    email: process.env.PLATFORM_ADMIN_EMAIL,
    password: process.env.PLATFORM_ADMIN_PASSWORD,
    secret: process.env.PLATFORM_TOTP_SECRET_HEX,
  }
  const enabled = Boolean(platform && fromEnv.email && fromEnv.password?.length >= 16 && /^[a-f0-9]{40,}$/i.test(fromEnv.secret || '') && fromEnv.secret.length % 2 === 0)
  if (plans) for (const { id, ...plan } of defaultPlans) await plans.updateOne({ _id: id }, { $setOnInsert: plan }, { upsert: true })
  if (workspaces) {
    await workspaces.createIndex({ schoolId: 1 }, { unique: true, sparse: true })
    await workspaces.createIndex({ 'subscriptionPayments.verifiedReference': 1 }, { unique: true, sparse: true })
  }
  const key = req => (req.headers.cookie || '').match(/(?:^|;\s*)novbix_platform=([a-f0-9]{64})(?:;|$)/)?.[1]
  const availablePlans = async () => plans ? (await plans.find().sort({ monthlyMinor: 1 }).toArray()).map(({ _id, ...plan }) => ({ id: _id, ...plan })) : []
  let loginAttempts = []
  app.post('/api/platform/login', async (req, res) => {
    if (!enabled) throw fail(503, 'Platform sign-in has not been configured.')
    const now = Date.now()
    loginAttempts = loginAttempts.filter(time => time > now - 300000)
    if (loginAttempts.length >= 10) throw fail(429, 'Too many attempts. Try again later.')
    loginAttempts.push(now)
    const { email, password, code } = req.body || {}
    if (!same(string(email, 160).toLowerCase(), fromEnv.email.toLowerCase()) ||
        typeof password !== 'string' || password.length > 160 || !same(password, fromEnv.password) || !/^\d{6}$/.test(code || '')) {
      throw fail(401, 'Check your administrator credentials and authenticator code.')
    }
    const step = Math.floor(now / 30000)
    const secret = Buffer.from(fromEnv.secret, 'hex')
    const accepted = [step, step - 1, step + 1].find(candidate => same(totpAt(secret, candidate), String(code)))
    if (accepted === undefined) throw fail(401, 'Check your administrator credentials and authenticator code.')
    await platform.updateOne({ _id: 'admin-totp' }, { $setOnInsert: { step: -1 } }, { upsert: true })
    if (!(await platform.updateOne({ _id: 'admin-totp', step: { $lt: accepted } }, { $set: { step: accepted } })).modifiedCount) {
      throw fail(401, 'This authenticator code has already been used.')
    }
    await sessions.delete(key(req))
    const maxAge = 2 * 60 * 60 * 1000
    const token = await sessions.create({ role: 'super-admin', email: fromEnv.email }, maxAge)
    res.cookie('novbix_platform', token, { ...cookie, maxAge }).json({ ok: true })
  })
  app.use('/api/platform', async (req, res, next) => {
    const session = await sessions.get(key(req))
    if (!enabled || session?.account.role !== 'super-admin' || session.account.email !== fromEnv.email) {
      return res.status(401).json({ error: 'Please sign in to platform administration.' })
    }
    next()
  })
  app.post('/api/platform/logout', async (req, res) => {
    await sessions.delete(key(req))
    res.clearCookie('novbix_platform', cookie).json({ ok: true })
  })
  app.get('/api/platform/schools', async (req, res) => {
    const data = await workspaces.aggregate([
      { $match: { schoolId: { $exists: true } } },
      { $project: { _id: 0, schoolId: 1, schoolName: 1, schoolCode: 1, trialStartedAt: 1, trialEndsAt: 1, subscription: 1,
        students: { $add: [{ $size: '$students' }, { $size: { $filter: { input: '$admissions', as: 'item', cond: { $eq: ['$$item.status', 'Enrolled'] } } } }] },
        teachers: { $size: { $filter: { input: '$members', as: 'item', cond: { $eq: ['$$item.role', 'teacher'] } } } },
        subscriptionPayments: { $map: { input: { $ifNull: ['$subscriptionPayments', []] }, as: 'item', in: { id: '$$item.id',
          status: '$$item.status', amountMinor: '$$item.amountMinor', method: '$$item.method', reference: '$$item.reference',
          planName: '$$item.planName', submittedAt: '$$item.submittedAt', reviewedAt: '$$item.reviewedAt', note: '$$item.note' } } } } },
    ]).toArray()
    const schools = data.map(value => ({ ...value, status: subscriptionStatus(value) }))
    const verifiedMinor = schools.flatMap(item => item.subscriptionPayments).filter(item => item.status === 'Verified')
      .reduce((sum, item) => sum + item.amountMinor, 0)
    res.json({ schools, plans: await availablePlans(), verifiedMinor })
  })
  app.put('/api/platform/plans/:id', async (req, res) => {
    const id = req.params.id
    const name = string(req.body?.name, 80)
    const { monthlyMinor, studentLimit, enabled } = req.body || {}
    if (!/^[a-z0-9-]{2,30}$/.test(id) || !name || !Number.isSafeInteger(monthlyMinor) || monthlyMinor < 100 ||
      monthlyMinor > 100000000 || !Number.isSafeInteger(studentLimit) || studentLimit < 1 || typeof enabled !== 'boolean') {
      throw fail(400, 'Enter a plan name, monthly price, student limit and status.')
    }
    await plans.updateOne({ _id: id }, { $set: { name, monthlyMinor, studentLimit, enabled } }, { upsert: true })
    res.json({ ok: true })
  })
  app.get('/api/platform/schools/:schoolId/payments/:id/proof', async (req, res) => {
    const workspace = await workspaces.findOne({ schoolId: req.params.schoolId }, { projection: { subscriptionPayments: 1 } })
    const item = workspace?.subscriptionPayments?.find(value => value.id === req.params.id)
    if (!item) throw fail(404, 'That payment proof could not be found.')
    res.attachment('subscription-proof.' + (item.proof.type === 'image/png' ? 'png' : 'jpg')).type(item.proof.type).send(Buffer.from(item.proof.data, 'base64'))
  })
  app.patch('/api/platform/schools/:schoolId/payments/:id', async (req, res) => {
    const workspace = await workspaces.findOne({ schoolId: req.params.schoolId }, { projection: { _id: 1 } })
    const { status } = req.body || {}
    const note = string(req.body?.note, 400)
    if (!workspace) throw fail(404, 'That school could not be found.')
    if (!['Verified', 'Rejected'].includes(status) || !note) throw fail(400, 'Choose a verification decision and provide a note.')
    const reviewedAt = new Date().toISOString()
    try { await operations.change(workspace._id, state => {
      const payment = state.subscriptionPayments?.find(item => item.id === req.params.id)
      if (!payment) throw fail(404, 'That payment could not be found.')
      if (payment.status !== 'Pending') throw fail(409, 'This payment has already been reviewed.')
      const start = Math.max(Date.parse(reviewedAt), Date.parse(accessEnd(state)) || 0)
      return { ...state, ...(status === 'Verified' ? { subscription: { plan: payment.plan, planName: payment.planName,
        studentLimit: payment.studentLimit, startedAt: new Date(start).toISOString(), endsAt: new Date(start + trialLength).toISOString(), suspended: false } } : {}),
        subscriptionPayments: state.subscriptionPayments.map(item => item.id === payment.id ?
          { ...item, status, note, reviewedAt, reviewedBy: fromEnv.email,
            ...(status === 'Verified' ? { verifiedReference: item.method + ':' + item.reference.toLowerCase() } : {}) } : item),
      }
    }) } catch (error) {
      if (error.code === 11000) throw fail(409, 'That transaction reference has already been verified.')
      throw error
    }
    res.json({ ok: true })
  })
  return { enabled, availablePlans }
}

export function installSubscription(app, operations, platform) {
  const principal = req => {
    if (req.user.role !== 'principal' || !req.workspace.schoolId) throw fail(403, 'Only the school principal can manage its subscription.')
  }
  const methods = () => paymentMethods.map(method => ({
    method, instructions: process.env['PAYMENT_' + method.toUpperCase().replace(' ', '_')],
  })).filter(item => item.instructions)
  app.get('/api/subscription', async (req, res) => {
    principal(req)
    res.json({
      status: subscriptionStatus(req.workspace), endsAt: accessEnd(req.workspace),
      plans: (await platform.availablePlans()).filter(plan => plan.enabled), methods: methods(),
      payments: (req.workspace.subscriptionPayments || []).map(publicPayment),
      available: platform.enabled,
    })
  })
  app.post('/api/subscription', async (req, res) => {
    principal(req)
    if (!platform.enabled) throw fail(503, 'Subscription verification has not been configured.')
    if (!req.workspace.trialStartedAt) throw fail(403, 'Activate your school before subscribing.')
    const { planId, method, proof } = req.body || {}
    const reference = string(req.body?.reference, 120)
    const plan = (await platform.availablePlans()).find(item => item.id === planId && item.enabled)
    if (!plan || !methods().some(item => item.method === method) || !reference || typeof proof !== 'string' ||
        proof.length < 16 || proof.length > 410000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(proof)) {
      throw fail(400, 'Choose a plan and payment method, enter the reference, and attach a proof image under 300 KB.')
    }
    const bytes = Buffer.from(proof, 'base64')
    const type = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png' :
      bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'image/jpeg' : null
    if (!type || bytes.length > 300000) throw fail(400, 'Upload a PNG or JPEG proof image under 300 KB.')
    const payment = { id: randomUUID(), schoolId: req.workspace.schoolId, plan: plan.id, planName: plan.name,
      studentLimit: plan.studentLimit, amountMinor: plan.monthlyMinor, method, reference, status: 'Pending',
      submittedAt: new Date().toISOString(), proof: { type, data: proof } }
    await operations.change(req.workspaceId, state => {
      const payments = state.subscriptionPayments || []
      if (payments.some(item => item.status === 'Pending' || (item.method === method && item.reference.toLowerCase() === reference.toLowerCase()))) {
        throw fail(409, 'A payment is already pending or uses this reference.')
      }
      const enrolledCount = state.students.length + state.admissions.filter(item => item.status === 'Enrolled').length
      if (enrolledCount > plan.studentLimit) throw fail(409, 'This plan does not cover your current enrollment.')
      return { ...state, subscriptionPayments: [...payments, payment] }
    })
    res.status(201).json({ payment: publicPayment(payment) })
  })
}
