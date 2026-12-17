'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, ClipboardList, Files, Search } from 'lucide-react'
import { sectionLabel } from '../../shared/sections.mjs'
import { feeDate, feeMoney, feeMonth } from './fee-format'

const initialFilters = { grade: '', section: '', shift: '' }
const unique = values => [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
const matches = (section, filters) => (!filters.grade || section.grade === filters.grade) &&
  (!filters.section || section.section === filters.section) && (!filters.shift || (section.shift || 'Unassigned') === filters.shift)
const paid = voucher => voucher.payments.reduce((total, payment) => total + payment.amount, 0)
const voucherKey = value => value.toLowerCase().replace(/[\s-]/g, '')

export default function FeeDashboard({ api, data, vouchers, revision, busy, onCreate, onView }) {
  const [month, setMonth] = useState(data.today.slice(0, 7))
  const [filters, setFilters] = useState(initialFilters)
  const [search, setSearch] = useState('')
  const [coverage, setCoverage] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!data.real || !month) return
    let active = true
    api('v1/monthly-billing/coverage?' + new URLSearchParams({ month }))
      .then(result => { if (active) { setCoverage({ month, rows: result.sections }); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [api, data.real, month, revision, retry])

  const visibleSections = data.sections.filter(section => matches(section, filters))
  const sectionIds = new Set(visibleSections.map(section => section.id))
  const students = new Map(data.students.map(student => [student.id, student]))
  const sections = new Map(data.sections.map(section => [section.id, section]))
  const number = voucherKey(search)
  const visibleVouchers = vouchers.filter(voucher => sectionIds.has(students.get(voucher.studentId)?.sectionId) &&
    (number ? voucherKey(voucher.id).includes(number) : voucher.month === month))
    .sort((a, b) => b.month.localeCompare(a.month) || a.id.localeCompare(b.id))
  const rows = coverage?.month === month ? coverage.rows.filter(row => sectionIds.has(row.sectionId)) : null
  const totals = rows?.reduce((total, row) => ({
    enrolled: total.enrolled + row.enrolled, issued: total.issued + row.issued,
    waived: total.waived + row.waived, remaining: total.remaining + row.remaining, ready: total.ready + row.ready,
  }), { enrolled: 0, issued: 0, waived: 0, remaining: 0, ready: 0 })

  function changeFilter(key, value) {
    setFilters(current => ({ ...current, [key]: value }))
  }
  function openCreation(sectionId) {
    onCreate({ month, sectionId, fees: coverage?.month === month ? coverage.rows : [] })
  }

  return <>
    <section className="panel fee-dashboard-filters" aria-label="Fee filters">
      <div className="panel-head"><div><h2>Billing workspace</h2><p>Choose a month and narrow the view by class, section, or shift.</p></div>
        <button className="primary" disabled={busy} onClick={() => openCreation(visibleSections.length === 1 ? visibleSections[0].id : undefined)}>Create voucher</button>
      </div>
      <div className="ops-form">
        <label>Billing month<input type="month" value={month} onChange={event => {
          if (event.target.value) { setError(''); setMonth(event.target.value) }
        }}/></label>
        <label>Class<select value={filters.grade} onChange={event => changeFilter('grade', event.target.value)}>
          <option value="">All classes</option>{unique(data.sections.map(section => section.grade)).map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Section<select value={filters.section} onChange={event => changeFilter('section', event.target.value)}>
          <option value="">All sections</option>{unique(data.sections.map(section => section.section)).map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Shift<select value={filters.shift} onChange={event => changeFilter('shift', event.target.value)}>
          <option value="">All shifts</option>{unique(data.sections.map(section => section.shift || 'Unassigned')).map(value => <option key={value}>{value}</option>)}
        </select></label>
      </div>
    </section>
    {data.real && <section className="panel" aria-labelledby="fee-coverage-title">
      <div className="panel-head"><div><h2 id="fee-coverage-title">Voucher coverage</h2>
        <p>{feeMonth(month)} · Counts reflect your class, section, and shift filters.</p></div></div>
      {error ? <div className="ops-body"><p className="message error" role="alert">{error}</p>
        <button className="secondary" onClick={() => { setError(''); setRetry(value => value + 1) }}>Retry</button></div> :
        !rows ? <p className="empty" role="status">Loading voucher coverage...</p> : <>
        <dl className="ops-body fee-coverage-metrics">
          {[
            ['Enrolled', totals.enrolled, ClipboardList, 'blue'],
            ['Vouchers issued', totals.issued, CheckCircle2, 'green'],
            ['Still need vouchers', totals.remaining, Files, 'amber'],
            ['Fee waivers', totals.waived, CheckCircle2, 'violet'],
          ].map(([label, value, Icon, color]) => <div className={'payroll-stat payroll-stat-' + color} key={label}>
            <span className="payroll-stat-icon"><Icon size={17} aria-hidden="true"/></span><dt>{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>
        {totals.remaining > 0 && <p className="ops-body fee-coverage-note">
          {totals.ready > 0 ? totals.ready + ' ready for batch generation. ' : ''}
          {totals.remaining > totals.ready ? (totals.remaining - totals.ready) + ' need a section fee and due day first.' : ''}
        </p>}
        {rows.length ? <div className="table-scroll"><table className="fee-data-table">
          <thead><tr><th>Class and section</th><th className="fee-amount">Enrolled</th><th className="fee-amount">Issued</th><th className="fee-amount">Remaining</th><th className="fee-amount">Waived</th><th>Next step</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.sectionId}>
            <td><strong>{sectionLabel(sections.get(row.sectionId), ' · ')}</strong></td>
            <td className="fee-amount">{row.enrolled}</td><td className="fee-amount">{row.issued}</td>
            <td className="fee-amount"><strong>{row.remaining}</strong></td><td className="fee-amount">{row.waived}</td>
            <td>{row.remaining ? <button className="secondary" disabled={busy} onClick={() => openCreation(row.sectionId)}>
              {row.fee ? 'Review batch' : 'Set section fee'}
            </button> : <span className="pill">{row.enrolled ? 'Up to date' : 'No enrolled students'}</span>}</td>
          </tr>)}</tbody>
        </table></div> : <p className="empty">No sections match your filters.</p>}
      </>}
    </section>}
    <section className="panel" aria-labelledby="fee-activity-title">
      <div className="panel-head"><div><h2 id="fee-activity-title">Fee ledger</h2>
        <p>{number ? 'Search results across billing months' : feeMonth(month)} · {visibleVouchers.length} {visibleVouchers.length === 1 ? 'voucher' : 'vouchers'}</p></div></div>
      <div className="ops-form fee-ledger-filter"><label>Search voucher number<span className="fee-search">
        <Search size={17} aria-hidden="true"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Enter all or part of the voucher number"/>
      </span></label></div>
      {visibleVouchers.length ? <div className="table-scroll"><table className="fee-data-table">
        <thead><tr><th>Voucher</th><th>Student</th><th>Due date</th><th className="fee-amount">Amount</th><th className="fee-amount">Paid</th><th className="fee-amount">Balance</th><th>Actions</th></tr></thead>
        <tbody>{visibleVouchers.map(voucher => {
          const student = students.get(voucher.studentId)
          const amountPaid = paid(voucher)
          return <tr key={voucher.id}>
            <td><strong>{voucher.id}</strong><small>{feeMonth(voucher.month)}</small>
              {voucher.transferProofs?.some(proof => proof.status === 'Pending') && <span className="pill late">Proof awaiting review</span>}</td>
            <td><strong>{student.name}</strong><small>{sectionLabel(sections.get(student.sectionId), ' · ')}</small></td>
            <td>{feeDate(voucher.due)}</td><td className="fee-amount">{feeMoney(voucher.amount)}</td>
            <td className="fee-amount">{feeMoney(amountPaid)}</td><td className="fee-amount"><strong>{feeMoney(voucher.amount - amountPaid)}</strong></td>
            <td><button className="secondary" disabled={busy} onClick={() => onView(voucher)}>View voucher</button></td>
          </tr>
        })}</tbody>
      </table></div> : <p className="empty">{number ? 'No voucher matches this number and the current filters.' : 'No vouchers have been issued for this selection.'}</p>}
    </section>
  </>
}
