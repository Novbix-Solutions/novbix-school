'use client'

import { useEffect, useState } from 'react'
import { sectionLabel } from '../../shared/sections.mjs'
import { feeDate, feeMoney } from './fee-format'

const options = values => [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
const fields = event => Object.fromEntries(new FormData(event.currentTarget))
const body = (method, value) => ({ method, body: JSON.stringify(value) })

export function IndividualVoucher({ data, selection, model, busy, onIssue }) {
  const initial = data.sections.find(section => section.id === selection.sectionId)
  const [grade, setGrade] = useState(initial?.grade || '')
  const [section, setSection] = useState(initial?.section || '')
  const [shift, setShift] = useState(initial ? initial.shift || 'Unassigned' : '')
  const [student, setStudent] = useState('')
  const [month, setMonth] = useState(selection.month)
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState('')
  const grades = options(data.sections.map(item => item.grade))
  const classSections = data.sections.filter(item => item.grade === grade)
  const groups = classSections.filter(item => item.section === section)
  const visibleIds = new Set(groups.filter(item => (item.shift || 'Unassigned') === shift).map(item => item.id))
  const pupils = data.students.filter(item => visibleIds.has(item.sectionId))
  const chosen = pupils.find(item => item.id === student)
  const schoolFee = chosen && model.sectionFees?.[chosen.sectionId]
  const override = model.studentFees?.[student]
  const updateStudent = (id, feeMonth = month) => {
    const pupil = pupils.find(item => item.id === id)
    const rate = pupil && model.sectionFees?.[pupil.sectionId]
    const fee = model.studentFees?.[id] ?? (rate && rate.amountMinor / 100)
    setStudent(id)
    setAmount(fee || '')
    setDue(rate && feeMonth ? feeMonth + '-' + String(rate.dueDay).padStart(2, '0') : '')
  }
  return <section className="panel">
    <div className="panel-head"><div><h2>New fee voucher</h2><p>Select the student’s class, section and shift. The amount uses the student’s individual fee when one is set.</p></div></div>
    <form className="ops-form" onSubmit={async event => {
      event.preventDefault()
      if (chosen) await onIssue({ studentId: student, month, due, amount: Number(amount) })
    }}>
      <label>Class<select value={grade} required disabled={busy} onChange={event => {
        setGrade(event.target.value); setSection(''); setShift(''); updateStudent('')
      }}><option value="">Select class</option>{grades.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Section<select value={section} required disabled={!grade || busy} onChange={event => {
        setSection(event.target.value); setShift(''); updateStudent('')
      }}><option value="">Select section</option>{options(classSections.map(item => item.section)).map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Shift<select value={shift} required disabled={!section || busy} onChange={event => {
        setShift(event.target.value); updateStudent('')
      }}><option value="">Select shift</option>{options(groups.map(item => item.shift || 'Unassigned')).map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Student<select value={student} required disabled={!pupils.length || busy} onChange={event => updateStudent(event.target.value)}>
        <option value="">{shift && !pupils.length ? 'No students in this group' : 'Select student'}</option>
        {pupils.map(item => <option key={item.id} value={item.id}>{item.name}{visibleIds.size > 1 ? ' · ' + sectionLabel(data.sections.find(s => s.id === item.sectionId), ' · ') : ''}</option>)}
      </select></label>
      <label>Fee month<input type="month" value={month} onChange={event => {
        const value = event.target.value
        setMonth(value)
        if (schoolFee) setDue(value ? value + '-' + String(schoolFee.dueDay).padStart(2, '0') : '')
      }} required disabled={busy}/></label>
      <label>Due date<input type="date" value={due} onChange={event => setDue(event.target.value)} required disabled={busy}/></label>
      <label>Amount (PKR)<input value={amount} onChange={event => setAmount(event.target.value)} type="number" min="1" max="10000000" step="1" required disabled={busy}/>
        {override === 0 ? <small>Monthly fee waived. Enter an amount only for a separate charge.</small> : override !== undefined && <small>Individual fee {feeMoney(override)}</small>}
      </label>
      <button className="primary" disabled={busy || !chosen}>Issue voucher</button>
    </form>
  </section>
}

export function BankAccounts({ api }) {
  const [accounts, setAccounts] = useState(null)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { api('v1/fee-bank-accounts').then(result => setAccounts(result.accounts)).catch(err => setError(err.message)) }, [api])
  return <section className="panel">
    <div className="panel-head"><div><h2>Fee payment bank accounts</h2><p>Active accounts appear on student fee vouchers.</p></div></div>
    {error && <p className="ops-body error" role="alert">{error}</p>}
    {message && <p className="ops-body" role="status">{message}</p>}
    <form className="ops-form" key={editing?.id || 'new'} onSubmit={async event => {
      event.preventDefault()
      const form = event.currentTarget
      const values = fields(event)
      setBusy(true); setError(''); setMessage('')
      try {
        const { account } = await api('v1/fee-bank-accounts' + (editing ? '/' + editing.id : ''), body(editing ? 'PATCH' : 'POST', { ...values, active: values.active === 'true' }))
        setAccounts(previous => [...(previous || []).filter(item => item.id !== account.id), account])
        form.reset()
        setEditing(null)
        setMessage('Bank account saved.')
      } catch (err) { setError(err.message) }
      finally { setBusy(false) }
    }}>
      <label>Bank name<input name="bankName" required maxLength={100} defaultValue={editing?.bankName}/></label>
      <label>Account title<input name="title" required maxLength={120} defaultValue={editing?.title}/></label>
      <label>Account number<input name="accountNumber" inputMode="numeric" maxLength={45} defaultValue={editing?.accountNumber}/></label>
      <label>IBAN<input name="iban" maxLength={42} defaultValue={editing?.iban}/></label>
      <label>Status<select name="active" defaultValue={String(editing?.active ?? true)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
      <button className="primary" disabled={busy || !accounts}>{editing ? 'Save bank account' : 'Add bank account'}</button>
      {editing && <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel edit</button>}
    </form>
    {accounts?.length ? <div className="notice-list">{accounts.map(account => <article key={account.id}>
      <div className="payroll-record-heading"><h3>{account.bankName}</h3><span className="pill">{account.active ? 'Active' : 'Inactive'}</span></div>
      <BankDetails account={account}/>
      <button className="secondary" disabled={busy} onClick={() => setEditing(account)}>Edit bank account</button>
    </article>)}</div> : <p className="empty">{accounts ? 'No bank accounts have been added.' : error ? 'Bank accounts could not be loaded.' : 'Loading bank accounts...'}</p>}
  </section>
}

function Details({ values }) {
  return <dl className="payroll-record-fields">{values.filter(([, value]) => value).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}
function BankDetails({ account }) {
  return <Details values={[[ 'Account title', account.title], ['Account number', account.accountNumber], ['IBAN', account.iban]]}/>
}

export function VoucherTransfers({ api, voucher, principal, today, busy, onChange }) {
  const [model, setModel] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [fileError, setFileError] = useState('')
  const [editing, setEditing] = useState(false)
  const path = 'v1/vouchers/' + encodeURIComponent(voucher.id)
  useEffect(() => {
    let active = true
    api(path + '/transfers').then(data => { if (active) { setModel(data); setLoadError('') } })
      .catch(err => { if (active) setLoadError(err.message) })
    return () => { active = false }
  }, [api, path, voucher])
  const remaining = voucher.amount - voucher.payments.reduce((sum, item) => sum + item.amount, 0)
  const pending = (voucher.transferProofs || []).some(item => item.status === 'Pending')
  const disabled = busy || preparing

  return <div className="ops-body no-print fee-transfer-content">
    {principal && !voucher.payments.length && !pending && <div className="fee-edit-voucher">
      <button type="button" className="secondary" disabled={disabled} onClick={() => setEditing(open => !open)}>{editing ? 'Cancel voucher edit' : 'Edit unpaid voucher'}</button>
      {editing && <form className="ops-form" onSubmit={async event => {
        event.preventDefault()
        const values = fields(event)
        if (await onChange(path, 'PATCH', { ...values, amount: Number(values.amount) }, 'Voucher updated.')) setEditing(false)
      }}>
        <label>Amount (PKR)<input name="amount" type="number" min="1" max="10000000" step="1" defaultValue={voucher.amount} required/></label>
        <label>Due date<input name="due" type="date" defaultValue={voucher.due} required/></label>
        <label>Reason for change<input name="reason" required maxLength={300}/></label>
        <button className="primary" disabled={disabled}>Save voucher</button>
      </form>}
    </div>}
    {loadError && <p className="error" role="alert">{loadError}</p>}
    {!model && !loadError && <p role="status">Loading bank transfer details...</p>}
    {model && <>
      {!principal && remaining > 0 && <section className="panel">
        <div className="panel-head"><div><h2>Pay by bank transfer</h2><p>Transfer to a listed school account, then submit your screenshot and reference for review.</p></div></div>
        {!model.accounts.length ? <p className="empty">The school has not added bank details for online transfers.</p> :
          <div className="notice-list">{model.accounts.map(account => <article key={account.id}><h3>{account.bankName}</h3><BankDetails account={account}/></article>)}</div>}
        {pending ? <p className="ops-body">Your transfer proof is awaiting principal review.</p> : !!model.accounts.length &&
          <form className="ops-form" onSubmit={async event => {
            event.preventDefault()
            const form = event.currentTarget
            const { file, ...values } = fields(event)
            setFileError('')
            if (!file?.size || file.size > 2000000) return setFileError('Choose a PNG or JPEG screenshot up to 2 MB.')
            setPreparing(true)
            try {
              const buffer = new Uint8Array(await file.arrayBuffer())
              const chunks = []
              for (let offset = 0; offset < buffer.length; offset += 8192) chunks.push(String.fromCharCode(...buffer.subarray(offset, offset + 8192)))
              if (await onChange(path + '/transfer-proofs', 'POST', { ...values, amount: Number(values.amount), image: btoa(chunks.join('')) }, 'Transfer proof submitted for review.')) form.reset()
            } catch { setFileError('The screenshot could not be read. Try again.') }
            finally { setPreparing(false) }
          }}>
            <label>School bank account<select name="bankId" required><option value="">Choose an account</option>
              {model.accounts.map(account => <option key={account.id} value={account.id}>{account.bankName} · {account.title}</option>)}</select></label>
            <label>Transferred amount (PKR)<input name="amount" type="number" min="1" max={remaining} step="1" required/></label>
            <label>Transfer date<input name="date" type="date" max={today} required/></label>
            <label>Transfer reference<input name="reference" maxLength={120} required/></label>
            <label>Screenshot<input name="file" type="file" accept="image/png,image/jpeg" required/><small>PNG or JPEG, up to 2 MB</small></label>
            <button className="primary" disabled={disabled}>Submit transfer proof</button>
          </form>}
        {fileError && <p className="ops-body error" role="alert">{fileError}</p>}
      </section>}
      {!!model.proofs.length && <section className="panel"><div className="panel-head"><h2>Transfer proofs</h2></div>
        <div className="notice-list">{model.proofs.map(proof => <article key={proof.id}>
          <div className="payroll-record-heading"><h3>{proof.bankName}</h3><span className="pill">{proof.status}</span></div>
          <Details values={[[ 'Amount', feeMoney(proof.amount)], ['Transfer date', feeDate(proof.date)], ['Reference', proof.reference], ['Review note', proof.note]]}/>
          <a className="secondary" href={'/api/' + path + '/transfer-proofs/' + proof.id}>Download screenshot</a>
          {principal && proof.status === 'Pending' && <form className="ops-form" onSubmit={event => {
            event.preventDefault()
            const values = fields(event)
            onChange(path + '/transfer-proofs/' + proof.id, 'PATCH', values, values.status === 'Approved' ? 'Transfer verified and payment recorded.' : 'Transfer proof rejected.')
          }}>
            <label>Decision<select name="status"><option value="Approved">Approve and record payment</option><option value="Rejected">Reject proof</option></select></label>
            <label>Review note<input name="note" maxLength={300} required/></label>
            <button className="primary" disabled={disabled}>Save decision</button>
          </form>}
        </article>)}</div>
      </section>}
    </>}
  </div>
}
