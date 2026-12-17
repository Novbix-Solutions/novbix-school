'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Banknote, CalendarDays, CircleCheck, Clock3, Ellipsis, Gift, Receipt, RotateCcw, TrendingDown, Users, WalletCards } from 'lucide-react'
import { methods, staffStatuses } from '../../shared/payroll-options.mjs'

const money = cents => 'PKR ' + ((cents || 0) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })
const dateFormat = new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' })
const monthFormat = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' })
const displayDate = value => value ? dateFormat.format(new Date(value + 'T12:00:00Z')) : '—'
const displayMonth = value => value ? monthFormat.format(new Date(value + '-01T12:00:00Z')) : '—'
const recordedPayments = record => record?.payments.filter(item => !item.reversal) ?? []
const received = record => recordedPayments(record).reduce((sum, item) => sum + item.amount, 0)
const currentStructure = (teacher, date) => teacher?.structures.filter(item => item.effective <= date)
  .sort((a,b) => b.effective.localeCompare(a.effective))[0]
const balance = advance => advance.disbursements.reduce((sum, entry) => sum + entry.amount, 0) -
  advance.schedule.filter(item => item.settlement).reduce((sum, item) => sum + item.amount, 0)
const fieldData = form => Object.fromEntries(new FormData(form))
const range = (name, min, max, value) => <input name={name} type="number" min={min} max={max} defaultValue={value} required/>
const amount = (name = 'amount', value, min = 0) => <input name={name} type="number" min={min} max="10000000" step=".01" defaultValue={value} required/>
const option = items => items.map(item => <option key={item}>{item}</option>)
const json = (method, body) => ({ method, body: JSON.stringify(body) })
const addMinor = (body, names) => {
  for (const name of names) if (body[name] !== undefined) {
    const [whole, fraction = ''] = String(body[name]).split('.')
    body[name] = /^\d+$/.test(whole) && /^\d{0,2}$/.test(fraction) ? Number(whole) * 100 + Number(fraction.padEnd(2, '0')) : null
  }
  return body
}

