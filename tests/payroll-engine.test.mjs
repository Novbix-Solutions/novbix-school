import test from 'node:test'
import assert from 'node:assert/strict'
import { applyPayroll, draftFor, emptyPayroll, installmentPlan, outstanding, paid } from '../server/payroll-engine.mjs'

const teacher = { id: 'teacher', name: 'Test Teacher', profile: { joiningDate: '2026-11-16' } }
const principal = { id: 'principal', name: 'Test Principal', role: 'principal' }
const owner = { id: teacher.id, name: teacher.name, role: 'teacher' }
const today = '2026-11-27'
function scenario() {
  let state = emptyPayroll()
  let count = 0
  return {
    state: () => state,
    act(action, fields = {}, actor = principal, date = today, settings = {}) {
      state = applyPayroll(state, teacher, { key: 'test-command-' + ++count, action, ...fields }, actor, date, settings)
      return state
    },
  }
}
const standard = { effective: '2026-11-01', employment: 'Full-time', basic: 2500000, transport: 200000,
  medical: 0, recurring: 100000, method: 'Cash', payDay: 25 }

test('effective salary snapshot, proration, review and immutable approval', () => {
  const { act, state } = scenario()
  act('structure', standard)
  act('generate', { month: '2026-11' })
  const { id, payableDays, basic } = state().records[0]
  assert.equal(payableDays, 15)
  assert.equal(basic, 1250000)
  act('generate', { month: '2026-11' })
  assert.equal(state().records.length, 1)
  act('adjust', { id, kind: 'Bonus', amount: 50000, description: 'Exam duty' })
  act('adjust', { id, kind: 'Deduction', amount: 10000, description: 'Authorized adjustment' })
  act('review', { id })
  act('approve', { id })
  assert.equal(state().records[0].gross, 1400000)
  assert.equal(state().records[0].net, 1340000)
  act('structure', { ...standard, effective: '2026-12-01', basic: 2700000, reason: 'Annual raise' })
  assert.equal(state().structures[1].increase, 200000)
  assert.equal(state().records[0].basic, 1250000)
  assert.equal(draftFor(state(), teacher, '2026-12').basic, 2700000)
  assert.throws(() => act('adjust', { id, kind: 'Bonus', amount: 1, description: 'Unexpected' }), { status: 409 })
})

test('actual recovery waits for full salary payment and reverses atomically', () => {
  const { act, state } = scenario()
  act('structure', standard)
  act('request', { amount: 1500001, reason: 'Family expenses' }, owner)
  let advance = state().advances[0]
  act('approve-request', { id: advance.id, amount: 1500000, reason: 'Approved in part' })
  assert.equal(outstanding(state().advances[0]), 0)
  act('disburse', { id: advance.id, amount: 1500000, method: 'Cash', month: '2026-12', count: 3 })
  advance = state().advances[0]
  assert.equal(outstanding(advance), 1500000)
  assert.deepEqual(advance.schedule.map(i => i.amount), [500000,500000,500000])
  const postponed = advance.schedule[2]
  act('reschedule', { id: advance.id, installmentId: postponed.id, month: '2027-03', reason: 'School agreement' })
  act('generate', { month: '2026-12' })
  const record = state().records[0]
  assert.equal(record.advance, 500000)
  assert.equal(outstanding(state().advances[0]), 1500000)
  act('review', { id: record.id })
  act('approve', { id: record.id })
  const part = { id: record.id, amount: 1000000, method: 'Cash', key: 'payment-repeat-1' }
  act('pay', part)
  act('pay', part)
  assert.equal(paid(state().records[0]), 1000000)
  assert.equal(outstanding(state().advances[0]), 1500000)
  assert.throws(() => act('pay', { id: record.id, amount: record.net, method: 'Cash' }), { status: 409 })
  act('pay', { id: record.id, amount: record.net - 1000000, method: 'Cash' })
  assert.equal(paid(state().records[0]), record.net)
  assert.equal(outstanding(state().advances[0]), 1000000)
  act('reverse', { id: record.id, paymentId: state().records[0].payments[1].id, reason: 'Incorrect recording' })
  assert.equal(paid(state().records[0]), 1000000)
  assert.equal(outstanding(state().advances[0]), 1500000)
  assert.equal(state().records[0].settledOn, undefined)
  assert.deepEqual(installmentPlan(100, '2026-12', 3).map(i => i.amount), [33,33,34])
})

test('teacher writes are limited; approved leave never implicitly deducts salary', () => {
  const { act, state } = scenario()
  assert.throws(() => act('structure', standard, owner), { status: 403 })
  act('structure', standard)
  act('leave-request', { start: '2026-11-20', end: '2026-11-21', type: 'Unpaid leave', reason: 'Requested leave' }, owner)
  act('approve-leave', { id: state().leave[0].id, status: 'Unpaid Leave', reason: 'Approved' })
  act('leave-request', { start: '2026-11-21', end: '2026-11-22', type: 'Sick leave', reason: 'Requested leave' }, owner)
  assert.throws(() => act('approve-leave', { id: state().leave[1].id, status: 'Paid Leave', reason: 'Approved' }), { status: 409 })
  assert.equal(state().attendance.length, 2)
  act('generate', { month: '2026-11' })
  assert.equal(state().records[0].deductions, 50000)
  assert.equal(state().records[0].adjustments.length, 0)
})
