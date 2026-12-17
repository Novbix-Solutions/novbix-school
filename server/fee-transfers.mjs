import { randomUUID } from 'node:crypto'
import { fail } from './school.mjs'
import { feeTotal } from './workflows.mjs'

const clean = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : ''
const validAmount = value => Number.isSafeInteger(value) && value > 0 && value <= 10000000
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const missing = () => { throw fail(404, 'That fee record could not be found.') }
const availableBalance = voucher => (voucher.amountMinor ?? voucher.amount * 100) - feeTotal(voucher)

export function addFeePayment(state, voucher, payment) {
  if (payment.amountMinor > availableBalance(voucher)) throw fail(409, 'Payment exceeds the outstanding balance.')
  if (payment.reference && state.vouchers.some(item => item.payments.some(p =>
    p.method === payment.method && p.reference?.toLowerCase() === payment.reference.toLowerCase()))) {
    throw fail(409, 'That payment reference is already recorded.')
  }
  return { ...voucher, payments: [...voucher.payments, payment] }
}

export function installFeeTransfers(app, operations, today, files) {
  const principal = req => {
    if (req.user.role !== 'principal' || !req.workspace.schoolId) throw fail(403, 'A registered school principal is required.')
  }
  const voucherFor = req => {
    const voucher = req.workspace.vouchers.find(item => item.id === req.params.id)
    if (!voucher || !req.workspace.schoolId ||
      !(req.user.role === 'principal' || (req.user.role === 'student' && voucher.studentId === req.user.studentId))) missing()
    return voucher
  }
  const replace = (state, voucher) => ({ ...state, vouchers: state.vouchers.map(item => item.id === voucher.id ? voucher : item) })
  const getVoucher = (state, id) => state.vouchers.find(item => item.id === id) || missing()

  app.get('/api/fee-bank-accounts', (req, res) => {
    principal(req)
    res.json({ accounts: req.workspace.feeBankAccounts || [] })
  })
  async function saveAccount(req, res) {
    principal(req)
    const bankName = clean(req.body?.bankName, 100)
    const title = clean(req.body?.title, 120)
    const accountNumber = clean(req.body?.accountNumber, 45).replace(/[\s-]/g, '')
    const iban = clean(req.body?.iban, 42).replace(/\s/g, '').toUpperCase()
    const active = req.body?.active
    if (!bankName || !title || (req.body?.accountNumber && !accountNumber) || (req.body?.iban && !iban) || (!accountNumber && !iban) ||
        (accountNumber && !/^\d{6,35}$/.test(accountNumber)) ||
        (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) || typeof active !== 'boolean') {
      throw fail(400, 'Enter the bank, account title, and a valid account number or IBAN.')
    }
    const id = req.params.id || randomUUID()
    const account = { id, schoolId: req.workspace.schoolId, bankName, title, accountNumber, iban, active }
    await operations.change(req.workspaceId, state => {
      const accounts = state.feeBankAccounts || []
      if (req.params.id && !accounts.some(item => item.id === id)) missing()
      if (accounts.some(item => item.id !== id && ((iban && item.iban === iban) ||
        (accountNumber && item.accountNumber === accountNumber && item.bankName.toLowerCase() === bankName.toLowerCase())))) {
        throw fail(409, 'That bank account is already configured.')
      }
      return { ...state, feeBankAccounts: [...accounts.filter(item => item.id !== id), account] }
    })
    res.status(req.params.id ? 200 : 201).json({ account })
  }
  app.post('/api/fee-bank-accounts', saveAccount)
  app.patch('/api/fee-bank-accounts/:id', saveAccount)

  app.patch('/api/vouchers/:id', async (req, res) => {
    if (req.user.role !== 'principal') throw fail(403, 'A principal account is required.')
    const { amount, due } = req.body || {}
    const reason = clean(req.body?.reason, 300)
    if (!validAmount(amount) || !validDay(due) || !reason) throw fail(400, 'Enter a valid amount, due date, and reason for the change.')
    await operations.change(req.workspaceId, state => {
      const voucher = getVoucher(state, req.params.id)
      if (voucher.payments.length || voucher.transferProofs?.some(item => item.status === 'Pending')) {
        throw fail(409, 'A voucher with a recorded payment or pending transfer proof cannot be edited.')
      }
      return replace(state, { ...voucher, amount, amountMinor: amount * 100, due,
        amendments: [...(voucher.amendments || []), { previousAmount: voucher.amount, previousDue: voucher.due, amount, due,
          reason, by: req.user.name, at: new Date().toISOString() }] })
    })
    res.json({ ok: true })
  })

  app.get('/api/vouchers/:id/transfers', (req, res) => {
    const voucher = voucherFor(req)
    const accounts = (req.workspace.feeBankAccounts || []).filter(item => item.active)
      .map(({ id, bankName, title, accountNumber, iban }) => ({ id, bankName, title, accountNumber, iban }))
    res.json({ accounts, proofs: voucher.transferProofs || [] })
  })

  app.post('/api/vouchers/:id/transfer-proofs', async (req, res) => {
    const voucher = voucherFor(req)
    if (req.user.role !== 'student') throw fail(403, 'Students can submit their own transfer proofs.')
    if (!files) throw fail(503, 'Transfer proof storage is unavailable.')
    const { bankId, amount, date, image } = req.body || {}
    const reference = clean(req.body?.reference, 120)
    const bank = req.workspace.feeBankAccounts?.find(item => item.id === bankId && item.active)
    if (!bank || !validAmount(amount) || !validDay(date) || date > today() || !reference ||
        typeof image !== 'string' || image.length > 2666668 || image.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      throw fail(400, 'Choose a bank, enter the amount, date and reference, and attach an image up to 2 MB.')
    }
    const bytes = Buffer.from(image, 'base64')
    const type = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png' :
      bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpeg' : null
    if (bytes.length < 16 || bytes.length > 2000000 || !type) throw fail(400, 'Upload a PNG or JPEG image up to 2 MB.')
    const verify = state => {
      const current = getVoucher(state, voucher.id)
      if (current.studentId !== req.user.studentId) missing()
      if (!state.feeBankAccounts?.some(item => item.id === bankId && item.active)) throw fail(409, 'That bank account is no longer available.')
      if (amount * 100 > availableBalance(current)) throw fail(409, 'Transfer amount exceeds the outstanding balance.')
      if (current.transferProofs?.some(item => item.status === 'Pending')) throw fail(409, 'This voucher already has a transfer awaiting review.')
      return current
    }
    verify(req.workspace)
    const proof = { id: randomUUID(), bankId, bankName: bank.bankName, amount, date, reference, status: 'Pending', submittedAt: new Date().toISOString() }
    await files.insertOne({ _id: proof.id, schoolId: req.workspace.schoolId, voucherId: voucher.id, type, image })
    await operations.change(req.workspaceId, state => {
      const current = verify(state)
      return replace(state, { ...current, transferProofs: [...(current.transferProofs || []), proof] })
    })
    res.status(201).json({ proof })
  })

  app.get('/api/vouchers/:id/transfer-proofs/:proofId', async (req, res) => {
    const voucher = voucherFor(req)
    if (!voucher.transferProofs?.some(item => item.id === req.params.proofId)) missing()
    const file = await files?.findOne({ _id: req.params.proofId, schoolId: req.workspace.schoolId, voucherId: voucher.id })
    if (!file) missing()
    res.attachment('transfer-proof.' + file.type).type('image/' + file.type).send(Buffer.from(file.image, 'base64'))
  })
  app.patch('/api/vouchers/:id/transfer-proofs/:proofId', async (req, res) => {
    principal(req)
    voucherFor(req)
    const { status } = req.body || {}
    const note = clean(req.body?.note, 300)
    if (!['Approved', 'Rejected'].includes(status) || !note) throw fail(400, 'Choose a decision and enter a review note.')
    await operations.change(req.workspaceId, state => {
      const voucher = getVoucher(state, req.params.id)
      const proof = voucher.transferProofs?.find(item => item.id === req.params.proofId)
      if (!proof) missing()
      if (proof.status !== 'Pending') throw fail(409, 'This proof has already been reviewed.')
      const payment = { id: proof.id, amount: proof.amount, amountMinor: proof.amount * 100, method: 'Bank transfer',
        reference: proof.reference, date: proof.date, receivedBy: req.user.name }
      const updated = status === 'Approved' ? addFeePayment(state, voucher, payment) : voucher
      return replace(state, { ...updated, transferProofs: voucher.transferProofs.map(item => item.id === proof.id ?
        { ...item, status, note, reviewedBy: req.user.name, reviewedAt: new Date().toISOString() } : item) })
    })
    res.json({ ok: true })
  })
}
