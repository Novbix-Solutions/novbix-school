import { randomBytes, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { inflateRawSync } from 'node:zlib'
import ExcelJS from 'exceljs'
import { enforceEnrollmentLimit, fail, normalizeIdentifier, passwordHash, rollAllocator } from './school.mjs'

const maxRows = 500
const columns = ['Admission number', 'Full name']
const zipLimit = 6 * 1024 * 1024

function checkArchive(buffer) {
  // XLSX uses a ZIP directory. Limit entries and declared expanded size before parsing.
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const end = buffer.lastIndexOf(signature)
  if (end < 0 || end + 22 > buffer.length) throw fail(400, 'Choose a valid Excel workbook.')
  const entries = buffer.readUInt16LE(end + 10)
  let position = buffer.readUInt32LE(end + 16)
  let total = 0
  if (entries > 200) throw fail(400, 'Use a workbook with one worksheet.')
  for (let i = 0; i < entries; i++) {
    if (position + 46 > end || buffer.readUInt32LE(position) !== 0x02014b50) throw fail(400, 'The workbook directory is invalid.')
    const compressed = buffer.readUInt32LE(position + 20)
    const expanded = buffer.readUInt32LE(position + 24)
    const method = buffer.readUInt16LE(position + 10)
    const offset = buffer.readUInt32LE(position + 42)
    total += expanded
    if (total > zipLimit) throw fail(400, 'The expanded workbook is too large.')
    if (offset + 30 > position || buffer.readUInt32LE(offset) !== 0x04034b50) throw fail(400, 'The workbook contains an invalid entry.')
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28)
    if (start + compressed > position || (method !== 0 && method !== 8)) throw fail(400, 'The workbook compression is unsupported.')
    const content = buffer.subarray(start, start + compressed)
    const length = method === 0 ? content.length : inflateRawSync(content, { maxOutputLength: Math.max(1, expanded) }).length
    if (length !== expanded) throw fail(400, 'The workbook entry size is invalid.')
    position += 46 + buffer.readUInt16LE(position + 28) + buffer.readUInt16LE(position + 30) + buffer.readUInt16LE(position + 32)
  }
}

async function parse(body) {
  const { format, file } = body || {}
  if (!['csv', 'xlsx'].includes(format) || typeof file !== 'string' || file.length > 750000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(file)) {
    throw fail(400, 'Choose an Excel or CSV file under 550 KB.')
  }
  const buffer = Buffer.from(file, 'base64')
  const workbook = new ExcelJS.Workbook()
  try {
    if (format === 'csv') await workbook.csv.read(Readable.from([buffer]), { map: value => value })
    else {
      checkArchive(buffer)
      await workbook.xlsx.load(buffer)
    }
  } catch (error) {
    if (error.publicMessage) throw error
    throw fail(400, 'The file could not be read. Start with the import template.')
  }
  const sheet = workbook.worksheets[0]
  const [header, nameHeader] = [sheet?.getCell('A1').value, sheet?.getCell('B1').value]
  if (String(header).replace(/^\uFEFF/, '') !== columns[0] || nameHeader !== columns[1]) throw fail(400, 'Use the Admission number and Full name template columns.')
  if (sheet.rowCount > maxRows + 1) throw fail(400, 'Import up to 500 students at a time.')
  const rows = []
  sheet.eachRow((row, index) => {
    if (index === 1) return
    const [id, name] = [row.getCell(1).value, row.getCell(2).value]
    const identifier = normalizeIdentifier(typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : id)
    rows.push({ row: index, identifier, name: typeof name === 'string' ? name.trim() : '' })
  })
  if (!rows.length) throw fail(400, 'Add at least one student to the file.')
  return rows
}

function validate(rows, state) {
  const seen = new Set([...state.members.map(member => member.identifier), ...state.students.map(student => student.admissionNumber)])
  return rows.map(item => {
    const error = !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(item.identifier) || !item.name || item.name.length > 80
      ? 'Enter a valid admission number and full name.'
      : seen.has(item.identifier) ? 'Duplicate admission number.' : null
    seen.add(item.identifier)
    return { ...item, error }
  })
}

export function installImport(app, operations, today) {
  app.get('/api/student-import/template', async (req, res) => {
    if (req.user.role !== 'principal') throw fail(403, 'A principal account is required.')
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet('Students').addRow(columns)
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('novbix-school-student-template.xlsx')
      .send(Buffer.from(await workbook.xlsx.writeBuffer()))
  })
  app.post('/api/student-import', async (req, res) => {
    if (req.user.role !== 'principal' || !req.workspace.schoolId) throw fail(403, 'A registered principal account is required.')
    const { sectionId, confirm } = req.body || {}
    if (typeof confirm !== 'boolean' || !req.sections.some(section => section.id === sectionId)) throw fail(400, 'Choose a school section.')
    const rows = await parse(req.body)
    const report = validate(rows, req.workspace)
    if (!confirm || report.some(row => row.error)) return res.json({ rows: report, imported: 0 })
    const prepared = []
    for (const row of rows) {
      const initialPassword = randomBytes(15).toString('base64url')
      prepared.push({ ...row, id: randomUUID(), credentials: await passwordHash(initialPassword), initialPassword })
    }
    await operations.change(req.workspaceId, state => {
      if (validate(rows, state).some(row => row.error)) throw fail(409, 'School records changed. Preview the file again.')
      enforceEnrollmentLimit(state, prepared.length)
      const schoolId = state.schoolId
      const allocateRoll = rollAllocator(state, sectionId)
      const students = prepared.map(({ id, identifier, name }) => ({ id, name, schoolId, sectionId, admissionNumber: identifier,
        roll: allocateRoll(), enrolledOn: today() }))
      const members = prepared.map(({ id, identifier, name, credentials }) => ({ id, schoolId, name, identifier, role: 'student',
        sectionId, version: 1, mustChange: true, ...credentials }))
      return { ...state, students: [...state.students, ...students], members: [...state.members, ...members] }
    })
    res.status(201).json({ imported: prepared.length, credentials: prepared.map(({ identifier, initialPassword }) => ({ identifier, initialPassword })) })
  })
}
