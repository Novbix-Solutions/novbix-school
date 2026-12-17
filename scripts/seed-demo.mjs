import { MongoClient } from 'mongodb'
import { applyPayroll, emptyPayroll } from '../server/payroll-engine.mjs'

const uri = process.env.MONGODB_URI
const name = process.env.MONGODB_DB
if (process.env.NODE_ENV === 'production' || !uri || !/^novbix_demo(?:_[a-z0-9]+)?$/.test(name || '')) {
  throw new Error('Use a development MongoDB database named novbix_demo or novbix_demo_<suffix>.')
}
const client = new MongoClient(uri)
try {
  await client.connect()
  const db = client.db(name)
  const sections = [5, 6, 7, 8, 9, 10].flatMap(grade =>
    (grade === 7 || grade === 9 ? ['A', 'B'] : ['A']).map(letter =>
      ({ id: grade + '-' + letter.toLowerCase(), grade: 'Grade ' + grade, section: 'Section ' + letter })))
  const names = ['Ayesha', 'Hamza', 'Maryam', 'Bilal', 'Fatima', 'Ibrahim', 'Zainab', 'Usman', 'Hira', 'Rayyan']
  const families = ['Khan', 'Ahmed', 'Ali', 'Hussain', 'Noor', 'Malik', 'Raza', 'Sheikh', 'Iqbal', 'Saeed']
  const roster = Array.from({ length: 100 }, (_, i) => ({
    id: 's' + (i + 1), name: names[i % 10] + ' ' + families[Math.floor(i / 10)],
    roll: String(i + 1).padStart(2, '0'), sectionId: i < 13 ? '7-a' : sections.filter(item => item.id !== '7-a')[(i - 13) % 7].id,
  }))
  const teachers = ['Ahmed Raza', 'Sara Iqbal', 'Nadia Khan', 'Ali Ahmed', 'Hina Noor', 'Fahad Malik', 'Sana Ali', 'Imran Hussain']
    .map((teacher, i) => ({ name: teacher, sectionId: sections[i].id }))
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const date = index => {
    const shifted = new Date(now + 'T12:00:00Z')
    shifted.setUTCDate(shifted.getUTCDate() - index)
    return shifted.toISOString().slice(0, 10)
  }
  const month = now.slice(0, 7)
  const sample = Array.from({ length: 10 }, (_, d) => sections.map(({ id: sectionId }) => ({
    date: date(d + 1), sectionId, updatedBy: teachers.find(item => item.sectionId === sectionId).name,
    entries: roster.filter(student => student.sectionId === sectionId).map(({ id }, i) => ({
      studentId: id, status: (i + d) % 10 === 2 ? 'Absent' : (i + d) % 10 === 7 ? 'Late' : 'Present',
    })),
  }))).flat()
  const existing = await db.collection('settings').findOne({ _id: 'demo-school' }, { projection: { seedVersion: 1 } })
  if (existing && existing.seedVersion !== 1) throw new Error('This database already has a showcase. Choose a fresh demo database.')
  await db.collection('settings').updateOne({ _id: 'demo-school' }, { $setOnInsert: {
    seedVersion: 1, trialStarted: now, school: { name: 'Bright Future School', trialDays: 30 }, sample, sections, roster, teachers,
  } }, { upsert: true })
  await db.collection('workspaces').updateOne({ _id: 'demo' }, { $setOnInsert: {
    revision: 0,
    admissions: [{ id: 'example-admission', name: 'Noor Fatima', guardian: 'Amna Fatima', sectionId: '7-b', date: now, status: 'Pending' }],
    records: [],
    vouchers: roster.map((student, i) => ({ id: 'NVX-DEMO-' + student.id, studentId: student.id, month, due: month + '-28',
      amount: 4500, amountMinor: 450000, issued: now,
      payments: i % 3 === 2 ? [] : [{ amount: i % 3 === 0 ? 1500 : 4500, date: now }] })),
    results: roster.map((student, i) => ({ studentId: student.id, term: 'Midterm', scores: [76 + i % 16, 81 + i % 12, 85 + i % 9],
      published: true, publishedAt: now })),
    notices: [{ id: 'demo-notice', title: 'Parent-teacher meeting', body: 'Bring your latest report card to the upcoming meeting.', date: now }],
    homework: sections.map(({ id }, i) => ({ id: 'demo-homework-' + i, sectionId: id, subject: 'English', title: 'Reading practice',
      description: 'Read two pages and write a short summary in your notebook.', date: now, due: now })),
    concerns: [{ id: 'demo-concern', studentId: 's1', category: 'Homework', description: 'Review reading assignment progress.',
      status: 'Published', date: now, remark: 'Bring your reading notebook to class.' }],
  } }, { upsert: true })
  const demoTeachers = teachers.map((teacher, index) => ({
    ...teacher, id: 'payroll-demo-' + (index + 1), identifier: 'demo-teacher-' + (index + 1), role: 'teacher',
  }))
  const previous = new Date(Date.parse(month + '-01') - 86400000).toISOString().slice(0, 7)
  const actor = { id: 'demo-principal', name: 'Sara Malik', role: 'principal' }
  const payroll = db.collection('teacherPayroll')
  for (const [index, teacher] of demoTeachers.entries()) {
    let state = emptyPayroll()
    const monthToPay = index === 3 ? previous : month
    const effective = previous + '-01'
    const act = (action, values, date = now, user = actor) => {
      state = applyPayroll(state, teacher, { action, key: 'demo-seed-' + (state.audit.length + 1), ...values }, user, date)
    }
    const salary = { basic: 2500000 + index * 100000, transport: 150000, medical: 75000,
      employment: 'Full-time', payDay: 26, designation: 'Class teacher', method: 'Cash' }
    act('structure', { ...salary, effective }, effective)
    act('structure', { ...salary, basic: salary.basic + 150000, effective: month + '-01', reason: 'Annual increment' })
    if (index === 0 || index === 3) {
      act('direct-advance', { amount: 1200000, reason: 'Approved school advance' }, effective)
      act('disburse', { id: state.advances[0].id, amount: 1200000, method: 'Cash', month: monthToPay, count: index === 0 ? 3 : 1 }, effective)
    }
    act('generate', { month: monthToPay })
    const id = state.records[0].id
    if (index === 0) act('adjust', { id, kind: 'Bonus', amount: 250000, description: 'Examination duty' })
    act('review', { id })
    act('approve', { id })
    if (index === 0 || index === 3) act('pay', { id, amount: state.records[0].net, method: 'Cash' })
    if (index === 1) act('pay', { id, amount: 1000000, method: 'Bank transfer', reference: 'FICTIONAL-DEMO-001' })
    if (index === 0) {
      const user = { id: teacher.id, name: teacher.name, role: 'teacher' }
      act('request', { amount: 400000, reason: 'Requested school advance' }, now, user)
      act('direct-advance', { amount: 200000, reason: 'Approved, awaiting cash disbursement' })
      act('leave-request', { start: now, end: now, type: 'Sick leave', reason: 'Sick day' }, now, user)
      act('approve-leave', { id: state.leave[0].id, status: 'Paid Leave', reason: 'Leave approved' })
    }
    const key = { schoolId: 'demo-payroll', teacherId: teacher.id }
    await payroll.updateOne(key, { $setOnInsert: { ...key, ...state } }, { upsert: true })
  }
  await db.collection('workspaces').updateOne({ _id: 'demo' }, { $set: { payrollDemoTeachers: demoTeachers } })
  console.log('Bright Future School seed is ready. Restart with ENABLE_DEMO=true against this demo database.')
} finally {
  await client.close()
}
