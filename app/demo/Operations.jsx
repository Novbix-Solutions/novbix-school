'use client'

import { sectionLabel } from '../../shared/sections.mjs'
import { feeDate, feeMoney as money, feeMonth } from './fee-format'
import Results from './Results'
import { examYear, resultRows, summarizeMarks } from '../../shared/results.mjs'
import FeeDashboard from './FeeDashboard'
import { IndividualVoucher, VoucherTransfers } from './FeeTransfers'

import { useEffect, useRef, useState } from 'react'
import { Check, Printer, X } from 'lucide-react'
import { MonthlyBilling, MonthlyReport } from './Workflows'

const paid = voucher => voucher.payments.reduce((sum, payment) => sum + payment.amount, 0)
const values = form => Object.fromEntries(new FormData(form))

export const moduleCopy = {
  Fees: ['Student fee ledger', 'Issue fee vouchers, track payments, and review outstanding balances.'],
  Results: ['Exam results', 'Manage subject marks by term and review published results.'],
  Reports: ['Student reports', 'Review attendance and published marks together in a printable summary.'],
  Notices: ['School announcements', 'Read updates from the school office.'],
}

export default function Operations({ view, data, records, api, navigate }) {
  const principal = data.user.role === 'principal'
  const teacher = data.user.role === 'teacher'
  const [model, setModel] = useState(null)
  const [student, setStudent] = useState(data.students[0]?.id || '')
  const [voucher, setVoucher] = useState(null)
  const [creatingVoucher, setCreatingVoucher] = useState(null)
  const [billingBusy, setBillingBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [revision, retry] = useState(0)
  const operationsPath = view === 'Results' ? 'operations?view=results' : 'operations'
  const fullName = id => data.students.find(s => s.id === id)?.name || 'Student'
  const sectionName = id => {
    const section = data.sections.find(s => s.id === id)
    return sectionLabel(section)
  }

  useEffect(() => {
    let active = true
    api(operationsPath).then(result => { if (active) setModel(result) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [api, operationsPath, revision])

  async function change(path, method, body, success) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api(path, { method, body: JSON.stringify(body) })
      const refreshed = await api(operationsPath)
      setModel(refreshed)
      setMessage(success)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally { setBusy(false) }
  }

  function form(handler, reset = true) {
    return async event => {
      event.preventDefault()
      const element = event.currentTarget
      if (await handler(values(element)) && reset) element.reset()
    }
  }

  const picker = <label>Student<select value={student} onChange={e => { setStudent(e.target.value); setVoucher(null); setMessage('') }} disabled={busy}>
    {data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
  </select></label>
  if (!model) return <p role="status">{error || 'Loading school records...'} {error && <button className="secondary" onClick={() => { setError(''); retry(n => n + 1) }}>Retry</button>}</p>
  const ledger = model.vouchers.filter(v => v.studentId === student)
  const selectedVoucher = ledger.find(v => v.id === voucher)
  const reportResults = model.results.filter(r => r.studentId === student && r.published)
  const reportAttendance = (records || []).flatMap(r => r.entries.filter(entry => entry.studentId === student))
  const balance = ledger.reduce((sum, v) => sum + v.amount - paid(v), 0)
  const selectedStudent = data.students.find(s => s.id === student)

  if (view === 'Overview') {
    const cards = principal ? [
      ['Students', 'Enrolled students', data.students.length],
      ['Fees', 'Total outstanding', money(model.vouchers.reduce((sum, v) => sum + v.amount - paid(v), 0))],
      ['Results', 'Results awaiting review', model.results.filter(r => !r.published).length],
    ] : teacher ? [
      ['Results', 'Marks entered', model.results.length],
      ['Reports', 'Students in assigned sections', data.students.length],
      ['Notices', 'School notices', model.notices.length],
    ] : [
      ['Fees', 'Outstanding fees', money(balance)],
      ['Results', 'Published terms', reportResults.length],
      ['Notices', 'School notices', model.notices.length],
    ]
    return <>
      <section className="panel overview-ops">
        <div className="panel-head"><h2>{principal ? 'School operations' : teacher ? 'Classroom tools' : 'My school records'}</h2></div>
        <div className="overview-links">{cards.map(([target, label, value]) => <button key={target} onClick={() => navigate(target)}>
          <span>{label}</span><strong>{value}</strong><small>{target}</small>
        </button>)}</div>
      </section>
      <section className="panel overview-ops">
        <div className="panel-head"><h2>Notices and announcements</h2>
          <button type="button" className="secondary" onClick={() => navigate('Notices')}>{principal ? 'Manage notices' : 'View all notices'}</button>
        </div>
        <NoticeList notices={model.notices.slice(0, 3)}/>
      </section>
    </>
  }
  if ((view === 'Reports' || (view === 'Fees' && !principal)) && !selectedStudent)
    return <p className="empty">Add students to this school before using this module.</p>

  const feedback = <>
    {error && <p className="message error" role="alert">{error}</p>}
    {message && <p className="message success" role="status"><Check size={17}/> {message}</p>}
  </>
  return <div className="operations">
    {!selectedVoucher && !creatingVoucher && feedback}
    {view === 'Fees' && <>
      {principal && <FeeDashboard api={api} data={data} vouchers={model.vouchers} revision={model} busy={busy}
        onCreate={selection => { setError(''); setMessage(''); setCreatingVoucher(selection) }}
        onView={item => { setError(''); setMessage(''); setStudent(item.studentId); setVoucher(item.id) }}/>}
      {creatingVoucher && <VoucherDialog title="Create voucher" busy={busy || billingBusy} onClose={() => setCreatingVoucher(null)}>
        <div className="operations fee-create-content">
          {feedback}
          {data.real && <MonthlyBilling api={api} data={data} selection={creatingVoucher} onBusyChange={setBillingBusy}
            updated={async () => setModel(await api('operations'))}/>}
          <IndividualVoucher data={data} selection={creatingVoucher} model={model} busy={busy || billingBusy}
            onIssue={body => change('vouchers', 'POST', body, 'Fee voucher issued.')}/>
        </div>
      </VoucherDialog>}
      {!principal && <Panel title="Fee ledger" subtitle={fullName(student)}>
        <div className="ops-body fee-ledger-summary"><span>Outstanding balance</span><strong>{money(balance)}</strong></div>
        {!ledger.length ? <p className="empty">No vouchers for this student yet.</p> :
          <Table headers={['Voucher', 'Month', 'Due date', 'Amount', 'Paid', 'Balance', 'Actions']}>{ledger.map(v =>
            <tr key={v.id}><td>{v.id}</td><td>{feeMonth(v.month)}</td><td>{feeDate(v.due)}</td><td>{money(v.amount)}</td><td>{money(paid(v))}</td><td><strong>{money(v.amount - paid(v))}</strong></td>
              <td><button className="secondary" disabled={busy} onClick={() => {
                setError('')
                setMessage('')
                setVoucher(v.id)
              }}>View voucher</button></td></tr>)}</Table>}
      </Panel>}
      {selectedVoucher && <VoucherDialog busy={busy} onClose={() => setVoucher(null)}>
        {error && <div className="ops-body no-print"><p className="message error" role="alert">{error}</p></div>}
        {message && <div className="ops-body no-print"><p className="message success" role="status"><Check size={17}/> {message}</p></div>}
        <div className="ops-body printable">
          <h3>{data.school.name}</h3>
          <dl className="payroll-record-fields fee-voucher-fields">
            {[
              ['Voucher number', selectedVoucher.id], ['Student', fullName(student)],
              ['Class and section', sectionLabel(data.sections.find(s => s.id === selectedStudent.sectionId), ' · ')],
              ['Fee month', feeMonth(selectedVoucher.month)], ['Due date', feeDate(selectedVoucher.due)],
              ['Amount charged', money(selectedVoucher.amount)], ['Amount paid', money(paid(selectedVoucher))],
              ['Outstanding balance', money(selectedVoucher.amount - paid(selectedVoucher))],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {!!selectedVoucher.payments.length && <><h3>Payment history</h3>
            <Table headers={['Payment date', 'Method', 'Amount']}>{selectedVoucher.payments.map((payment, i) =>
              <tr key={payment.id || i}><td>{feeDate(payment.date)}</td><td>{payment.method || '—'}</td><td>{money(payment.amount)}</td></tr>)}</Table></>}
        </div>
        <div className="ops-body no-print row-actions"><button className="secondary" onClick={() => window.print()}><Printer size={17}/> Print voucher</button> <a className="secondary" href={'/api/v1/vouchers/' + encodeURIComponent(selectedVoucher.id) + '/pdf'}>Download voucher PDF</a></div>
        {principal && selectedVoucher.amount > paid(selectedVoucher) && <form className="ops-form no-print" onSubmit={form(body => change('vouchers/' + voucher + '/payments', 'POST', { ...body, amount: Number(body.amount) }, 'Payment recorded.'))}>
          <label>Payment (PKR)<input name="amount" type="number" required min="1" max={selectedVoucher.amount - paid(selectedVoucher)} step="1"/></label>
          <label>Method<select name="method">{['Cash', 'Bank transfer', 'JazzCash', 'Easypaisa'].map(method => <option key={method}>{method}</option>)}</select></label>
          <label>Transaction reference<input name="reference" maxLength={120} placeholder="Required for non-cash"/></label>
          <button className="primary" disabled={busy}>Record payment</button>
        </form>}
        {data.real && <VoucherTransfers key={selectedVoucher.id} api={api} principal={principal} voucher={selectedVoucher}
          today={data.today} busy={busy} onChange={change}/>}
      </VoucherDialog>}
    </>}
    {view === 'Results' && <Results data={data} model={model} busy={busy} change={change}/>}
    {view === 'Reports' && <>
      {data.user.role !== 'student' && <Panel title="Report filters"><div className="ops-form">{picker}</div></Panel>}
      <MonthlyReport key={student} api={api} student={student} today={data.today}/>
      <Panel title="Student progress report">
        <div className="ops-body printable">
          <h3>{selectedStudent.name}</h3><p>{data.school.name} / {sectionName(selectedStudent.sectionId)} / Roll {selectedStudent.roll}</p>
          <div className="report-grid">
            <div><strong>Attendance</strong><p>{records ? reportAttendance.length + ' days recorded' : 'Attendance data unavailable'}</p>
              {['Present', 'Absent', 'Late', 'Excused'].map(status => <p key={status}>{status} {records ? reportAttendance.filter(e => e.status === status).length : '--'}</p>)}</div>
            <div><strong>Published results</strong>{reportResults.length ?
              reportResults.map(item => {
                const total = summarizeMarks(resultRows(item))
                return <p key={item.term + examYear(item)}><strong>{item.term} {examYear(item)}</strong> ? {total.percentage}% ? Grade {total.grade}</p>
              }) : <p>No published results yet.</p>}</div>
            {!teacher && <div><strong>Outstanding fees</strong><p>{money(balance)}</p></div>}
          </div>
        </div>
        <div className="ops-body no-print"><button className="secondary" onClick={() => window.print()}><Printer size={17}/> Print report</button></div>
      </Panel>
    </>}
    {view === 'Notices' && <>
      {principal && <Panel title="Post an announcement"><form className="ops-form" onSubmit={form(body => change('notices', 'POST', body, 'Announcement published.'))}>
        <label>Title<input name="title" required maxLength={100}/></label><label className="message-field">Message<textarea name="body" required maxLength={600} rows={2}/></label>
        <button className="primary" disabled={busy}>Publish notice</button>
      </form></Panel>}
      <Panel title="Notice board"><NoticeList notices={model.notices}/></Panel>
    </>}
  </div>
}

function NoticeList({ notices }) {
  if (!notices.length) return <p className="empty">No announcements have been posted yet.</p>
  return <div className="notice-list">{notices.map(notice => <article key={notice.id}>
    <time dateTime={notice.date}>{feeDate(notice.date)}</time>
    <h3>{notice.title}</h3>
    <p>{notice.body}</p>
  </article>)}</div>
}

function VoucherDialog({ title = 'Fee voucher', busy, onClose, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  return <dialog ref={dialog} className={'directory-dialog ' + (title === 'Fee voucher' ? 'fee-voucher-dialog' : 'fee-create-dialog')} aria-labelledby="fee-voucher-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="panel-head"><h2 id="fee-voucher-title">{title}</h2>
      <button type="button" className="secondary dialog-close no-print" aria-label={'Close ' + title.toLowerCase()} disabled={busy} onClick={onClose}><X size={18}/></button>
    </div>
    {children}
  </dialog>
}

function Panel({ title, subtitle, children }) {
  return <section className="panel"><div className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>{children}</section>
}
function Table({ headers, children }) {
  return <div className="table-scroll"><table><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