export default function Payroll({ api, data }) {
  const principal = data.user.role === 'principal'
  const tabs = ['Overview', 'Salary history', 'Advances', 'Ledger', 'Staff attendance', 'Activity']
  const rowActions = ['Salary structures', 'Monthly payroll', 'Salary payments', 'Advances', 'Ledger', 'Staff attendance', 'Activity']
  const [tab, setTab] = useState('Overview')
  const [model, setModel] = useState(null)
  const [teacherId, setTeacherId] = useState('')
  const [month, setMonth] = useState(data.today.slice(0, 7))
  const [preview, setPreview] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadCount, setReloadCount] = useState(0)
  const pending = useRef(null)
  const commandKeys = useRef(new Map())
  const refresh = async () => setModel(await api('v1/payroll/dashboard'))
  useEffect(() => {
    let active = true
    api('v1/payroll/dashboard').then(value => { if (active) setModel(value) })
      .catch(err => {
        if (active) setError(err.status === 404 ? 'The running API is missing the payroll endpoint. Restart npm run dev, then retry.' : err.message)
      })
    return () => { active = false }
  }, [api, reloadCount])

  async function run(work, success, reload = true) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
      if (reload) await refresh()
      if (success) setNotice(success)
      return true
    } catch (err) { setError(err.message) }
    finally { pending.current = null; setBusy(false) }
  }

  if (!model) return error ? <div className="message error" role="alert">
    <p>{error}</p><button className="secondary" onClick={() => { setError(''); setReloadCount(count => count + 1) }}>Retry</button>
  </div> : <p className="empty" role="status">Loading payroll...</p>
  const teacher = principal ? model.teachers.find(item => item.id === teacherId) : model.teachers[0]
  const salary = currentStructure(teacher, model.today)
  const monthly = model.teachers.flatMap(t => t.records.filter(r => r.month === month && r.approval === 'Approved'))
  const totals = ['gross','deductions','advance','net'].map(key => monthly.reduce((n,r) => n + r[key], 0))
  const paidTotal = monthly.reduce((sum, record) => sum + received(record),0)
  const advances = model.teachers.flatMap(t => t.advances)
  const activeTeachers = model.teachers.filter(t => t.active)
  const configured = activeTeachers.filter(t => currentStructure(t, model.today)?.active).length
  const allowances = monthly.reduce((n, r) => n + r.transport + r.medical + (r.otherAllowance || 0) +
    r.adjustments.filter(item => item.kind === 'Allowance').reduce((sum, item) => sum + item.amount, 0), 0)
  const bonuses = monthly.reduce((n, r) => n + r.adjustments.filter(item => item.kind === 'Bonus').reduce((sum, item) => sum + item.amount, 0), 0)
  const locked = busy || !model.writable
  const endpoint = teacher ? 'v1/payroll/teachers/' + encodeURIComponent(teacher.id) : ''
  function command(action, values = {}, message = 'Saved.') {
    const signature = JSON.stringify([endpoint, action, values])
    const key = commandKeys.current.get(signature) || crypto.randomUUID()
    commandKeys.current.set(signature, key)
    return run(() => api(endpoint, json('POST', { ...values, action, key })), message)
      .then(saved => { if (saved) commandKeys.current.delete(signature) })
  }
  const submit = (action, prepare = body => body, defaults = {}) => event => {
    event.preventDefault()
    command(action, { ...prepare(fieldData(event.currentTarget)), ...defaults })
  }
  const reasonAction = (action, values) => setConfirmation({ action, values })
  const selectMonth = event => { setMonth(event.target.value); setPreview(null) }
  const selectTab = (value, id = '') => {
    setTab(value)
    setTeacherId(id)
    setPreview(null)
    setConfirmation(null)
    setNotice('')
    setError('')
  }
  const messages = <>
    {error && <p className="message error" role="alert">{error}</p>}
    {notice && <p className="message success" role="status">{notice}</p>}
  </>
  const monthFilter = <div className="filters">
    <label>Payroll month<input type="month" value={month} onChange={selectMonth} disabled={busy}/></label>
  </div>
  const headlineMetrics = [
    ['Net payable', money(totals[3]), WalletCards, 'blue'],
    ['Salary paid', money(paidTotal), CircleCheck, 'green'],
    ['Salary outstanding', money(totals[3] - paidTotal), Clock3, 'amber'],
    ['Active teachers', activeTeachers.length, Users, 'violet'],
  ]
  const detailMetrics = [
    ['Configured salaries', configured, CircleCheck, 'green'],
    ['Salaries to configure', activeTeachers.length - configured, Clock3, 'amber'],
    ['Approved gross', money(totals[0]), Banknote, 'blue'],
    ['Allowances', money(allowances), Receipt, 'green'],
    ['Bonuses', money(bonuses), Gift, 'violet'],
    ['Approved deductions', money(totals[1]), TrendingDown, 'amber'],
    ['Scheduled recovery', money(totals[2]), RotateCcw, 'blue'],
    ['Outstanding advances', money(advances.reduce((n, a) => n + balance(a), 0)), WalletCards, 'violet'],
    ['Pending advance requests', advances.filter(a => ['Pending', 'Under Review'].includes(a.status)).length, Clock3, 'amber'],
  ]
  const summary = <section className="payroll-summary" aria-labelledby="payroll-summary-title">
    <div className="payroll-summary-head"><h2 id="payroll-summary-title">{principal ? 'Payroll overview' : 'Salary overview'}</h2>{monthFilter}</div>
    <MetricCards featured items={principal ? headlineMetrics : [
      ...headlineMetrics.slice(0, 3), ['Current basic salary', money(salary?.active ? salary.basic : 0), Banknote, 'violet'],
    ]}/>
    <MetricCards items={principal ? detailMetrics : [
      ['Scheduled pay day', salary?.payDay || '-', CalendarDays, 'blue'],
      ...detailMetrics.slice(2, 3), ...detailMetrics.slice(5),
    ]}/>
  </section>

  const workflow = <>
    {messages}
    {['Monthly payroll', 'Salary payments', 'Salary history', 'Ledger', 'Staff attendance', 'Reports'].includes(tab) && monthFilter}
    {confirmation && <Panel title={confirmation.action.replaceAll('-', ' ')}>
      <form className="ops-form" onSubmit={async event => {
        event.preventDefault()
        const reason = fieldData(event.currentTarget).reason
        if (await command(confirmation.action, { ...confirmation.values, ...(reason ? { reason } : {}) })) setConfirmation(null)
      }}>
        <label>Reason<input name="reason" required maxLength={300} autoFocus/></label>
        <button className="primary" disabled={locked}>Confirm</button>
        <button className="secondary" type="button" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
      </form>
    </Panel>}

    {tab === 'Settings' && <Panel title="Payroll settings">
      <form className="ops-form" onSubmit={event => {
        event.preventDefault()
        const body = fieldData(event.currentTarget)
        run(() => api('v1/payroll/settings', json('PUT', { generationDay: Number(body.generationDay), proration: body.proration, automatic: body.automatic === 'on',
          maxAdvance: addMinor({ maxAdvance: body.maxAdvance }, ['maxAdvance']).maxAdvance,
          maxPercent: Number(body.maxPercent), maxActive: Number(body.maxActive), maxInstallments: Number(body.maxInstallments),
        })), 'Payroll settings saved.')
      }}>
        <label>Draft generation day{range('generationDay', 1, 28, model.settings.generationDay)}</label>
        <label>Proration<select name="proration" defaultValue={model.settings.proration}>{option(['Calendar days','None'])}</select></label>
        <label>Generate drafts automatically<input name="automatic" type="checkbox" defaultChecked={!!model.settings.automatic}/></label>
        <label>Maximum advance (PKR){amount('maxAdvance', (model.settings.maxAdvance || 0) / 100)}</label>
        <label>Maximum % of basic salary{range('maxPercent', 0, 100, model.settings.maxPercent || 0)}</label>
        <label>Maximum active advances{range('maxActive', 0, 100, model.settings.maxActive || 0)}</label>
        <label>Maximum installments{range('maxInstallments', 0, 60, model.settings.maxInstallments || 0)}</label>
        <button className="primary" disabled={locked}>Save settings</button>
      </form>
      <p className="ops-body">Use 0 to leave a school advance limit unset. Calendar-day proration applies to joining, leaving and the first effective salary date. Attendance does not create salary deductions.</p>
    </Panel>}

    {principal && tab === 'Monthly payroll' && <Panel title="Generate payroll">
      <form className="ops-form" onSubmit={event => {
        event.preventDefault()
        const selection = { month, ...(teacher ? { teacherIds: [teacher.id] } : {}) }
        run(async () => setPreview({ selection, ...(await api('v1/payroll/generate', json('POST', { ...selection, confirm: false }))) }), '', false)
      }}>
        <button className="secondary" disabled={busy || !month}>Preview draft generation</button>
      </form>
      {preview && <div className="ops-body">
        <div className="table-scroll"><table className="payroll-preview-table">
          <thead><tr><th>Teacher</th><th>Generation status</th><th>Net payable</th></tr></thead>
          <tbody>{preview.result.map(item => <tr key={item.teacherId}><td>{item.name}</td>
            <td><span className="pill">{item.status}</span></td><td>{item.net === undefined ? '—' : money(item.net)}</td></tr>)}</tbody>
        </table></div>
        <button className="primary" disabled={locked || !preview.result.some(item => item.status === 'Ready')} onClick={() => run(async () => {
          const result = await api('v1/payroll/generate', json('POST', { ...preview.selection, confirm: true }))
          setPreview({ ...preview, ...result })
        }, 'Draft generation finished.')}>Generate drafts</button>
      </div>}
    </Panel>}

    {teacher && tab === 'Salary structures' && <Panel title="Effective-dated salary structure">
      <form className="ops-form" key={teacher.id} onSubmit={submit('structure', body => ({ ...addMinor(body, ['basic','transport','medical','otherAllowance','recurring']),
        active: body.active === 'Active' }))}>
        <label>Effective date<input name="effective" type="date" required defaultValue={model.today}/>
          <small>Start date for this salary structure.</small></label>
        <label>Last employment date<input name="employmentEnd" type="date" defaultValue={salary?.employmentEnd || ''}/>
          <small>Leave blank if the teacher is still employed.</small></label>
        <label>Designation<input name="designation" maxLength={80} defaultValue={salary?.designation}/></label>
        <label>Employment<select name="employment" defaultValue={salary?.employment}>{option(['Full-time','Part-time','Contract'])}</select></label>
        <label>Basic monthly salary (PKR){amount('basic', (salary?.basic ?? teacher.salarySuggestion ?? 0) / 100)}</label>
        <label>Transport (PKR){amount('transport', (salary?.transport || 0) / 100)}</label>
        <label>Medical (PKR){amount('medical', (salary?.medical || 0) / 100)}</label>
        <label>Other allowance name<input name="allowanceLabel" maxLength={80} defaultValue={salary?.allowanceLabel}/></label>
        <label>Other allowance (PKR){amount('otherAllowance', (salary?.otherAllowance || 0) / 100)}</label>
        <label>Recurring deduction (PKR){amount('recurring', (salary?.recurring || 0) / 100)}</label>
        <label>Payment method<select name="method" defaultValue={salary?.method}>{option(methods)}</select></label>
        <label>Status<select name="active">{option(['Active','Inactive'])}</select></label>
        <label>Reason for change<input name="reason" maxLength={300} required={!!teacher.structures.length}/></label>
        <button className="primary" disabled={locked}>Save salary structure</button>
      </form>
      <SalaryHistory structures={teacher.structures} current={salary} today={model.today}/>
    </Panel>}

    {teacher && tab === 'Ledger' && <Ledger key={endpoint + month} api={api} endpoint={endpoint} month={month} model={model}/>}

    {teacher && ['Monthly payroll','Salary payments','Salary history'].includes(tab) && <Panel title={tab === 'Salary payments' ? 'Approved payroll' : 'Payroll records'}>
      <div className="notice-list">
        {teacher.records.filter(record => record.month === month && (tab !== 'Salary payments' || record.approval === 'Approved')).map(record => {
          const paid = received(record)
          return <article key={record.id}>
            <RecordHeading title={displayMonth(record.month)} statuses={[record.approval,
              record.approval === 'Approved' ? record.settledOn ? 'Settled' : paid ? 'Partially paid' : 'Unpaid' : null]}/>
            <Details fields={[
              ['Basic salary', money(record.basic)], ['Gross salary', money(record.gross)],
              ['Deductions', money(record.deductions)], ['Advance recovery', money(record.advance)],
              ['Net payable', money(record.net)], ['Paid', money(paid)], ['Outstanding', money(record.net - paid)], ['Due date', displayDate(record.due)],
            ]}/>
            {record.reviewRequired && <p className="error">Deductions and recovery exceed gross salary. Adjust them before approval.</p>}
            {record.adjustments.map(item => <RecordLine key={item.id} fields={[
              ['Adjustment', item.kind], ['Description', item.description], ['Amount', money(item.amount)],
            ]}>{principal && record.approval === 'Draft' &&
              <button className="secondary" disabled={locked} onClick={() => reasonAction('remove-adjustment', { id: record.id, adjustmentId: item.id })}>Remove adjustment</button>}</RecordLine>)}
            {principal && record.approval === 'Draft' && <><form className="ops-form" onSubmit={submit('adjust', body => addMinor(body,['amount']), { id: record.id })}>
              <label>Adjustment<select name="kind">{option(['Allowance','Bonus','Overtime','Deduction'])}</select></label>
              <label>Amount (PKR){amount('amount',undefined,.01)}</label>
              <label>Description<input name="description" required maxLength={300}/></label>
              <button className="secondary" disabled={locked}>Add adjustment</button>
            </form><div className="payroll-actions">
              <button className="secondary" disabled={locked} onClick={() => command('refresh-recovery', { id: record.id })}>Refresh recovery</button>
              <button className="primary" disabled={locked} onClick={() => command('review', { id: record.id })}>Mark reviewed</button>
              <button className="secondary" disabled={locked} onClick={() => reasonAction('cancel', { id: record.id })}>Cancel payroll</button>
            </div></>}
            {principal && record.approval === 'Reviewed' && <div className="payroll-actions">
              <button className="primary" disabled={locked || record.reviewRequired} onClick={() => command('approve', { id: record.id }, 'Payroll approved.')}>Approve payroll</button>
              <button className="secondary" disabled={locked} onClick={() => reasonAction('reopen', { id: record.id })}>Return to draft</button>
            </div>}
            {record.approval === 'Approved' && <a className="secondary" href={'/api/' + endpoint + '/slips/' + record.id}>Download salary slip</a>}
            {principal && record.approval === 'Approved' && record.net > paid && <PaymentForm today={model.today} locked={locked}
              onSubmit={submit('pay', body => addMinor(body,['amount']), { id: record.id })} />}
            {record.payments.map(payment => <RecordLine key={payment.id} fields={[
              ['Payment date', displayDate(payment.date)], ['Amount', money(payment.amount)], ['Method', payment.method],
              ['Status', payment.reversal ? 'Reversed' : 'Recorded'],
            ]}>
              <a className="secondary" href={'/api/' + endpoint + '/receipts/' + payment.id}>Receipt</a>
              {principal && !payment.reversal && <button className="secondary" disabled={locked} onClick={() => reasonAction('reverse', { id: record.id, paymentId: payment.id })}>Reverse payment</button>}
            </RecordLine>)}
          </article>
        })}
        {!teacher.records.some(record => record.month === month && (tab !== 'Salary payments' || record.approval === 'Approved')) && <p>No {tab === 'Salary payments' ? 'approved ' : ''}payroll records for this month.</p>}
      </div>
    </Panel>}

    {teacher && ['Advances','Ledger'].includes(tab) && <Panel title="Salary advances">
      {tab === 'Advances' && <form className="ops-form" onSubmit={submit(principal ? 'direct-advance' : 'request', body => addMinor(body,['amount']))}>
        <label>Amount (PKR){amount('amount',undefined,.01)}</label><label>Reason<input name="reason" maxLength={300} required/></label>
        {!principal && <><label>Preferred disbursement<input type="date" name="preferredDate"/></label><label>Preferred recovery<input name="preference" maxLength={120} placeholder="e.g. 3 monthly installments"/></label></>}
        <button className="primary" disabled={locked}>{principal ? 'Create approved advance' : 'Request advance'}</button>
      </form>}
      <div className="notice-list">{teacher.advances.map(advance => {
        const disbursed = advance.disbursements.reduce((n, item) => n + item.amount, 0)
        return <article key={advance.id}><RecordHeading title={displayDate(advance.createdOn)} statuses={[advance.status]}/>
          <Details fields={[
            ['Requested', money(advance.requested)], ['Approved', money(advance.approved)], ['Disbursed', money(disbursed)],
            ['Outstanding', money(balance(advance))], ['Reason', advance.reason], ['Principal response', advance.response],
          ]}/>
          {principal && ['Pending','Under Review'].includes(advance.status) && <div className="payroll-actions">
            <form className="ops-form" onSubmit={submit('approve-request', body => addMinor(body,['amount']), { id: advance.id })}>
              <label>Approved amount (PKR){amount('amount',advance.requested/100,.01)}</label><label>Response<input name="reason" required maxLength={300}/></label>
              <button className="primary" disabled={locked}>Approve request</button>
            </form>
            {advance.status === 'Pending' && <button className="secondary" disabled={locked} onClick={() => reasonAction('review-request', { id: advance.id })}>Mark under review</button>}
            <button className="secondary" disabled={locked} onClick={() => reasonAction('reject-request', { id: advance.id })}>Reject request</button>
          </div>}
          {principal && advance.approved > disbursed && <PaymentForm today={model.today} locked={locked} advance
            onSubmit={submit('disburse', body => ({ ...addMinor(body,['amount']), count: Number(body.count) }), { id: advance.id })}/>}
          {advance.disbursements.map(payment => <RecordLine key={payment.id} fields={[
            ['Disbursement date', displayDate(payment.date)], ['Amount', money(payment.amount)], ['Method', payment.method],
          ]}><a className="secondary" href={'/api/' + endpoint + '/receipts/' + payment.id}>Advance receipt</a></RecordLine>)}
          {advance.schedule.map(item => <div className="payroll-record-line" key={item.id}><Details fields={[
            ['Recovery month', displayMonth(item.month)], ['Installment', money(item.amount)],
            ['Status', item.settlement ? 'Recovered' : 'Scheduled'], ['Recovered on', item.settlement ? displayDate(item.settlement.date) : null],
          ]}/>
            {principal && !item.settlement && <form className="ops-form" onSubmit={submit('reschedule', undefined, { id: advance.id, installmentId: item.id })}>
              <label>New recovery month<input name="month" type="month" defaultValue={item.month} required/></label>
              <label>Reason<input name="reason" required maxLength={300}/></label><button className="secondary" disabled={locked}>Reschedule</button>
            </form>}
          </div>)}
        </article>
      })}{!teacher.advances.length && <p>No advance requests.</p>}</div>
    </Panel>}

    {teacher && tab === 'Staff attendance' && <Panel title="Staff attendance and leave">
      {principal ? <form className="ops-form" onSubmit={submit('attendance')}>
        <label>Date<input type="date" name="date" max={model.today} defaultValue={model.today} required/></label>
        <label>Status<select name="status">{option(staffStatuses)}</select></label>
        <label>Reason for correction<input name="reason" maxLength={300}/></label>
        <button className="primary" disabled={locked}>Save attendance</button>
      </form> : <form className="ops-form" onSubmit={submit('leave-request')}>
        <label>Leave type<select name="type">{option(['Casual leave','Sick leave','Paid leave','Unpaid leave','Emergency leave'])}</select></label>
        <label>From<input type="date" name="start" required/></label><label>To<input type="date" name="end" required/></label>
        <label>Reason<input name="reason" required maxLength={300}/></label><button className="primary" disabled={locked}>Request leave</button>
      </form>}
      <div className="notice-list">
        {teacher.attendance.filter(item => item.date.startsWith(month)).sort((a,b) => b.date.localeCompare(a.date)).map(item =>
          <RecordLine key={item.id} fields={[[ 'Date', displayDate(item.date)], ['Attendance', item.status]]}/>)}
        {teacher.leave.map(item => <article key={item.id}><RecordHeading title={item.type} statuses={[item.status]}/>
          <Details fields={[['From', displayDate(item.start)], ['To', displayDate(item.end)], ['Reason', item.reason], ['Principal response', item.response]]}/>
          {principal && item.status === 'Pending' && <div className="payroll-actions"><form className="ops-form" onSubmit={submit('approve-leave',undefined,{ id:item.id })}>
            <label>Attendance status<select name="status">{option(['Paid Leave','Unpaid Leave'])}</select></label>
            <label>Reason<input name="reason" maxLength={300} required/></label>
            <button className="primary" disabled={locked}>Approve leave</button>
          </form><button className="secondary" disabled={locked} onClick={() => reasonAction('reject-leave',{id:item.id})}>Reject leave</button></div>}
        </article>)}
      </div>
    </Panel>}

    {tab === 'Reports' && <Panel title="Monthly payroll report"><div className="ops-body">
      {month && <a className="secondary" href={'/api/v1/payroll/reports?' + new URLSearchParams({month})}>Download Excel report</a>}
      <Details fields={[
        ['Approved payroll', money(totals[3])], ['Salary cash disbursed', money(paidTotal)], ['Salary outstanding', money(totals[3] - paidTotal)],
      ]}/>
      <p>Advance disbursements and recoveries appear in the teacher ledger separately.</p>
    </div></Panel>}
    {teacher && tab === 'Activity' && <Panel title="Private payroll activity">
      <div className="notice-list">{[...(teacher.activity || [])].reverse().map((item, index) => <RecordLine key={index} fields={[
        ['Activity', item.label], ['Recorded at', new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(item.at))],
      ]}/>)}
      {!teacher.activity?.length && <p>No payroll activity yet.</p>}</div>
    </Panel>}
  </>

  return <div className="operations payroll">
    <div className="page-heading"><div><h1>{principal ? 'Payroll Management' : 'My Salary'}</h1><p>{principal ? 'Manage payroll by teacher.' : 'View your approved salary, payments, advances and leave.'}</p></div></div>
    {model.demo ? <p className="empty">Bright Future School payroll showcase. Sample records are read-only.</p> :
      !model.writable && principal && <p className="message error">Payroll writes require a transaction-capable MongoDB deployment.</p>}
    {principal ? <>
      {summary}
      <div className="payroll-actions" aria-label="School payroll actions">
        <button className="secondary" onClick={() => selectTab('Monthly payroll')}>Generate payroll for all</button>
        <button className="secondary" onClick={() => selectTab('Reports')}>Reports</button>
        <button className="secondary" onClick={() => selectTab('Settings')}>Settings</button>
      </div>
      <Panel title="Teachers">
        <div className="table-scroll"><table className="payroll-teacher-table">
          <thead><tr><th>Teacher</th><th>Basic salary</th><th>{month || 'Selected month'} payroll</th><th>Amount paid</th><th>Latest payment</th><th>Actions</th></tr></thead>
          <tbody>{model.teachers.map(item => {
            const current = currentStructure(item, model.today)
            const record = item.records.find(entry => entry.month === month)
            const amountPaid = received(record)
            const latestPayment = recordedPayments(record).reduce((latest, payment) => payment.date > latest ? payment.date : latest, '')
            const status = record?.approval === 'Approved' && record.settledOn ? 'Paid' :
              record?.approval === 'Approved' && amountPaid > 0 ? 'Partially paid' : record?.approval || 'Unprepared'
            return <tr key={item.id}><td data-label="Teacher"><strong>{item.name}</strong>{!item.active && <small>Inactive</small>}</td>
              <td data-label="Basic salary">{current?.active ? money(current.basic) : 'Unconfigured'}</td>
              <td data-label="Payroll status"><span className="pill">{status}</span></td>
              <td data-label="Amount paid"><strong>{record ? money(amountPaid) : '—'}</strong></td>
              <td data-label="Latest payment">{latestPayment ? <time dateTime={latestPayment}>{displayDate(latestPayment)}</time> : '—'}</td>
              <td data-label="Actions"><PayrollRowActions name={item.name} actions={rowActions} onSelect={action => selectTab(action, item.id)}/></td>
            </tr>
          })}</tbody>
        </table></div>
        {!model.teachers.length && <p className="empty">Add a teacher in Teachers to configure payroll.</p>}
      </Panel>
      {tab !== 'Overview' && <PayrollDialog busy={busy} title={tab} teacher={teacher?.name}
        onClose={() => selectTab('Overview')}>{workflow}</PayrollDialog>}
    </> : <>
      <nav className="payroll-tabs" aria-label="Payroll sections">{tabs.map(item => <button key={item} className={tab === item ? 'primary' : 'secondary'}
        aria-pressed={tab === item} onClick={() => selectTab(item)}>{item}</button>)}</nav>
      {tab === 'Overview' ? summary : workflow}
    </>}
  </div>
}

