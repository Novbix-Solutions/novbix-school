import { randomUUID } from 'node:crypto'
import { fail } from './school.mjs'
import { methods, staffStatuses } from '../shared/payroll-options.mjs'

export const emptyPayroll = () => ({ structures: [], records: [], advances: [], audit: [], attendance: [], leave: [] })
const sum = (items, field = 'amount') => items.reduce((total, item) => total + item[field], 0)
export const isMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '2000-01' && value <= '2199-12'
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value
const money = (n, min = 0) => {
  if (!Number.isSafeInteger(n) || n < min || n > 1000000000) throw fail(400, 'Enter a valid PKR amount.')
  return n
}
const label = (value, max = 300) => typeof value === 'string' && value.trim().length <= max ? value.trim() : ''
const required = value => {
  const clean = label(value)
  if (!clean) throw fail(400, 'Enter a description or reason.')
  return clean
}
const select = (value, allowed) => {
  if (!allowed.includes(value)) throw fail(400, 'Choose a valid option.')
  return value
}
const addMonth = (month, count) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + count)
  return date.toISOString().slice(0, 7)
}
export const effectAt = (state, date) => state.structures.filter(item => item.effective <= date)
  .sort((a, b) => b.effective.localeCompare(a.effective))[0]
export const paid = record => sum(record.payments.filter(item => !item.reversal))
export const recovered = advance => sum(advance.schedule.filter(item => item.settlement))
export const outstanding = advance => sum(advance.disbursements) - recovered(advance)

export function installmentPlan(amount, month, count) {
  const base = Math.floor(amount / count)
  return Array.from({ length: count }, (_, i) => ({ id: randomUUID(), month: addMonth(month, i),
    amount: i === count - 1 ? amount - base * i : base })).filter(item => item.amount > 0)
}

export function calculate(record, adjustments = record.adjustments, recovery = record.recovery) {
  const gross = record.basic + record.transport + record.medical + (record.otherAllowance || 0) + sum(adjustments.filter(item => item.kind !== 'Deduction'))
  const deductions = record.recurring + sum(adjustments.filter(item => item.kind === 'Deduction'))
  const advance = sum(recovery)
  return { gross, deductions, advance, net: Math.max(0, gross - deductions - advance), reviewRequired: deductions + advance > gross }
}

export function draftFor(state, teacher, month, preferences = {}) {
  if (!isMonth(month)) throw fail(400, 'Choose a payroll month.')
  const first = month + '-01'
  const end = new Date(Date.parse(addMonth(month, 1) + '-01') - 86400000).toISOString().slice(0, 10)
  const joining = teacher.profile?.joiningDate
  if (joining && joining > end) return null
  // Increments that start mid-month take effect at the next period. A first structure may start mid-month.
  const start = joining && joining > first ? joining : first
  const structure = effectAt(state, start) || state.structures.filter(item => item.effective > start && item.effective <= end)
    .sort((a, b) => a.effective.localeCompare(b.effective))[0]
  if (!structure || !structure.active) return null
  const startDate = start > structure.effective ? start : structure.effective
  const endDate = structure.employmentEnd && structure.employmentEnd < end ? structure.employmentEnd : end
  if (endDate < startDate) return null
  const totalDays = Number(end.slice(8))
  const payableDays = Number(endDate.slice(8)) - Number(startDate.slice(8)) + 1
  const prorate = amount => preferences.proration === 'None' ? amount : Math.round(amount * payableDays / totalDays)
  const recovery = state.advances.flatMap(advance => advance.schedule
    .filter(item => item.month === month && !item.settlement)
    .map(item => ({ advanceId: advance.id, id: item.id, amount: item.amount })))
  const record = { id: randomUUID(), month, structureId: structure.id, teacherName: teacher.name, designation: structure.designation,
    basic: prorate(structure.basic), transport: prorate(structure.transport), medical: prorate(structure.medical),
    otherAllowance: prorate(structure.otherAllowance || 0), allowanceLabel: structure.allowanceLabel,
    recurring: prorate(structure.recurring), due: month + '-' + String(structure.payDay).padStart(2, '0'), payableDays,
    adjustments: [], recovery, payments: [], approval: 'Draft' }
  return { ...record, ...calculate(record) }
}

