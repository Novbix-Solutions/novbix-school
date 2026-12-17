'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, CircleCheck, Copy, LockKeyhole, X } from 'lucide-react'
import { sectionLabel } from '../../shared/sections.mjs'
import { BankAccounts } from './FeeTransfers'

export function SchoolSetup({ api, refresh, view, navigate }) {
  const [model, setModel] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingSection, setEditingSection] = useState(null)

  useEffect(() => {
    api('v1/onboarding').then(setModel).catch(err => setError(err.message))
  }, [api])

  async function submit(event, action) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setError('')
    setNotice('')
    try { await action(Object.fromEntries(new FormData(form)), form) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  if (!model) return <p role="status">{error || 'Loading school setup...'}</p>
  const { profile, academic, sections, trialStartedAt } = model

  return <div className="operations">
    {error && <p className="message error" role="alert">{error}</p>}
    {notice && <p className="message success" role="status">{notice}</p>}
    {view === 'School setup' ? <section className="panel">
      <div className="panel-head"><div><h2>Classes, sections and shifts</h2><p>Give morning and afternoon groups their own sections so their rosters stay separate.</p></div></div>
      <form className="ops-form" key={editingSection?.id || 'new'} onSubmit={event => submit(event, async (body, form) => {
        const { section } = await api(editingSection ? 'v1/sections/' + editingSection.id : 'v1/sections', {
          method: editingSection ? 'PATCH' : 'POST', body: JSON.stringify(body),
        })
        setModel(current => ({ ...current, sections: editingSection ? current.sections.map(item => item.id === section.id ? section : item) : [...current.sections, section] }))
        form.reset()
        setEditingSection(null)
        await refresh()
        setNotice(editingSection ? 'Section updated.' : 'Class section added.')
      })}>
        <label>Class name<input name="grade" required maxLength={60} placeholder="Class 1" defaultValue={editingSection?.grade}/></label>
        <label>Section name<input name="section" required maxLength={60} placeholder="A" defaultValue={editingSection?.section}/></label>
        <label>Shift<input name="shift" maxLength={60} list="school-shifts" placeholder="e.g. Morning" defaultValue={editingSection?.shift}/></label>
        <datalist id="school-shifts">{[...new Set(['Morning', 'Afternoon', ...sections.map(item => item.shift).filter(Boolean)])].map(shift => <option key={shift} value={shift}/>)}</datalist>
        <label>Student group<select name="audience" defaultValue={editingSection?.audience || 'Mixed'}><option>Mixed</option><option>Boys</option><option>Girls</option></select></label>
        <button className="secondary" disabled={busy}>{editingSection ? 'Save section' : 'Add section'}</button>
        {editingSection && <button className="secondary" type="button" disabled={busy} onClick={() => setEditingSection(null)}>Cancel edit</button>}
      </form>
      {!!sections.length && <div className="ops-body section-edit-list">{sections.map(item =>
        <div key={item.id}><span>{sectionLabel(item)}</span><button className="secondary" disabled={busy} onClick={() => setEditingSection(item)}>Edit section</button></div>)}</div>}
      {!trialStartedAt && <div className="panel-foot"><span>Complete your school information to activate your account.</span><button className="secondary" onClick={() => navigate('Profile')}>Open profile</button></div>}
    </section> : <section className="panel">
      <div className="panel-head"><div><h2>School information and academic session</h2><p>School code <strong>{model.schoolCode}</strong></p></div></div>
      <form className="ops-form" onSubmit={event => {
        const activate = event.nativeEvent.submitter?.value === 'activate'
        submit(event, async body => {
          const { address, phone, registrationNumber, name, start, end } = body
          await api('v1/onboarding', { method: 'PUT', body: JSON.stringify({ profile: { address, phone, registrationNumber }, academic: { name, start, end }, activate }) })
          setNotice(activate ? 'School activated. Your 30-day trial has started.' : 'School profile saved.')
          await refresh()
        })
      }}>
        <label>School address<input name="address" maxLength={300} defaultValue={profile.address}/></label>
        <label>Contact number<input name="phone" type="tel" maxLength={30} defaultValue={profile.phone}/></label>
        <label>Registration number (optional)<input name="registrationNumber" maxLength={60} defaultValue={profile.registrationNumber}/></label>
        <label>Academic year<input name="name" maxLength={120} defaultValue={academic.name} placeholder="2026-2027"/></label>
        <label>Session start<input name="start" type="date" defaultValue={academic.start}/></label>
        <label>Session end<input name="end" type="date" defaultValue={academic.end}/></label>
        <button className="secondary" disabled={busy} value="save">Save profile</button>
        {!trialStartedAt && <button className="primary" disabled={busy} value="activate">Activate school and start trial</button>}
      </form>
      {!sections.length && !trialStartedAt && <div className="panel-foot"><span>Add at least one section before activation.</span><button className="secondary" onClick={() => navigate('School setup')}>Open school setup</button></div>}
    </section>}
    {view === 'Profile' && trialStartedAt && <BankAccounts api={api}/>}
  </div>
}

