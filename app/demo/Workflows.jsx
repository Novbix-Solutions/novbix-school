'use client'

import { sectionLabel } from '../../shared/sections.mjs'
import { feeDate, feeMoney, feeMonth } from './fee-format'

import { useEffect, useState } from 'react'

export function MonthlyBilling({ api, data, selection, updated, onBusyChange }) {
  const [configSection, setConfigSection] = useState(selection.sectionId || data.sections[0]?.id || '')
  const [fees, setFees] = useState(() => new Map((selection.fees || []).map(row => [row.sectionId, row.fee])))
  const [plan, setPlan] = useState(null)
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function call(action) {
    setBusy(true)
    onBusyChange(true)
    setMessage('')
    setNotice('')
    try { await action() } catch (error) { setMessage(error.message) }
    finally { setBusy(false); onBusyChange(false) }
  }
  const sectionOptions = data.sections.map(s => <option key={s.id} value={s.id}>{sectionLabel(s, ' · ')}</option>)
  const configured = fees.get(configSection)
  return <section className="panel">
    <div className="panel-head"><div><h2>Monthly vouchers by section</h2><p>Set the default fee and due day. Individual student fees override the section rate, and waived fees are skipped.</p></div></div>
    {message && <p className="ops-body error" role="alert">{message}</p>}
    {notice && <p className="ops-body" role="status">{notice}</p>}
    <form className="ops-form" onSubmit={event => {
      event.preventDefault()
      const { sectionId, amount, dueDay } = Object.fromEntries(new FormData(event.currentTarget))
      setPlan(null)
      call(async () => {
        const { fee } = await api('v1/monthly-billing', { method: 'PUT', body: JSON.stringify({ sectionId, amount: Number(amount), dueDay: Number(dueDay) }) })
        setFees(current => new Map(current).set(sectionId, fee))
        await updated()
        setNotice('Monthly fee saved.')
      })
    }}>
      <label>Class and section<select name="sectionId" value={configSection} onChange={event => setConfigSection(event.target.value)} required disabled={busy}>{sectionOptions}</select></label>
      <label>Monthly fee (PKR)<input key={configSection + '-amount'} name="amount" type="number" min="1" max="10000000" defaultValue={configured ? configured.amountMinor / 100 : ''} required/></label>
      <label>Due day<input key={configSection + '-due'} name="dueDay" type="number" min="1" max="28" defaultValue={configured?.dueDay} required/></label>
      <button className="secondary" disabled={busy}>Save monthly fee</button>
    </form>
    <form className="ops-form" onChange={() => setPlan(null)} onSubmit={event => {
      event.preventDefault()
      const body = Object.fromEntries(new FormData(event.currentTarget))
      setPlan(null)
      call(async () => {
        const result = await api('v1/monthly-billing/generate', { method: 'POST', body: JSON.stringify({ ...body, confirm: false }) })
        setPlan({ body, rows: result.invoicePreview })
      })
    }}>
      <label>Class and section<select name="sectionId" defaultValue={selection.sectionId} required disabled={busy}>{sectionOptions}</select></label>
      <label>Billing month<input name="month" type="month" required disabled={busy} defaultValue={selection.month}/></label>
      <button className="secondary" disabled={busy}>Preview vouchers</button>
    </form>
    {plan && <section className="ops-body fee-preview" aria-labelledby="fee-preview-title">
      <div className="fee-preview-heading"><div>
        <h3 id="fee-preview-title">Voucher preview</h3>
        <p>{feeMonth(plan.body.month)} · {sectionLabel(data.sections.find(section => section.id === plan.body.sectionId), ' · ')}</p>
      </div><span className="pill">{plan.rows.length} {plan.rows.length === 1 ? 'voucher' : 'vouchers'} ready</span></div>
      {!plan.rows.length && <p className="fee-preview-empty">No vouchers are ready for this class and month.</p>}
      {plan.rows.length > 0 && <>
        <div className="table-scroll fee-preview-table"><table>
          <thead><tr><th scope="col">Student</th><th scope="col">Due date</th><th scope="col" className="fee-amount">Amount</th></tr></thead>
          <tbody>{plan.rows.map(row => <tr key={row.studentId}><td><strong>{row.name}</strong></td>
            <td><time dateTime={row.due}>{feeDate(row.due)}</time></td><td className="fee-amount">{feeMoney(row.amount)}</td></tr>)}</tbody>
        </table></div>
        <div className="fee-preview-footer">
        <strong>Total to issue {feeMoney(plan.rows.reduce((total, row) => total + row.amount, 0))}</strong>
        <button className="primary" disabled={busy} onClick={() => call(async () => {
          const { generated } = await api('v1/monthly-billing/generate', { method: 'POST', body: JSON.stringify({ ...plan.body, confirm: true }) })
          setPlan(null)
          await updated()
          setNotice(generated + ' vouchers generated.')
        })}>Generate vouchers</button>
        </div>
      </>}
    </section>}
  </section>
}

