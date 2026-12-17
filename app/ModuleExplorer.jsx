'use client'

import { useState } from 'react'
import { ChartNoAxesColumnIncreasing, Check, ClipboardCheck, GraduationCap, Megaphone, Users, WalletCards } from 'lucide-react'
import styles from './landing.module.css'

const modules = [
  {
    id: 'students', icon: Users, label: 'Student records', title: 'Keep every class roster organized.',
    summary: 'Add students directly to their class, section, and shift.',
    steps: ['Create student records and sign-in credentials', 'Find students by name or admission number', 'Import student lists from Excel or CSV'],
    sample: 'Student directory', columns: ['Student', 'Class', 'Sign-in status'],
    rows: [['Ayesha Khan', 'Grade 7 / A', 'Active'], ['Hamza Ahmed', 'Grade 7 / A', 'Active']],
  },
  {
    id: 'fees', icon: WalletCards, label: 'Fees & vouchers', title: 'Know what was paid and what is due.',
    summary: 'Issue printable monthly fee vouchers in PKR and record payments against each student’s balance.',
    steps: ['Create a voucher with an amount and due date', 'Record full or partial payments', 'Review the remaining balance in the ledger'],
    sample: 'Student fee ledger', columns: ['Voucher', 'Amount', 'Balance'],
    rows: [['Monthly tuition', 'PKR 4,500', 'PKR 3,000'], ['Payment received', 'PKR 1,500', 'Recorded']],
  },
  {
    id: 'attendance', icon: ClipboardCheck, label: 'Attendance', title: 'Keep the paper roll call.',
    summary: 'Teachers take attendance in class and enter the register in Novbix when they are ready.',
    steps: ['Choose a date, grade, and section', 'Record present, absent, late, or excused', 'Share saved attendance with the principal and student'],
    sample: 'Grade 7 / Section A', columns: ['Roll', 'Student', 'Status'],
    rows: [['01', 'Ayesha Khan', 'Present'], ['02', 'Hamza Ahmed', 'Late']],
  },
  {
    id: 'results', icon: GraduationCap, label: 'Exams & results', title: 'Publish results after review.',
    summary: 'Teachers enter subject marks by term. The principal reviews the result before it appears in the student portal.',
    steps: ['Select the student, term and exam year', 'Review the calculated total, percentage and grade', 'Publish the marksheet and download the report card'],
    sample: 'Ayesha Khan · Midterm 2026', columns: ['Subject', 'Marks', 'Maximum'],
    rows: [['English', '86', '100'], ['Mathematics', '92', '100'], ['Science', '89', '100']],
  },
  {
    id: 'reports', icon: ChartNoAxesColumnIncreasing, label: 'Student reports', title: 'See a student’s progress together.',
    summary: 'Use a printable summary to review attendance and published results at a parent-teacher meeting.',
    steps: ['Review recorded attendance by status', 'See published results and grades by term', 'Print a student progress report'],
    sample: 'Ayesha Khan / Progress report', columns: ['Record', 'Period', 'Summary'],
    rows: [['Attendance', '5 days', '5 present'], ['Exam result', 'Midterm', '89% / A']],
  },
  {
    id: 'notices', icon: Megaphone, label: 'Announcements', title: 'Give school updates a home.',
    summary: 'The principal publishes notices that teachers and students can read in their own portals.',
    steps: ['Write and publish a school announcement', 'See recent notices on Overview', 'Open the notice board for earlier updates'],
    sample: 'School notice board', columns: ['Announcement', 'Audience', 'Status'],
    rows: [['Parent-teacher meeting', 'Whole school', 'Posted'], ['Exam reminder', 'Whole school', 'Posted']],
  },
]

export default function ModuleExplorer() {
  const [active, setActive] = useState('students')
  const current = modules.find(module => module.id === active)

  return <div className={styles.explorer}>
    <div className={styles.moduleOptions} role="group" aria-label="School modules">{modules.map(({ id, icon: Icon, label }) =>
      <button key={id} type="button" aria-pressed={id === active} aria-controls="module-preview" onClick={() => setActive(id)}>
        <Icon size={18} aria-hidden="true"/>{label}
      </button>)}</div>
    <div id="module-preview" className={styles.modulePanel} aria-live="polite">
      <div className={styles.moduleCopy}><h3>{current.title}</h3><p>{current.summary}</p>
        <ul>{current.steps.map(step => <li key={step}><Check size={16} aria-hidden="true"/>{step}</li>)}</ul>
      </div>
      <figure className={styles.moduleExample}>
        <figcaption><strong>{current.sample}</strong><span>Sample record</span></figcaption>
        <table><thead><tr>{current.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{current.rows.map(row => <tr key={row[0]}>{row.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </figure>
    </div>
  </div>
}