export function Directory({ api, data, refresh, role }) {
  const manage = data.real && data.user.role === 'principal'
  const isStudent = role === 'student'
  const noun = isStudent ? 'student' : 'teacher'
  const [members, setMembers] = useState(null)
  const [modal, setModal] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [sectionFilter, setSectionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const dialog = useRef(null)
  const isOpen = Boolean(modal)

  useEffect(() => {
    if (!manage) return
    let active = true
    api('v1/memberships').then(value => { if (active) setMembers(value.members) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [api, manage])

  useEffect(() => {
    if (isOpen && !dialog.current.open) dialog.current.showModal()
    if (!isOpen && dialog.current.open) dialog.current.close()
  }, [isOpen])

  function close() {
    setModal(null)
    setError('')
  }

  async function reload() {
    setMembers((await api('v1/memberships')).members)
    await refresh()
  }

  async function run(action) {
    setBusy(true)
    setError('')
    setNotice('')
    try { await action() }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function save(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const { name, identifier, sectionId, roll, sectionIds: _, ...profile } = Object.fromEntries(fields)
    const amount = isStudent ? 'monthlyFee' : 'monthlySalary'
    if (profile[amount] !== undefined && profile[amount] !== '') profile[amount] = Number(profile[amount])
    const body = { name, identifier, role, sectionId, roll: roll?.trim(), sectionIds: fields.getAll('sectionIds'), profile }
    const editing = modal.member
    await run(async () => {
      const result = await api(editing ? 'v1/memberships/' + editing.id : 'v1/memberships', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(editing ? { ...body, action: 'edit-profile' } : body),
      })
      setModal(result.initialPassword ? { credentials: result, name, created: true } : null)
      setNotice(editing ? 'Profile saved.' : (isStudent ? 'Student' : 'Teacher') + ' added.')
      await reload()
    })
  }

  async function edit(member) {
    await run(async () => {
      const detail = await api('v1/memberships/' + member.id)
      setModal({ member: { ...detail, id: member.id, identifier: member.identifier } })
    })
  }

  async function update(member, action) {
    const prompt = action === 'reset-password' ? 'Reset the password and revoke existing sessions for ' : action === 'deactivate' ?
      'Deactivate sign-in for ' : 'Reactivate sign-in for '
    if (!window.confirm(prompt + member.name + '?')) return
    await run(async () => {
      const result = await api('v1/memberships/' + member.id, { method: 'PATCH', body: JSON.stringify({ action }) })
      if (result.initialPassword) setModal({ credentials: result, name: member.name })
      setMembers((await api('v1/memberships')).members)
      setNotice(action === 'reset-password' ? 'Password reset.' : 'Sign-in status updated.')
    })
  }

  const memberById = new Map((members || []).map(member => [member.id, member]))
  const rows = isStudent
    ? data.students.map(student => {
      const member = memberById.get(student.id)
      return { ...student, member, identifier: member?.identifier || student.admissionNumber, sectionIds: [student.sectionId] }
    })
    : (members || []).filter(member => member.role === 'teacher').map(member => ({ ...member, member }))
  const statusOf = row => row.member ? row.member.active ? 'Active' : 'Inactive' : 'No login'
  const query = search.trim().toLowerCase()
  const filtered = rows.filter(row =>
    (!sectionFilter || row.sectionIds.includes(sectionFilter)) &&
    (!statusFilter || statusOf(row) === statusFilter) &&
    (!query || [row.name, row.identifier, row.roll].some(value => String(value || '').toLowerCase().includes(query))))
  const editing = modal?.member
  const pageTitle = isStudent ? 'Students' : 'Teachers'

  return <div className="operations">
    <div className="page-heading"><div><h1>{pageTitle}</h1><p>{isStudent ? 'Find enrolled students by class, section and shift.' : 'Find teachers by their assigned class, section and shift.'}</p></div>
      {manage && <button className="primary" disabled={busy || !members || !data.sections.length}
        onClick={() => { setError(''); setNotice(''); setModal({}) }}>{isStudent ? 'Add student' : 'Add teacher'}</button>}
    </div>
    {manage && !data.sections.length && <p className="empty">Add a class section in School setup before creating accounts.</p>}
    {error && !isOpen && <p className="message error" role="alert">{error}</p>}
    {notice && !isOpen && <p className="message success" role="status">{notice}</p>}
    <div className="filters directory-filters">
      <label>Search<input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder={isStudent ? 'Name, admission or roll number' : 'Name or username'}/></label>
      <label>Class, section and shift<select value={sectionFilter} onChange={event => setSectionFilter(event.target.value)}>
        <option value="">All sections</option>{data.sections.map(section => <option key={section.id} value={section.id}>{sectionLabel(section)}</option>)}
      </select></label>
      {manage && <label>Sign-in status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
        <option value="">All statuses</option><option>Active</option><option>Inactive</option>{isStudent && <option>No login</option>}
      </select></label>}
      {(search || sectionFilter || statusFilter) && <button className="secondary" onClick={() => { setSearch(''); setSectionFilter(''); setStatusFilter('') }}>Clear filters</button>}
    </div>
    <section className="panel directory-list">
      <div className="panel-head"><h2>{pageTitle}</h2><span className="muted" role="status">{filtered.length} of {rows.length}</span></div>
      {manage && !members ? <p className="empty">{error ? 'Accounts could not be loaded.' : 'Loading accounts...'}</p> :
        filtered.length ? <div className="table-scroll"><table><thead><tr>
          {isStudent && <th>Roll no.</th>}<th>Name</th>{manage && <th>{isStudent ? 'Admission no.' : 'Username'}</th>}
          <th>{isStudent ? 'Class, section and shift' : 'Assigned sections'}</th>{manage && <><th>Sign-in status</th><th>Actions</th></>}
        </tr></thead><tbody>{filtered.map(row => <tr key={row.id}>
          {isStudent && <td data-label="Roll no.">{row.roll}</td>}<td data-label="Name"><strong>{row.name}</strong></td>{manage && <td data-label={isStudent ? 'Admission no.' : 'Username'}>{row.identifier || '-'}</td>}
          <td data-label={isStudent ? 'Class, section and shift' : 'Assigned sections'}>{row.sectionIds.map(id => sectionLabel(data.sections.find(section => section.id === id))).filter(Boolean).join(', ')}</td>
          {manage && <><td data-label="Sign-in status"><span className={'pill ' + (row.member?.active ? 'pill-active' : '')}>{statusOf(row)}</span></td><td className="row-actions">{row.member && <div className="directory-actions">
            <button className="secondary" disabled={busy} onClick={() => edit(row.member)}>Edit profile</button>
            <button className="secondary" disabled={busy} onClick={() => update(row.member, 'reset-password')}>Reset password</button>
            <button className="secondary" disabled={busy} onClick={() => update(row.member, row.member.active ? 'deactivate' : 'activate')}>{row.member.active ? 'Deactivate' : 'Reactivate'}</button>
          </div>}</td></>}
        </tr>)}</tbody></table></div> : <p className="empty">{rows.length ? 'No results match your filters.' : 'No ' + pageTitle.toLowerCase() + ' yet.'}</p>}
    </section>
    {manage && isStudent && <StudentImport api={api} sections={data.sections} onImported={reload}/>}
    <dialog ref={dialog} className={'directory-dialog' + (modal?.credentials ? ' credentials-dialog' : '')} aria-labelledby="directory-dialog-title" onCancel={event => {
      event.preventDefault()
      if (!busy) close()
    }}>
      {modal && (modal.credentials ? <CredentialsCard modal={modal} isStudent={isStudent} error={error} busy={busy} close={close}/> : <>
        <div className="panel-head"><div><h2 id="directory-dialog-title">{editing ? 'Edit ' + noun + ' profile' : 'Add ' + noun}</h2>
          <p>Contact and financial details are optional and visible only to the principal.</p></div>
          <button className="secondary dialog-close" type="button" aria-label="Close" disabled={busy} onClick={close}><X size={18}/></button></div>
        {error && <p className="ops-body error" role="alert">{error}</p>}
        <form className="ops-form account-form" key={editing?.id || 'new'} onSubmit={save}>
          <label>Full name<input name="name" required maxLength={80} defaultValue={editing?.name}/></label>
          <label>{isStudent ? 'Admission number' : 'Username'}<input name="identifier" required minLength={2} maxLength={64} autoComplete="off"
            readOnly={!!editing} defaultValue={editing?.identifier}/></label>
          {isStudent ? <label>Class, section and shift<select name="sectionId" required defaultValue={editing?.sectionId || sectionFilter} disabled={!!editing}>
            <option value="">Select a section</option>{data.sections.map(section => <option key={section.id} value={section.id}>{sectionLabel(section)}</option>)}
          </select></label> : <fieldset className="assignment-picker">
            <legend>Assigned classes, sections and shifts</legend>
            {data.sections.map(section => <label key={section.id}><input type="checkbox" name="sectionIds" value={section.id}
              defaultChecked={editing ? editing.sectionIds.includes(section.id) : sectionFilter === section.id}/>{sectionLabel(section)}</label>)}
          </fieldset>}
          {isStudent && <label>Roll number<input name="roll" maxLength={24} defaultValue={editing?.roll} autoComplete="off"/>
            <small>{editing ? 'Leave blank to keep the current roll number.' : 'Leave blank to assign a roll number automatically.'}</small></label>}
          <ProfileFields role={role} profile={editing?.profile} today={data.today} editing={editing}/>
          <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
            <button className="primary" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save profile' : 'Create account'}</button></div>
        </form>
      </>)}
    </dialog>
  </div>
}

function CredentialsCard({ modal, isStudent, error, busy, close }) {
  const [copied, setCopied] = useState('')
  const [copyError, setCopyError] = useState('')
  const rows = [
    [isStudent ? 'Admission number' : 'Username', modal.credentials.identifier],
    ['Temporary password', modal.credentials.initialPassword],
  ]
  async function copy(label, value) {
    setCopyError('')
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
    } catch {
      setCopied('')
      setCopyError('Clipboard unavailable. You can select and copy the value.')
    }
  }
  return <>
    <div className="credentials-header">
      <span className="credentials-icon"><CircleCheck size={26} aria-hidden="true"/></span>
      <div><h2 id="directory-dialog-title">{modal.created ? 'Account created' : 'Password reset'}</h2>
        <p>Temporary sign-in details for <strong>{modal.name}</strong></p></div>
    </div>
    <div className="credentials-content">
      {error && <p className="message error" role="alert">{error}</p>}
      <div className="credential-list">{rows.map(([label, value]) => <div className="credential-row" key={label}>
        <dl><dt>{label}</dt><dd><code>{value}</code></dd></dl>
        <button type="button" className="secondary" aria-label={'Copy ' + label.toLowerCase()} onClick={() => copy(label, value)}>
          {copied === label ? <Check size={16}/> : <Copy size={16}/>} {copied === label ? 'Copied' : 'Copy'}
        </button>
      </div>)}</div>
      <span className="credential-copy-status" role="status">{copied ? copied + ' copied.' : ''}</span>
      <p className="credentials-help"><LockKeyhole size={17} aria-hidden="true"/><span>Share these details and the school code from <strong>Profile</strong> privately. The password must be changed at first sign-in.</span></p>
      {copyError && <p className="error" role="status">{copyError}</p>}
    </div>
    <div className="panel-foot credentials-footer"><button type="button" className="primary" disabled={busy} onClick={close}>Done</button></div>
  </>
}
function ProfileFields({ role, profile = {}, today, editing }) {
  const teacher = role === 'teacher'
  return <>
    <label>Email<input name="email" type="email" maxLength={160} defaultValue={profile.email}/></label>
    <label>Phone<input name="phone" type="tel" maxLength={30} defaultValue={profile.phone}/></label>
    <label>{teacher ? 'CNIC' : 'CNIC or B-Form'}<input name="identityNumber" inputMode="numeric" maxLength={15}
      pattern="[0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9]" defaultValue={profile.identityNumber}/></label>
    <label className="message-field">Address<input name="address" maxLength={300} defaultValue={profile.address}/></label>
    {teacher ? <>
      <label>Qualification<input name="qualification" maxLength={120} defaultValue={profile.qualification}/></label>
      <label>Joining date<input name="joiningDate" type="date" defaultValue={profile.joiningDate}/></label>
      <label>Monthly salary (PKR)<input name="monthlySalary" type="number" min="0" max="10000000" step="1"
        defaultValue={profile.monthlySalaryMinor === undefined ? '' : profile.monthlySalaryMinor / 100}/></label>
    </> : <>
      <label>Guardian name<input name="guardianName" maxLength={80} defaultValue={profile.guardianName}/></label>
      <label>Guardian phone<input name="guardianPhone" type="tel" maxLength={30} defaultValue={profile.guardianPhone}/></label>
      <label>Date of birth<input name="dateOfBirth" type="date" defaultValue={profile.dateOfBirth}/></label>
      <label>Joining date<input name="joiningDate" type="date" max={today}
        defaultValue={editing ? editing.enrolledOn : today} disabled={!!editing}/></label>
      <label>Individual monthly fee (PKR)<input name="monthlyFee" type="number" min="0" max="10000000" step="1"
        defaultValue={profile.monthlyFeeMinor === undefined ? '' : profile.monthlyFeeMinor / 100}/><small>Leave blank for the section rate. Enter 0 for a fee waiver.</small></label>
    </>}
  </>
}

function StudentImport({ api, sections, onImported }) {
  const [request, setRequest] = useState(null)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function send(payload) {
    setBusy(true)
    setError('')
    try {
      const result = await api('v1/student-import', { method: 'POST', body: JSON.stringify(payload) })
      setRequest(payload)
      setReport(result)
      if (result.imported) await onImported()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  async function preview(event) {
    event.preventDefault()
    setError('')
    setReport(null)
    setRequest(null)
    const { file, sectionId } = Object.fromEntries(new FormData(event.currentTarget))
    if (!file?.size || file.size > 550000) return setError('Choose an Excel or CSV file under 550 KB.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const chunks = []
    for (let start = 0; start < bytes.length; start += 8192) chunks.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
    await send({ sectionId, format: file.name.split('.').pop().toLowerCase(), file: btoa(chunks.join('')), confirm: false })
  }
  function downloadCredentials() {
    const csv = ['Admission number,Temporary password', ...report.credentials.map(item => item.identifier + ',' + item.initialPassword)].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'novbix-school-temporary-credentials.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <section className="panel">
    <div className="panel-head"><div><h2>Import students</h2><p>Upload an Excel or CSV file with admission numbers and full names.</p></div><a className="secondary" href="/api/v1/student-import/template">Download Excel template</a></div>
    {error && <p className="ops-body error" role="alert">{error}</p>}
    <form className="ops-form" onSubmit={preview}>
      <label>Class, section and shift<select name="sectionId" required>{sections.map(s => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}</select></label>
      <label>Student file<input name="file" type="file" accept=".xlsx,.csv" required /></label>
      <button className="secondary" disabled={busy || !sections.length}>{busy ? 'Working...' : 'Preview file'}</button>
    </form>
    {report?.rows && <><div className="table-scroll"><table><thead><tr><th>Row</th><th>Admission number</th><th>Name</th><th>Validation</th></tr></thead><tbody>
      {report.rows.map(row => <tr key={row.row}><td>{row.row}</td><td>{row.identifier}</td><td>{row.name}</td><td>{row.error || 'Ready'}</td></tr>)}
    </tbody></table></div>
    <div className="panel-foot"><span>{report.rows.length} rows</span><button className="primary" disabled={busy || report.rows.some(row => row.error)}
      onClick={() => send({ ...request, confirm: true })}>Confirm import</button></div></>}
    {!!report?.imported && <div className="ops-body"><p role="status">{report.imported} students and student accounts created. Download and share temporary credentials privately.</p>
      <button className="secondary" onClick={downloadCredentials}>Download temporary credentials</button> <button className="secondary" onClick={() => { setReport(null); setRequest(null) }}>Hide credentials</button></div>}
  </section>
}

export function ChangePassword({ api, done }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <section className="panel">
    <div className="panel-head"><div><h2>Change password</h2><p>Sign in again after saving your new password.</p></div></div>
    {error && <p className="ops-body error" role="alert">{error}</p>}
    <form className="ops-form" onSubmit={async event => {
      event.preventDefault()
      setBusy(true)
      setError('')
      try {
        const body = Object.fromEntries(new FormData(event.currentTarget))
        await api('v1/change-password', { method: 'POST', body: JSON.stringify(body) })
        done()
      } catch (err) { setError(err.message); setBusy(false) }
    }}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128}/></label>
      <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128}/></label>
      <button className="primary" disabled={busy}>Save password</button>
    </form>
  </section>
}