export function Communications({ api, data, view }) {
  const [model, setModel] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [grade, setGrade] = useState('')
  const [section, setSection] = useState('')
  const [sectionId, setSectionId] = useState('')
  useEffect(() => { api('v1/communications').then(setModel).catch(error => setError(error.message)) }, [api])
  const teacher = data.user.role === 'teacher'
  const principal = data.user.role === 'principal'
  const homework = view === 'Homework'
  const homeworkSections = model?.homeworkSections ?? data.sections
  const classSections = homeworkSections.filter(item => item.grade === grade)
  const shiftOptions = classSections.filter(item => item.section === section)
  const selectedSection = shiftOptions.find(item => item.id === sectionId)
  const names = values => [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  async function submit(event, path, method) {
    event.preventDefault()
    const form = event.currentTarget
    if (path === 'v1/homework' && !selectedSection) return
    setBusy(true)
    setError('')
    try {
      await api(path, { method, body: JSON.stringify(Object.fromEntries(new FormData(form))) })
      form.reset()
      if (path === 'v1/homework') {
        setGrade('')
        setSection('')
        setSectionId('')
      }
      setModel(await api('v1/communications'))
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  if (!model) return <p role="status">{error || 'Loading school records...'}</p>
  return <div className="operations">
    {error && <p className="message error" role="alert">{error}</p>}
    {teacher && data.real && <section className="panel"><div className="panel-head"><h2>{homework ? 'Assign homework' : 'Report a private concern'}</h2></div>
      {homework && !homeworkSections.length && <p className="empty">Ask the principal to assign you a class, section and shift in Teachers.</p>}
      <form className="ops-form" onSubmit={event => submit(event, homework ? 'v1/homework' : 'v1/concerns', 'POST')}>
        {homework ? <>
          <label>Class<select required value={classSections.length ? grade : ''} disabled={busy || !homeworkSections.length} onChange={event => {
            setGrade(event.target.value)
            setSection('')
            setSectionId('')
          }}>
            <option value="">Select class</option>
            {names(homeworkSections.map(item => item.grade)).map(name => <option key={name}>{name}</option>)}
          </select></label>
          <label>Section<select required value={shiftOptions.length ? section : ''} disabled={busy || !classSections.length} onChange={event => {
            setSection(event.target.value)
            setSectionId('')
          }}>
            <option value="">Select section</option>
            {names(classSections.map(item => item.section)).map(name => <option key={name}>{name}</option>)}
          </select></label>
          <label>Shift<select name="sectionId" required value={selectedSection?.id || ''} disabled={busy || !shiftOptions.length} onChange={event => setSectionId(event.target.value)}>
            <option value="">Select shift</option>
            {shiftOptions.map(item => <option key={item.id} value={item.id}>
              {[item.audience !== 'Mixed' && item.audience, item.shift].filter(Boolean).join(' · ') || 'Unassigned'}
            </option>)}
          </select></label>
          <label>Subject<input name="subject" required maxLength={60}/></label>
          <label>Title<input name="title" required maxLength={100}/></label>
          <label>Due date<input name="due" type="date" required min={data.today}/></label>
        </> : <>
          <label>Student<select name="studentId" required>{data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Category<select name="category">{model.categories.map(category => <option key={category}>{category}</option>)}</select></label>
        </>}
        <label className="message-field">Description<textarea name="description" required maxLength={1000}/></label>
        <button className="primary" disabled={busy || (homework ? !selectedSection : !data.students.length)}>{homework ? 'Assign homework' : 'Send to principal'}</button>
      </form></section>}
    <section className="panel"><div className="panel-head"><h2>{homework ? 'Homework diary' : teacher || principal ? 'Student concerns' : 'Approved remarks'}</h2></div>
      <div className="notice-list">
        {homework ? model.homework.map(item => <article key={item.id}><time>{item.date} / Due {item.due}</time><h3>{item.title}</h3><p>{item.subject} / {item.description}</p></article>) :
          model.concerns.map(item => <article key={item.id}><time>{item.date} {item.status ? '/ ' + item.status : ''}</time>
            <h3>{item.category}{item.studentId ? ' / ' + (data.students.find(s => s.id === item.studentId)?.name || 'Student') : ''}</h3>
            {item.description && <p>{item.description}</p>}{item.remark && <p>{item.remark}</p>}
            {principal && data.real && item.status === 'Pending' && <form className="ops-form" onSubmit={event => {
              const submitter = event.nativeEvent.submitter
              if (submitter) submit(event, 'v1/concerns/' + item.id, 'PATCH')
              else event.preventDefault()
            }}>
              <label className="message-field">Student-facing remark<input name="remark" maxLength={600}/></label>
              <select name="status" aria-label="Review decision"><option value="Published">Publish remark</option><option value="Closed">Close privately</option></select>
              <button className="secondary" disabled={busy}>Save review</button>
            </form>}
          </article>)}
        {!(homework ? model.homework : model.concerns).length && <p>No records yet.</p>}
      </div>
    </section>
  </div>
}

export function MonthlyReport({ api, student, today }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    if (month) api('v1/monthly-report?' + new URLSearchParams({ studentId: student, month }))
      .then(result => { if (active) { setReport(result); setError('') } })
      .catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [api, student, month])
  return <section className="panel">
    <div className="panel-head"><h2>Monthly student report</h2></div>
    <div className="ops-form"><label>Report month<input type="month" value={month} onChange={event => { setReport(null); setError(''); setMonth(event.target.value) }}/></label></div>
    {error && <p className="ops-body error" role="alert">{error}</p>}
    {report && <div className="ops-body">
      <h3>Attendance</h3><p>{report.entries.length} days recorded</p>
      <p>{Object.entries(report.attendance).map(([status, count]) => status + ' ' + count).join(' / ')}</p>
      <h3>School activity</h3><p>{report.homework} homework assignments posted</p>
      {typeof report.outstanding === 'number' && <p>Outstanding for this month PKR {report.outstanding.toLocaleString('en-PK')}</p>}
      {report.results.map(result => <p key={result.term + result.year}><strong>{result.term} {result.year}</strong> ? {result.percentage}% ? Grade {result.grade}</p>)}
      {report.remarks.map((item, i) => <p key={i}>{item.date} / {item.remark}</p>)}
    </div>}
  </section>
}