function find(items, id, name) {
  const item = items.find(value => value.id === id)
  if (!item) throw fail(404, name + ' could not be found.')
  return item
}
function payment(body, today, actor) {
  const date = body.date || today
  if (!day(date) || date > today) throw fail(400, 'Enter a valid payment date.')
  const method = select(body.method, methods)
  const reference = label(body.reference, 100)
  if (method !== 'Cash' && !reference) throw fail(400, 'Enter a transaction reference.')
  return { id: randomUUID(), amount: money(body.amount, 1), date, method, reference, note: label(body.note), recordedBy: actor.name }
}
function duplicateReference(state, item) {
  if (!item.reference) return
  const prior = [...state.records.flatMap(record => record.payments), ...state.advances.flatMap(advance => advance.disbursements)]
  if (prior.some(entry => entry.method === item.method && entry.reference.toLowerCase() === item.reference.toLowerCase())) {
    throw fail(409, 'That payment reference is already recorded for this teacher.')
  }
}
function checkAdvancePolicy(state, amount, today, preferences, ignored) {
  const salary = effectAt(state, today)
  const active = state.advances.filter(item => item.id !== ignored && item.status === 'Approved' &&
    (sum(item.disbursements) < item.approved || outstanding(item) > 0)).length
  if ((preferences.maxAdvance && amount > preferences.maxAdvance) ||
      (preferences.maxPercent && (!salary?.active || amount * 100 > salary.basic * preferences.maxPercent)) ||
      (preferences.maxActive && active >= preferences.maxActive)) {
    throw fail(409, 'This amount or number of advances exceeds the school policy.')
  }
}
function postRecovery(state, record, date) {
  for (const link of record.recovery) {
    const advance = find(state.advances, link.advanceId, 'Advance')
    const item = find(advance.schedule, link.id, 'Installment')
    if (item.settlement || item.amount !== link.amount || item.month !== record.month || outstanding(advance) < link.amount) {
      throw fail(409, 'A recovery installment changed. Review the payroll before settling.')
    }
    item.settlement = { payrollId: record.id, date }
    item.recoveryEvents = [...(item.recoveryEvents || []), { ...item.settlement }]
  }
  record.settledOn = date
}
function verifyRecovery(state, record) {
  const currentIds = state.advances.flatMap(advance => advance.schedule.filter(item => item.month === record.month && !item.settlement).map(item => item.id))
  if (currentIds.length !== record.recovery.length) throw fail(409, 'Refresh the draft recovery amounts before approval.')
  for (const link of record.recovery) {
    const advance = find(state.advances, link.advanceId, 'Advance')
    const item = find(advance.schedule, link.id, 'Installment')
    if (item.settlement || item.month !== record.month || item.amount !== link.amount) throw fail(409, 'Refresh the draft recovery amounts before approval.')
  }
}

