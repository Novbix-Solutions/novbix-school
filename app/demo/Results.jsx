'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { sectionLabel } from '../../shared/sections.mjs'
import { examYear, validExamYear, resultRows, summarizeMarks } from '../../shared/results.mjs'

function Select({ label, value, choices, onChange, disabled }) {
  return <label>{label}<select value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
    <option value="">Select {label.toLowerCase()}</option>
    {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </select></label>
}

const choices = values => [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(value => [value, value])
const shiftOf = section => [section.audience && section.audience !== 'Mixed' ? section.audience : '', section.shift]
  .filter(Boolean).join(' · ') || 'Unassigned'

export default function Results({ data, model, busy, change }) {
  const roster = model.resultRoster ?? data
  const [grade, setGrade] = useState('')
  const [section, setSection] = useState('')
  const [shift, setShift] = useState('')
  const [selectedStudent, setStudent] = useState('')
  const [term, setTerm] = useState(() => {
    const latest = data.user.role === 'student' ? [...model.results].sort((a, b) => examYear(b) - examYear(a))[0] : null
    return latest?.term ?? model.terms[0]
  })
  const [selectedYear, setYear] = useState(null)
  const [setup, setSetup] = useState(false)
  const { role } = data.user
  const grades = roster.sections.filter(item => item.grade === grade)
  const sections = grades.filter(item => item.section === section)
  const groups = sections.filter(item => shiftOf(item) === shift)
  const assignedGroups = groups.filter(item => !roster.assignedSectionIds || roster.assignedSectionIds.includes(item.id))
  const students = roster.students.filter(item => groups.some(group => group.id === item.sectionId))
  const student = role === 'student' ? roster.students[0] : students.find(item => item.id === selectedStudent)
  const studentId = student?.id || ''
  const studentYears = [...new Set(model.results.filter(item => item.studentId === studentId).map(examYear))].sort((a, b) => b - a)
  const year = Number(selectedYear ?? (role === 'student' && studentYears.length ? studentYears[0] : data.today.slice(0, 4)))
  const templateGroup = assignedGroups.find(group => group.id === student?.sectionId) || (assignedGroups.length === 1 ? assignedGroups[0] : undefined)
  const template = model.resultTemplates?.find(item => item.sectionId === templateGroup?.id && item.term === term && examYear(item) === year)
  const defaults = template?.subjects ?? (data.real ? [{ subject: '', maximum: 100 }] : model.subjects.map(subject => ({ subject, maximum: 100 })))
  const result = model.results.find(item => item.studentId === studentId && item.term === term && examYear(item) === year)
  const rows = result ? resultRows(result) : []
  const total = summarizeMarks(rows)
  const reset = () => { setStudent(''); setSetup(false) }

  return <>
    <section className="panel">
      <div className="panel-head"><div><h2>{role === 'student' ? 'My results' : 'Find a marksheet'}</h2>
        {role !== 'student' && <p>Choose a class, section, shift and student to open their term marksheet.</p>}</div></div>
      <div className="ops-form">
        {role !== 'student' && <>
          <Select label="Class" value={grades.length ? grade : ''} choices={choices(roster.sections.map(item => item.grade))} disabled={busy || !roster.sections.length} onChange={value => { setGrade(value); setSection(''); setShift(''); reset() }}/>
          <Select label="Section" value={sections.length ? section : ''} choices={choices(grades.map(item => item.section))} disabled={busy || !grades.length} onChange={value => { setSection(value); setShift(''); reset() }}/>
          <Select label="Shift" value={groups.length ? shift : ''} choices={choices(sections.map(shiftOf))} disabled={busy || !sections.length} onChange={value => { setShift(value); reset() }}/>
          <Select label="Student" value={studentId} choices={students.map(item => [item.id, item.name + (item.roll ? ' · Roll ' + item.roll : '') +
            (groups.length > 1 ? ' · ' + sectionLabel(groups.find(group => group.id === item.sectionId), ' · ') : '')])} disabled={busy || !students.length} onChange={value => { setStudent(value); setSetup(false) }}/>
        </>}
        <label>Exam year{role === 'student' ?
          <select value={year} disabled={busy} onChange={event => {
            const nextYear = Number(event.target.value)
            setYear(event.target.value)
            const available = model.results.filter(item => item.studentId === studentId && examYear(item) === nextYear)
            if (!available.some(item => item.term === term)) setTerm(available[0]?.term || model.terms[0])
          }}>{(studentYears.length ? studentYears : [year]).map(item => <option key={item}>{item}</option>)}</select> :
          <input type="number" min="1900" max="9999" step="1" value={selectedYear ?? year}
            disabled={busy} onChange={event => { setYear(event.target.value); setSetup(false) }}/>}</label>
        <label>Term<select value={term} disabled={busy} onChange={event => { setTerm(event.target.value); setSetup(false) }}>
          {model.terms.map(item => <option key={item}>{item}</option>)}
        </select></label>
      </div>
      {role !== 'student' && !roster.sections.length && <p className="empty">Add a class, section and shift in School setup to start entering results.</p>}
      {groups.length > 0 && !students.length && <p className="empty">{assignedGroups.length ?
        'No enrolled students in this group.' : 'Ask the principal to assign you this group in Teachers to access its marksheets.'}</p>}
      {role !== 'student' && templateGroup && <div className="panel-foot"><button type="button" className="secondary" disabled={busy || !validExamYear(year)} onClick={() => setSetup(value => !value)}>
        {setup ? 'Close subject setup' : 'Set up subjects for this group'}
      </button></div>}
    </section>
    {setup && templateGroup && <MarkEditor key={templateGroup.id + term + year + JSON.stringify(defaults)} title="Group subjects" initial={defaults} busy={busy} template
      description={sectionLabel(templateGroup, ' · ') + ' · ' + term + '. Saved subjects and maximum marks fill new marksheets for this group.'}
      onSave={async subjects => { if (await change('result-templates', 'PUT', { sectionId: templateGroup.id, term, year, subjects }, 'Group subjects saved.')) setSetup(false) }}/>}
    {student && validExamYear(year) && role === 'teacher' && !result?.published && <MarkEditor key={studentId + term + year + JSON.stringify(result ? rows : defaults)} title="Enter subject marks"
      description="Add the subjects assessed this term and enter the marks obtained. Save the marksheet for principal review."
      initial={result ? rows : defaults} busy={busy}
      onSave={marks => change('results', 'PUT', { studentId, term, year, marks }, 'Marks saved for principal review.')}/>}
    {student && validExamYear(year) && <section className="panel">
      <div className="panel-head"><div><h2>{term} {year} marksheet</h2><p>{student.name}</p></div>
        {result && <span className="pill">{result.published ? 'Published' : 'Awaiting review'}</span>}
      </div>
      {!result ? <p className="empty">No {role === 'student' ? 'published ' : ''}result for this term yet.</p> : <>
        <div className="table-scroll"><table><thead><tr><th>Subject</th><th>Marks obtained</th><th>Maximum marks</th><th>Percentage</th><th>Grade</th></tr></thead>
          <tbody>{rows.map(row => {
            const subject = summarizeMarks([row])
            return <tr key={row.subject}><td><strong>{row.subject}</strong></td><td>{row.earned}</td><td>{row.maximum}</td><td>{subject.percentage}%</td><td>{subject.grade}</td></tr>
          })}</tbody></table></div>
        <div className="ops-body"><MarkTotals total={total}/></div>
        <div className="panel-foot row-actions">
          {role === 'principal' && <button className={result.published ? 'secondary' : 'primary'} disabled={busy} onClick={() =>
            change('results', 'PATCH', { studentId, term, year, published: !result.published }, result.published ? 'Result reopened and hidden from the student portal until republished.' : 'Result published to the student portal.')}>
            {result.published ? 'Reopen for corrections' : 'Publish result'}</button>}
          {result.published && <a className="secondary" href={'/api/v1/results/' + encodeURIComponent(studentId) + '/' + encodeURIComponent(term) + '/pdf?year=' + year}>Download report card</a>}
        </div>
      </>}
    </section>}
  </>
}

function MarkTotals({ total }) {
  return <dl className="payroll-record-fields">
    {[['Marks obtained', total.earned], ['Maximum marks', total.maximum], ['Percentage', total.percentage + '%'], ['Grade', total.grade]].map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

function MarkEditor({ title, description, initial, busy, onSave, template = false }) {
  const [rows, setRows] = useState(() => initial.map((row, id) => ({ ...row, id })))
  const [nextId, setNextId] = useState(initial.length)
  const update = (id, field, value) => setRows(previous => previous.map(row => row.id === id ? { ...row, [field]: value } : row))
  const complete = rows.every(row => row.subject.trim() && Number(row.maximum) >= 1 &&
    row.earned !== '' && row.earned !== undefined && Number(row.earned) <= Number(row.maximum))
  return <section className="panel">
    <div className="panel-head"><div><h2>{title}</h2><p>{description}</p></div></div>
    <form className="ops-body result-editor" onSubmit={event => {
      event.preventDefault()
      onSave(rows.map(row => ({ subject: row.subject.trim(), maximum: Number(row.maximum), ...(template ? {} : { earned: Number(row.earned) }) })))
    }}>
      {rows.map((row, index) => <div key={row.id} className={template ? "result-editor-row result-template-row" : "result-editor-row"}>
        <label>Subject {index + 1}<input required maxLength={80} placeholder="e.g. Science" value={row.subject} onChange={event => update(row.id, 'subject', event.target.value)} disabled={busy}/></label>
        <label>Maximum marks<input type="number" min="1" max="1000" step="1" required value={row.maximum} onChange={event => update(row.id, 'maximum', event.target.value)} disabled={busy}/></label>
        {!template && <label>Marks obtained<input type="number" min="0" max={row.maximum || undefined} step="1" required value={row.earned ?? ''} onChange={event => update(row.id, 'earned', event.target.value)} disabled={busy}/></label>}
        <button type="button" className="secondary" aria-label={'Remove subject ' + (index + 1)} disabled={busy || rows.length === 1} onClick={() => setRows(previous => previous.filter(item => item.id !== row.id))}><Trash2 size={17}/></button>
      </div>)}
      {!template && complete && <MarkTotals total={summarizeMarks(rows.map(row => ({ earned: Number(row.earned), maximum: Number(row.maximum) })))}/>}
      <div className="row-actions">
        <button type="button" className="secondary" disabled={busy || rows.length >= 30} onClick={() => {
          setRows(previous => [...previous, { id: nextId, subject: '', maximum: 100 }]); setNextId(nextId + 1)
        }}><Plus size={17}/> Add subject</button>
        <button className="primary" disabled={busy}>{template ? 'Save group subjects' : 'Save marks'}</button>
      </div>
    </form>
  </section>
}