function PayrollRowActions({ name, actions, onSelect }) {
  const id = useId()
  const trigger = useRef(null)
  const menu = useRef(null)

  function position() {
    const popup = menu.current
    const anchor = trigger.current.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const edge = 8
    const below = anchor.bottom + edge
    const above = anchor.top - popup.offsetHeight - edge
    popup.style.left = Math.max(edge, Math.min(anchor.right - popup.offsetWidth, width - popup.offsetWidth - edge)) + 'px'
    popup.style.top = Math.max(edge, Math.min(below + popup.offsetHeight <= height - edge ? below : above,
      height - popup.offsetHeight - edge)) + 'px'
    popup.style.visibility = 'visible'
  }

  useEffect(() => {
    const closeOnMove = () => {
      if (menu.current?.matches(':popover-open')) menu.current.hidePopover()
    }
    window.addEventListener('resize', closeOnMove)
    window.addEventListener('scroll', closeOnMove)
    return () => {
      window.removeEventListener('resize', closeOnMove)
      window.removeEventListener('scroll', closeOnMove)
    }
  }, [])

  return <>
    <button ref={trigger} className="secondary payroll-row-trigger" type="button" popoverTarget={id}
      aria-label={'Payroll actions for ' + name}><Ellipsis size={20} aria-hidden="true"/></button>
    <div ref={menu} id={id} popover="auto" className="payroll-row-menu"
      onBeforeToggle={event => { if (event.nativeEvent.newState === 'open') event.currentTarget.style.visibility = 'hidden' }}
      onToggle={event => { if (event.currentTarget.matches(':popover-open')) position() }}>
      {actions.map(action => <button key={action} type="button" onClick={() => {
        menu.current.hidePopover()
        trigger.current.focus({ preventScroll: true })
        onSelect(action)
      }}>{action}</button>)}
    </div>
  </>
}

