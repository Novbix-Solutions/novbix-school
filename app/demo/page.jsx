'use client'

import { sectionLabel } from '../../shared/sections.mjs'
import { isWeekend } from '../../shared/attendance-calendar.mjs'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowDownToLine, BookOpen, CalendarDays, ChartNoAxesColumnIncreasing, Check, ChevronDown, ClipboardList, Clock3, GraduationCap, LayoutGrid, LogOut, Megaphone, Menu, School, Users, UserRoundCheck, WalletCards, X } from 'lucide-react'
import Operations, { moduleCopy } from './Operations'
import { ChangePassword, Directory, SchoolSetup } from './SchoolSetup'
import { Communications } from './Workflows'
import Subscription from './Subscription'
import Payroll from './Payroll'

const statuses = ['Present', 'Absent', 'Late', 'Excused']
const roles = ['Teacher', 'Principal', 'Student']
const shortDate = value => new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T12:00:00Z'))
const initials = name => name.split(' ').map(word => word[0]).slice(0, 2).join('')
const tone = status => status.toLowerCase()

async function api(path, options) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || 'The school service is unavailable. Try again.'), { status: response.status })
  return result
}

export default function Home() {
  const [data, setData] = useState(null)
  const [view, setView] = useState('Overview')
  const [section, setSection] = useState('')
  const [date, setDate] = useState('')
  const [records, setRecords] = useState(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(true)
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)

  function open(model) {
    setSection(model.sections[0]?.id || '')
    setDate(model.today)
    setView(model.user.role === 'teacher' ? 'Attendance' : 'Overview')
    setRecords(null)
    setData(model)
  }

  useEffect(() => {
    let active = true
    api('school').then(model => { if (active) open(model) })
      .catch(err => { if (active && err.status !== 401) setError(err.message) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!data || data.access?.onboarding || data.access?.expired || data.access?.mustChange) return
    let active = true
    api('attendance').then(result => { if (active) setRecords(result.records) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [data, revision])

  useEffect(() => {
    const entries = records?.find(r => r.date === date && r.sectionId === section)?.entries || []
    setDraft(Object.fromEntries(entries.map(entry => [entry.studentId, entry.status])))
  }, [date, section, records])

  async function signIn(role) {
    setBusy(true)
    setError('')
    try {
      await api('login', { method: 'POST', body: JSON.stringify({ email: role.toLowerCase() + '@novbix.demo', password: 'NovbixDemo30!' }) })
      open(await api('school'))
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function signOut() {
    setError('')
    try { await api('logout', { method: 'POST' }) }
    catch (err) { if (err.status !== 401) return setError(err.message) }
    setNotice('')
    setData(null)
  }

  async function previewRole(role) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await api('preview-role', { method: 'POST', body: JSON.stringify({ role }) })
      open(await api('school'))
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  if (!data) return <main className="entry">
    <section className="welcome">
      <Brand />
      <div className="welcome-copy">
        <span className="eyebrow"><School size={16} /> SCHOOL MANAGEMENT SYSTEM</span>
        <h1>Explore the school workspace.</h1>
        <p>Explore student records, fees, paper-to-digital attendance, and exam results through the three portals.</p>
      </div>
      <div className="welcome-footer"><CalendarDays size={20} /><div><strong>30-day free trial</strong><span>Try the workflow with Bright Future School demo data.</span></div></div>
    </section>
    <section className="entry-options">
      <div>
        <span className="eyebrow blue">DEMO WORKSPACE</span>
        <h2>Choose your role</h2>
        <p>Explore the same school from three perspectives.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="role-list">
          {roles.map((role, i) => {
            const Icon = [ClipboardList, School, GraduationCap][i]
            return <button key={role} className="role-card" disabled={busy} onClick={() => signIn(role)}>
              <span className={'role-icon color-' + i}><Icon size={24} /></span>
              <span><strong>{role}</strong><small>{['Enter attendance and exam marks', 'Manage students, fees, and results', 'See attendance, fees, and results'][i]}</small></span>
              <span className="role-open">Open</span>
            </button>
          })}
        </div>
        <div className="demo-links"><Link className="text-btn" href="/">Home</Link><Link className="text-btn" href="/trial">Start free trial</Link><Link className="text-btn" href="/trial?mode=signin">School sign-in</Link></div>
      </div>
    </section>
  </main>

  const { user, school, sections, students, today } = data
  const access = data.access || {}
  const restrictedView = access.expired ? (user.role === 'principal' ? 'Subscription' : 'Trial ended') :
    access.mustChange ? 'Change password' : null
  const setupViews = ['School setup', 'Profile']
  const refresh = async () => {
    const model = await api('v1/school')
    setData(model)
    setSection(current => model.sections.some(s => s.id === current) ? current : model.sections[0]?.id || '')
  }
  const teacher = user.role === 'teacher'
  const student = user.role === 'student'
  const editing = (teacher || (data.real && user.role === 'principal')) && view === 'Attendance'
  const weekend = isWeekend(date)
  const canMark = editing && !weekend
  const roster = students.filter(s => s.sectionId === section && (!s.enrolledOn || s.enrolledOn <= date))
  const selected = records?.find(r => r.date === date && r.sectionId === section)
  const todayRecords = (records || []).filter(r => r.date === today)
  const summary = student ? (records || []).flatMap(r => r.entries) : todayRecords.flatMap(r => r.entries)
  const presentCount = summary.filter(e => e.status === 'Present').length
  const lateCount = summary.filter(e => e.status === 'Late').length
  const counts = statuses.map(status => roster.filter(s => draft[s.id] === status).length)
  const marked = counts.reduce((sum, count) => sum + count, 0)
  const sectionName = id => { const item = sections.find(s => s.id === id); return sectionLabel(item) }
  const menu = [{ label: 'Overview', Icon: LayoutGrid }, { label: 'Attendance', Icon: ClipboardList },
    ...(!student ? [{ label: 'Students', Icon: Users }] : []),
    ...(data.real && user.role === 'principal' ? [{ label: 'Teachers', Icon: GraduationCap }] : []),
    ...((data.real || data.payrollDemo) && !student ? [{ label: teacher ? 'My Salary' : 'Payroll Management', Icon: WalletCards }] : []),
    ...(!teacher ? [{ label: 'Fees', Icon: WalletCards }] : []),
    { label: 'Results', Icon: GraduationCap }, { label: 'Reports', Icon: ChartNoAxesColumnIncreasing }, { label: 'Notices', Icon: Megaphone },
    ...(data.real && user.role === 'principal' ? [{ label: 'School setup', Icon: School }, { label: 'Profile', Icon: Users },
      { label: 'Subscription', Icon: WalletCards }] : []),
    { label: 'Homework', Icon: BookOpen }, { label: student ? 'Approved remarks' : 'Student concerns', Icon: ClipboardList },
    ...(data.real ? [{ label: 'Change password', Icon: Users }] : [])]
  const extraView = moduleCopy[view]
  const page = restrictedView || (access.onboarding
    ? user.role !== 'principal' ? 'Setup pending' : setupViews.includes(view) ? view : 'School setup'
    : view)
  const visibleMenu = restrictedView || page === 'Setup pending' ? [] : access.onboarding ? menu.filter(item => setupViews.includes(item.label)) : menu
  const communicationView = ['Homework', 'Student concerns', 'Approved remarks'].includes(view)

  async function saveAttendance() {
    if (data.real && !window.confirm('Submit this class attendance register?')) return
    const reason = data.real && !teacher && selected ? window.prompt('Why are you correcting this register?')?.trim() : ''
    if (data.real && !teacher && selected && !reason) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { record } = await api('attendance', { method: 'PUT', body: JSON.stringify({
        sectionId: section, date, ...(reason ? { reason } : {}), entries: roster.map(s => ({ studentId: s.id, status: draft[s.id] })),
      }) })
      setRecords(previous => [...previous.filter(r => r.date !== date || r.sectionId !== section), record])
      setNotice('Attendance saved for ' + sectionName(section) + ' on ' + shortDate(date) + '.')
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  function download() {
    const lines = [['Date', 'Grade and section', 'Roll', 'Student', 'Status']]
    for (const record of records || []) for (const entry of record.entries) {
      const person = students.find(s => s.id === entry.studentId)
      if (person) lines.push([record.date, sectionName(record.sectionId), person.roll, person.name, entry.status])
    }
    const csv = lines.map(row => row.map(cell => '"' + cell.replaceAll('"', '""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'novbix-attendance.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="workspace">
    <aside className="sidebar">
      <Brand />
      <div className="school-switch"><div className="school-icon"><School size={19} /></div><div><strong>{school.name}</strong><small>{data.isTrial ? 'Trial workspace' : 'Demo school'}</small></div></div>
      <span className="side-label">WORKSPACE</span>
      {visibleMenu.length > 0 && <button type="button" className="mobile-nav-toggle" aria-controls="workspace-navigation"
        aria-expanded={mobileNav} onClick={() => setMobileNav(open => !open)}><Menu size={18}/> Workspace menu</button>}
      <nav id="workspace-navigation" className={mobileNav ? 'mobile-nav-open' : ''} aria-label="Workspace">
        {visibleMenu.map(({ label, Icon }) => <button key={label} aria-current={page === label ? 'page' : undefined}
          className={page === label ? 'active' : ''} disabled={saving}
          onClick={() => { setView(label); setMobileNav(false); setNotice(''); setError('') }}><Icon size={19} />{label}</button>)}
      </nav>
      <div className="sidebar-bottom">
        {data.canPreview && <label className="preview-role">Preview portal<select disabled={saving} value={user.role} onChange={e => previewRole(e.target.value)}>
          <option value="principal">Principal</option><option value="teacher">Teacher</option><option value="student">Student</option>
        </select></label>}
        <div className="trial"><span><Clock3 size={15} /> {school.status || '30-day free trial'}</span>
          <small>{(school.accessEnds || school.trialEnds) ? 'Access ends ' + shortDate(school.accessEnds || school.trialEnds) : 'Starts when school is activated'}</small></div>
        <div className="profile"><span className="avatar">{initials(user.name)}</span><div><strong>{user.name}</strong><small className="capitalize">{user.role}</small></div><button className="icon-button" aria-label="Sign out" title="Sign out" onClick={signOut} disabled={saving}><LogOut size={18} /></button></div>
      </div>
    </aside>
    <div className="work-main">
      <header className="topbar"><span>Workspace <b>/</b> {page}</span><span className="date-chip"><CalendarDays size={16} /> {shortDate(today)}</span></header>
      <main className="content">
        {['Payroll Management', 'My Salary'].includes(page) ? <Payroll api={api} data={data}/> :
          ['Students', 'Teachers'].includes(page) ? <Directory key={page + user.role} role={page === 'Students' ? 'student' : 'teacher'}
          api={api} data={data} refresh={refresh}/> : ['School setup', 'Profile', 'Change password', 'Trial ended', 'Subscription', 'Setup pending'].includes(page) ? <>
          <div className="page-heading"><h1>{page}</h1></div>
          {setupViews.includes(page) && <SchoolSetup key={page} view={page} navigate={setView} api={api} refresh={refresh}/>}
          {page === 'Setup pending' && <p>Your principal needs to activate the school before you can open your workspace.</p>}
          {page === 'Change password' && <ChangePassword api={api} done={() => window.location.assign('/trial?mode=' + (user.role === 'principal' ? 'signin' : 'member'))}/>}
          {page === 'Subscription' && <Subscription api={api} updated={refresh}/>}
          {page === 'Trial ended' && <p>{user.role === 'principal' ? 'Your 30-day free trial has ended. Contact Novbix IT Solutions to discuss access.' : "Your school's trial has ended. Please contact your school administration."}</p>}
        </> : <>
        <div className="page-heading"><div>
          <span className="eyebrow blue">{student ? 'STUDENT PORTAL' : teacher ? 'TEACHER PORTAL' : 'PRINCIPAL PORTAL'}</span>
          <h1>{communicationView ? view : extraView?.[0] || (editing ? 'Take attendance' : view === 'Overview' ? 'Welcome, ' + user.name.split(' ')[0] : student ? 'My attendance' : 'Attendance register')}</h1>
          {!communicationView && <p>{extraView?.[1] || (editing ? 'Transfer attendance from your paper register to the digital record.' :
            student ? 'Review your attendance as recorded by your teacher.' : 'Review attendance and class records for your school.')}</p>}
        </div>
        {view === 'Attendance' && user.role === 'principal' && <button className="secondary" disabled={!records?.length} onClick={download}><ArrowDownToLine size={17} /> Export CSV</button>}
        </div>
        {error && <div className="message error" role="alert">{error} {!records && <button className="secondary" onClick={() => { setError(''); setRevision(n => n + 1) }}>Retry</button>}</div>}
        {notice && <div className="message success" role="status"><Check size={18} />{notice}</div>}
        {communicationView ? <Communications key={view} view={view} data={data} api={api}/> :
        extraView ? <Operations key={view + user.role} view={view} data={data} records={records} api={api}/> : <>
        {view === 'Overview' && <>
          <div className="overview-banner"><div><span>{school.name}</span><h2>{student ? sectionName(section) : 'School attendance'}</h2><p>{student ? user.name : 'Daily overview for ' + shortDate(today)}</p></div><BookOpen size={64} strokeWidth={1.15} /></div>
          <div className="metrics">
            <Metric label={student ? 'Days recorded' : 'Enrolled students'} value={student ? records?.length : students.length} Icon={Users} />
            <Metric label={student ? 'Days present or late' : 'Present or late today'} value={records ? presentCount + lateCount : undefined} Icon={UserRoundCheck} />
            <Metric label={student ? 'Attendance rate' : 'Registers submitted today'} value={student ? summary.length ? Math.round(100 * (presentCount + lateCount) / summary.length) + '%' : undefined : isWeekend(today) ? 'Weekend' : records ? todayRecords.length + ' / ' + sections.length : undefined} Icon={ClipboardList} />
          </div>
          <Operations key={user.role} view="Overview" data={data} records={records} api={api} navigate={setView} />
        </>}
        {view === 'Attendance' && <div className="filters">
          {!student && <label>Class and section<span className="select-wrap"><select value={section} disabled={saving} onChange={e => { setSection(e.target.value); setNotice('') }}>{sections.map(item => <option key={item.id} value={item.id}>{sectionName(item.id)}</option>)}</select><ChevronDown size={17} /></span></label>}
          {view === 'Attendance' && <label>Attendance date<input type="date" value={date} max={today} disabled={saving} onChange={e => { setDate(e.target.value); setNotice('') }} /></label>}
          {weekend ? <div className="filter-note" role="status"><CalendarDays size={18} /> Weekend · No attendance required</div> :
            student && date ? <div className="filter-note" role="status"><ClipboardList size={18} />
              {records ? selected?.entries[0]?.status || 'Unrecorded' : 'Loading attendance...'}</div> :
              editing && <div className="filter-note"><ClipboardList size={18} /> {selected ? 'Saved register available' : 'Paper register entry'}</div>}
        </div>}
        {canMark && <div className="metrics compact">
          {statuses.map((status, i) => <Metric key={status} label={status} value={counts[i]} Icon={[Check, X, Clock3, ClipboardList][i]} status={status} />)}
        </div>}
        {view === 'Attendance' && !student ? <section className="panel">
          <div className="panel-head"><div><h2>Class register</h2><p>{roster.length} students in {sectionName(section)}</p></div>
            {canMark && <button className="secondary" disabled={!records || !date || saving} onClick={() => {
              setNotice('')
              setDraft(Object.fromEntries(roster.map(s => [s.id, 'Present'])))
            }}><Check size={17} /> Mark all present</button>}
          </div>
          <div className="table-scroll"><table><thead><tr><th>Roll no.</th><th>Student</th><th>Attendance status</th></tr></thead>
            <tbody>{roster.map((person, i) => {
              const status = weekend ? 'Weekend' : editing ? draft[person.id] : selected?.entries.find(e => e.studentId === person.id)?.status
              return <tr key={person.id}><td className="muted">{person.roll}</td>
                <td><span className={'mini-avatar color-' + (i % 3)}>{initials(person.name)}</span><strong>{person.name}</strong></td>
                <td>{canMark ?
                  <div className="statuses" role="group" aria-label={'Attendance for ' + person.name}>{statuses.map(item =>
                    <button key={item} type="button" aria-pressed={status === item} className={status === item ? 'picked ' + tone(item) : ''}
                      disabled={!records || !date || saving} onClick={() => { setNotice(''); setDraft(old => ({ ...old, [person.id]: item })) }}>{item}</button>)}</div> :
                  <span className={'pill ' + (status ? tone(status) : '')}>{status || (records ? 'Unrecorded' : 'Loading')}</span>}</td>
              </tr>
            })}</tbody>
          </table></div>
          {canMark && <div className="panel-foot"><span>{marked} of {roster.length} students marked</span><button className="primary" disabled={!records || !date || saving || !roster.length || marked !== roster.length} onClick={saveAttendance}><Check size={19} /> {saving ? 'Saving...' : 'Save attendance'}</button></div>}
        </section> : <section className="panel">
          <div className="panel-head"><div><h2>{student ? 'Attendance history' : 'Recent registers'}</h2><p>{student ? sectionName(section) : 'Latest attendance submissions by section'}</p></div></div>
          {!records?.length ? <p className="empty">{records ? 'No attendance has been recorded yet.' : error ? 'Attendance could not be loaded.' : 'Loading attendance...'}</p> :
            <div className="table-scroll"><table><thead><tr><th>Date</th><th>{student ? 'Status' : 'Class and section'}</th>{!student && <th>Students marked</th>}</tr></thead>
              <tbody>{[...records].sort((a,b) => b.date.localeCompare(a.date)).slice(0, student && view === 'Attendance' ? undefined : 8).map(record =>
                <tr key={record.date + record.sectionId}><td>{shortDate(record.date)}</td><td>{student ?
                  <span className={'pill ' + tone(record.entries[0].status)}>{record.entries[0].status}</span> : sectionName(record.sectionId)}</td>
                  {!student && <td>{record.entries.length}</td>}</tr>)}</tbody></table></div>}
        </section>}
        </>}
        </>}
      </main>
    </div>
  </div>
}

function Brand() { return <Link href="/" className="brand"><span><BookOpen size={22} /></span><strong>Novbix<span> School</span></strong></Link> }

function Metric({ label, value, Icon, status }) {
  return <div className="metric"><span className={'metric-icon ' + (status ? tone(status) : '')}><Icon size={20} /></span><div><span>{label}</span><strong>{value ?? '\u2014'}</strong></div></div>
}
