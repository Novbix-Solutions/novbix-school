import { sectionLabel } from '../shared/sections.mjs'
import PDFDocument from 'pdfkit'
import { fail } from './school.mjs'
import { examYear, validExamYear, resultRows, summarizeMarks } from '../shared/results.mjs'

const currency = amount => 'PKR ' + new Intl.NumberFormat('en-PK').format(amount)
const sectionName = (req, id) => {
  const section = req.sections.find(item => item.id === id)
  return sectionLabel(section)
}
const visibleStudent = (req, id) => req.roster.find(student => student.id === id &&
  (req.user.role !== 'student' || student.id === req.user.studentId))
export const header = (doc, req, title) => {
  doc.fontSize(22).text(req.workspace.schoolName || 'Bright Future School')
  const { address, phone } = req.workspace.profile || {}
  if (address || phone) doc.fontSize(10).text([address, phone].filter(Boolean).join(' / '))
  doc.moveDown().fontSize(17).text(title).moveDown()
}
export function download(res, name, render) {
  const doc = new PDFDocument({ size: 'A4', margin: 46 })
  res.attachment(name).type('application/pdf')
  doc.on('error', error => res.destroy(error))
  doc.pipe(res)
  render(doc)
  doc.end()
}

export function installDocuments(app) {
  app.get('/api/vouchers/:id/pdf', (req, res) => {
    const voucher = req.workspace.vouchers.find(item => item.id === req.params.id)
    const student = voucher && visibleStudent(req, voucher.studentId)
    if (!student || !['principal', 'student'].includes(req.user.role)) throw fail(404, 'That fee voucher could not be found.')
    const paid = voucher.payments.reduce((sum, payment) => sum + payment.amount, 0)
    download(res, 'novbix-school-fee-voucher.pdf', doc => {
      for (const copy of ['School copy', 'Student copy']) {
        header(doc, req, 'Fee voucher / ' + copy)
        doc.fontSize(11).text('Voucher ' + voucher.id).text('Student ' + student.name).text('Admission number ' + (student.admissionNumber || student.roll))
          .text(sectionName(req, student.sectionId)).text('Billing month ' + voucher.month)
          .text('Issued ' + (voucher.issued || voucher.month)).text('Due ' + voucher.due).moveDown()
        doc.text('Monthly fee ' + currency(voucher.amount)).text('Paid ' + currency(paid)).text('Outstanding ' + currency(voucher.amount - paid)).moveDown()
        doc.text('Contact your school office for payment instructions.').moveDown().fontSize(9).text('Powered by Novbix School').moveDown(2)
      }
    })
  })

  app.get('/api/results/:studentId/:term/pdf', (req, res) => {
    const student = visibleStudent(req, req.params.studentId)
    const year = Number(req.query.year)
    if (req.query.year !== undefined && (typeof req.query.year !== 'string' || !validExamYear(year))) throw fail(400, 'Choose a valid exam year.')
    const result = student && req.workspace.results.filter(item => item.studentId === student.id && item.term === req.params.term &&
      item.published && (req.query.year === undefined || examYear(item) === year)).sort((a, b) => examYear(b) - examYear(a))[0]
    if (!result) throw fail(404, 'That published result could not be found.')
    download(res, 'novbix-school-report-card-' + examYear(result) + '.pdf', doc => {
      header(doc, req, result.term + ' ' + examYear(result) + ' report card')
      doc.fontSize(11).text(student.name).text(sectionName(req, student.sectionId)).moveDown()
      const rows = resultRows(result)
      rows.forEach(row => doc.text(row.subject + '    ' + row.earned + ' out of ' + row.maximum))
      const total = summarizeMarks(rows)
      doc.moveDown().text('Marks obtained ' + total.earned).text('Maximum marks ' + total.maximum)
        .text('Percentage ' + total.percentage + '%').text('Grade ' + total.grade)
        .moveDown().fontSize(9).text('Powered by Novbix School')
    })
  })
  app.get('/api/subscription/:id/receipt', (req, res) => {
    const item = req.workspace.subscriptionPayments?.find(payment => payment.id === req.params.id && payment.status === 'Verified')
    if (req.user.role !== 'principal' || !item) throw fail(404, 'That subscription receipt could not be found.')
    download(res, 'novbix-school-subscription-receipt.pdf', doc => {
      header(doc, req, 'Subscription payment receipt')
      doc.fontSize(11).text('Receipt ' + item.id).text('Plan ' + item.planName)
        .text('Amount ' + currency(item.amountMinor / 100)).text('Payment method ' + item.method)
        .text('Transaction reference ' + item.reference).text('Verified ' + item.reviewedAt.slice(0, 10)).moveDown()
      doc.fontSize(9).text('Issued by Novbix IT Solutions')
    })
  })
}