function Details({ fields }) {
  return <dl className="payroll-record-fields">
    {fields.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

function RecordHeading({ title, statuses }) {
  return <div className="payroll-record-heading"><h3>{title}</h3>
    {statuses.filter(Boolean).map(status => <span className={'pill ' + (['Active', 'Current', 'Approved', 'Settled'].includes(status) ? 'pill-active' : '')}
      key={status}>{status}</span>)}
  </div>
}

function RecordLine({ fields, children }) {
  return <div className="payroll-record-line">
    <Details fields={fields}/>
    {children && <div className="payroll-actions">{children}</div>}
  </div>
}

function SalaryHistory({ structures, current, today }) {
  const history = [...structures].sort((a, b) => b.effective.localeCompare(a.effective))
  return <section className="ops-body salary-history" aria-label="Salary structure history">
    <h3>Salary structure history</h3>
    {history.length ? <ol>{history.map(item => {
      const hasChange = item.previousBasic !== null && item.previousBasic !== undefined && typeof item.increase === 'number'
      const status = item.effective > today ? 'Scheduled' : item.id !== current?.id ? 'Previous' :
        item.active && (!item.employmentEnd || item.employmentEnd >= today) ? 'Current' : 'Inactive'
      return <li key={item.id}>
        <RecordHeading title={'Effective ' + displayDate(item.effective)} statuses={[status]}/>
        <Details fields={[
          ['Basic monthly salary', money(item.basic)], ['Employment type', item.employment], ['Designation', item.designation],
          ['Salary change', hasChange ? money(item.increase) + (item.previousBasic ? ' (' + (item.increase / item.previousBasic * 100).toFixed(1) + '%)' : '') : null],
          ['Last employment date', item.employmentEnd ? displayDate(item.employmentEnd) : null],
          ['Approved by', item.approvedBy], ['Approval date', item.approvedOn ? displayDate(item.approvedOn) : null], ['Reason for change', item.reason],
        ]}/>
      </li>
    })}</ol> : <p>No salary structures have been saved yet.</p>}
  </section>
}

function MetricCards({ items, featured }) {
  return <dl className={'payroll-metrics' + (featured ? ' payroll-metrics-featured' : '')}>
    {items.map(([label, value, Icon, color]) => <div className={'payroll-stat payroll-stat-' + color} key={label}>
      <span className="payroll-stat-icon"><Icon size={18} aria-hidden="true"/></span>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}
  </dl>
}

function PayrollDialog({ busy, title, teacher, onClose, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="directory-dialog payroll-dialog" ref={dialog} aria-labelledby="payroll-dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="panel-head"><div><h2 id="payroll-dialog-title">{title}</h2>{teacher && <p>{teacher}</p>}</div>
      <button className="secondary" type="button" disabled={busy} onClick={onClose}>Close</button></div>
    <div className="operations payroll-dialog-content">{children}</div>
  </dialog>
}

function Ledger({ api, endpoint, month, model }) {
  const [entries, setEntries] = useState(null)
  const [error, setError] = useState('')
  const path = endpoint + '/ledger?' + new URLSearchParams(month ? { month } : {})
  useEffect(() => {
    let active = true
    api(path).then(data => { if (active) { setEntries(data.entries); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [api, path, model])
  const format = type => '/api/' + path + (month ? '&' : '') + 'format=' + type
  return <Panel title="Teacher financial ledger">
    <div className="ops-body payroll-actions"><a className="secondary" href={format('pdf')}>Download ledger PDF</a>
      <a className="secondary" href={format('xlsx')}>Download ledger Excel</a></div>
    {error ? <p className="ops-body error" role="alert">{error}</p> : entries?.length ? <div className="table-scroll"><table>
      <thead><tr><th>Date</th><th>Period</th><th>Transaction</th><th>Salary change</th><th>Advance change</th><th>Salary balance</th><th>Advance balance</th></tr></thead>
      <tbody>{entries.map(item => <tr key={item.id}><td>{item.date}</td><td>{item.period}</td><td title={item.id}>{item.type}</td>
        <td>{money(item.salaryDelta)}</td><td>{money(item.advanceDelta)}</td><td>{money(item.salaryBalance)}</td><td>{money(item.advanceBalance)}</td></tr>)}</tbody>
    </table></div> : <p className="empty">{entries ? 'No transactions in this period.' : 'Loading ledger...'}</p>}
  </Panel>
}

function PaymentForm({ today, locked, advance, onSubmit }) {
  return <form className="ops-form" onSubmit={onSubmit}>
    <label>Amount (PKR){amount('amount',undefined,.01)}</label>
    <label>Payment date<input name="date" type="date" max={today} defaultValue={today} required/></label>
    <label>Method<select name="method">{option(methods)}</select></label>
    <label>Reference<input name="reference" maxLength={100}/></label>
    <label>Notes<input name="note" maxLength={300}/></label>
    {advance && <><label>Recovery start month<input name="month" type="month" min={today.slice(0,7)} required/></label>
      <label>Installments{range('count',1,60,1)}</label></>}
    <button className="primary" disabled={locked}>{advance ? 'Record disbursement' : 'Record salary payment'}</button>
  </form>
}

function Panel({ title, children }) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2></div>{children}</section>
}