export function applyPayroll(original, teacher, command, actor, today, preferences = {}) {
  const state = structuredClone(original)
  if (!command || typeof command !== 'object') throw fail(400, 'Choose a payroll action.')
  const { action, key } = command
  if (typeof key !== 'string' || !/^[a-zA-Z0-9:-]{8,90}$/.test(key)) throw fail(400, 'A valid request key is required.')
  if (state.audit.some(item => item.key === key && item.actorId === actor.id)) return original
  if (actor.role !== 'principal' && !(actor.role === 'teacher' && ['request', 'leave-request'].includes(action))) throw fail(403, 'This payroll action requires a principal.')
  state.attendance ??= []
  state.leave ??= []
  let target
  let reason
  let details
  switch (action) {
    case 'structure': {
      if (!day(command.effective)) throw fail(400, 'Choose a valid effective date.')
      if (command.employmentEnd && (!day(command.employmentEnd) || command.employmentEnd < command.effective)) throw fail(400, 'Choose a valid last employment date.')
      if (state.structures.some(item => item.effective === command.effective)) throw fail(409, 'A structure already starts on that date.')
      const previous = effectAt(state, command.effective)
      const payDay = command.payDay ?? previous?.payDay ?? 5
      if (!Number.isInteger(payDay) || payDay < 1 || payDay > 28) throw fail(400, 'Choose a pay day from 1 to 28.')
      reason = previous ? required(command.reason) : label(command.reason)
      target = { id: randomUUID(), effective: command.effective, basic: money(command.basic), transport: money(command.transport ?? 0),
        medical: money(command.medical ?? 0), recurring: money(command.recurring ?? 0), payDay, active: command.active !== false,
        otherAllowance: money(command.otherAllowance ?? 0), allowanceLabel: label(command.allowanceLabel, 80) || 'Other allowance',
        employmentEnd: command.employmentEnd || null,
        employment: select(command.employment, ['Full-time', 'Part-time', 'Contract']), designation: label(command.designation, 80),
        method: select(command.method || 'Cash', methods), reason, previousBasic: previous?.basic ?? null,
        increase: previous ? command.basic - previous.basic : null, approvedBy: actor.name, approvedOn: today }
      state.structures.push(target)
      break
    }
    case 'generate': {
      if (!isMonth(command.month)) throw fail(400, 'Choose a payroll month.')
      if (state.records.some(item => item.month === command.month)) return original
      target = draftFor(state, teacher, command.month, preferences)
      if (!target) throw fail(409, 'No active salary structure covers this period.')
      state.records.push(target)
      break
    }
    case 'adjust':
    case 'remove-adjustment':
    case 'refresh-recovery':
    case 'review':
    case 'reopen':
    case 'approve':
    case 'cancel':
    case 'pay':
    case 'reverse': {
      const record = find(state.records, command.id, 'Payroll')
      target = record
      if (['adjust', 'remove-adjustment', 'refresh-recovery'].includes(action)) {
        if (record.approval !== 'Draft') throw fail(409, 'Only draft payroll can be changed.')
        if (action === 'adjust') {
          reason = required(command.description)
          details = { id: randomUUID(), kind: select(command.kind, ['Allowance', 'Bonus', 'Overtime', 'Deduction']),
            amount: money(command.amount, 1), description: reason, approvedBy: actor.name, date: today }
          record.adjustments.push(details)
        } else if (action === 'remove-adjustment') {
          reason = required(command.reason)
          details = find(record.adjustments, command.adjustmentId, 'Adjustment')
          record.adjustments = record.adjustments.filter(item => item.id !== details.id)
        } else {
          record.recovery = draftFor(state, teacher, record.month, preferences)?.recovery || []
        }
        Object.assign(record, calculate(record))
      } else if (action === 'reopen') {
        if (record.approval !== 'Reviewed') throw fail(409, 'Only reviewed payroll can return to draft.')
        reason = required(command.reason)
        record.approval = 'Draft'
      } else if (action === 'review') {
        if (record.approval !== 'Draft') throw fail(409, 'Only a draft can be reviewed.')
        record.approval = 'Reviewed'
      } else if (action === 'approve') {
        if (record.approval !== 'Reviewed' || record.reviewRequired) throw fail(409, 'Review the draft and resolve excessive deductions before approving.')
        verifyRecovery(state, record)
        record.approval = 'Approved'
        record.approvedOn = today
        if (record.net === 0) postRecovery(state, record, today)
      } else if (action === 'cancel') {
        if (!['Draft', 'Reviewed'].includes(record.approval)) throw fail(409, 'Only an unapproved payroll can be cancelled.')
        reason = required(command.reason)
        record.approval = 'Cancelled'
      } else if (action === 'pay') {
        if (record.approval !== 'Approved') throw fail(409, 'Approve the payroll before recording a payment.')
        const item = payment(command, today, actor)
        duplicateReference(state, item)
        const balance = record.net - paid(record)
        if (item.amount > balance) throw fail(409, 'Payment exceeds the outstanding salary.')
        record.payments.push(item)
        details = item
        if (item.amount === balance) postRecovery(state, record, item.date)
      } else {
        const item = find(record.payments, command.paymentId, 'Payment')
        if (item.reversal) throw fail(409, 'This payment is already reversed.')
        reason = required(command.reason)
        item.reversal = { date: today, actor: actor.name, reason }
        details = item
        if (record.settledOn) {
          for (const advance of state.advances) for (const installment of advance.schedule) {
            if (installment.settlement?.payrollId === record.id) {
              installment.recoveryEvents ||= [{ ...installment.settlement }]
              installment.recoveryEvents.push({ payrollId: record.id, date: today, reversed: true })
              delete installment.settlement
            }
          }
          delete record.settledOn
        }
      }
      break
    }
    case 'request':
    case 'direct-advance': {
      const amount = money(command.amount, 1)
      if (action === 'direct-advance') checkAdvancePolicy(state, amount, today, preferences)
      reason = required(command.reason)
      const preferredDate = command.preferredDate || ''
      if (preferredDate && !day(preferredDate)) throw fail(400, 'Choose a valid preferred disbursement date.')
      target = { id: randomUUID(), requested: amount, createdOn: today, preferredDate,
        preference: label(command.preference, 120), reason, status: action === 'request' ? 'Pending' : 'Approved',
        approved: action === 'request' ? 0 : amount, disbursements: [], schedule: [] }
      state.advances.push(target)
      break
    }
    case 'attendance': {
      if (!day(command.date) || command.date > today) throw fail(400, 'Choose a staff attendance date.')
      if (state.leave.some(item => item.status === 'Approved' && item.start <= command.date && item.end >= command.date)) {
        throw fail(409, 'An approved leave covers this date.')
      }
      const status = select(command.status, staffStatuses)
      const old = state.attendance.find(item => item.date === command.date)
      reason = old ? required(command.reason) : label(command.reason)
      target = { id: old?.id || randomUUID(), date: command.date, status, recordedBy: actor.name }
      details = { previous: old?.status, current: status }
      state.attendance = [...state.attendance.filter(item => item.date !== command.date), target]
      break
    }
    case 'leave-request': {
      const { start, end } = command
      if (!day(start) || !day(end) || start > end || (Date.parse(end) - Date.parse(start)) / 86400000 > 90) throw fail(400, 'Choose a leave period up to 91 days.')
      reason = required(command.reason)
      const type = select(command.type, ['Casual leave', 'Sick leave', 'Paid leave', 'Unpaid leave', 'Emergency leave'])
      target = { id: randomUUID(), start, end, type, reason, status: 'Pending', createdOn: today }
      state.leave.push(target)
      break
    }
    case 'approve-leave':
    case 'reject-leave': {
      target = find(state.leave, command.id, 'Leave request')
      if (target.status !== 'Pending') throw fail(409, 'This leave request has already been decided.')
      reason = required(command.reason)
      target.response = reason
      if (action === 'reject-leave') {
        target.status = 'Rejected'
        break
      }
      if (state.leave.some(item => item.status === 'Approved' && item.start <= target.end && item.end >= target.start)) throw fail(409, 'Approved leave overlaps this request.')
      const status = select(command.status, ['Paid Leave', 'Unpaid Leave'])
      target.status = 'Approved'
      target.attendanceStatus = status
      details = state.attendance.filter(item => item.date >= target.start && item.date <= target.end)
      for (let time = Date.parse(target.start); time <= Date.parse(target.end); time += 86400000) {
        const date = new Date(time).toISOString().slice(0, 10)
        state.attendance = [...state.attendance.filter(item => item.date !== date), { id: randomUUID(), date, status, leaveId: target.id, recordedBy: actor.name }]
      }
      break
    }
    case 'review-request':
    case 'approve-request':
    case 'reject-request':
    case 'disburse':
    case 'reschedule': {
      const advance = find(state.advances, command.id, 'Advance')
      target = advance
      if (action.endsWith('request')) {
        if (!['Pending', 'Under Review'].includes(advance.status)) throw fail(409, 'This request was already decided.')
        reason = required(command.reason)
        if (action === 'approve-request') {
          const amount = money(command.amount, 1)
          if (amount > advance.requested) throw fail(400, 'Approval cannot exceed the requested amount.')
          checkAdvancePolicy(state, amount, today, preferences, advance.id)
          advance.approved = amount
        }
        advance.response = reason
        advance.status = action === 'review-request' ? 'Under Review' : action === 'approve-request' ? 'Approved' : 'Rejected'
      } else if (action === 'disburse') {
        if (advance.status !== 'Approved') throw fail(409, 'Approve the request before disbursement.')
        const item = payment(command, today, actor)
        if (sum(advance.disbursements) + item.amount > advance.approved) throw fail(409, 'Disbursement exceeds the approved amount.')
        duplicateReference(state, item)
        const limit = preferences.maxInstallments || 60
        if (!isMonth(command.month) || command.month < today.slice(0, 7) || !Number.isInteger(command.count) || command.count < 1 || command.count > limit) {
          throw fail(400, 'Choose a recovery start month and 1 to ' + limit + ' installments.')
        }
        const plan = installmentPlan(item.amount, command.month, command.count)
        if (plan.some(link => state.records.some(record => ['Reviewed', 'Approved', 'Cancelled'].includes(record.approval) && record.month === link.month))) {
          throw fail(409, 'Choose recovery months without reviewed or approved payroll.')
        }
        advance.disbursements.push(item)
        advance.schedule.push(...plan)
        details = item
      } else {
        const item = find(advance.schedule, command.installmentId, 'Installment')
        reason = required(command.reason)
        if (item.settlement || state.records.some(record => record.approval === 'Approved' && record.recovery.some(link => link.id === item.id))) {
          throw fail(409, 'An installment reserved by approved payroll cannot be rescheduled.')
        }
        if (!isMonth(command.month) || command.month < today.slice(0, 7) ||
          state.records.some(record => record.month === command.month && ['Reviewed', 'Approved', 'Cancelled'].includes(record.approval))) throw fail(400, 'Choose a month without finalized payroll.')
        details = { oldMonth: item.month, newMonth: command.month, amount: item.amount }
        item.month = command.month
      }
      break
    }
    default: throw fail(400, 'Unknown payroll action.')
  }
  state.audit.push({ key, actorId: actor.id, actor: actor.name, action, target: target.id, at: new Date().toISOString(), reason, details })
  return state
}

