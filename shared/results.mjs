export const subjects = ['English', 'Mathematics', 'Science']
export const validExamYear = year => Number.isInteger(year) && year >= 1900 && year <= 9999
export const examYear = record => record.year ?? (record.publishedAt ? Number(record.publishedAt.slice(0, 4)) : 2026)

export function resultRows(result) {
  return result.marks ?? result.scores.map((earned, index) => ({
    subject: subjects[index], earned, maximum: 100,
  }))
}

export function summarizeMarks(rows) {
  const earned = rows.reduce((sum, row) => sum + row.earned, 0)
  const maximum = rows.reduce((sum, row) => sum + row.maximum, 0)
  const ratio = maximum ? earned / maximum * 100 : 0
  const percentage = Math.round(ratio * 100) / 100
  const grade = ratio >= 90 ? 'A+' : ratio >= 80 ? 'A' : ratio >= 70 ? 'B' : ratio >= 60 ? 'C' : ratio >= 50 ? 'D' : 'F'
  return { earned, maximum, percentage, grade }
}
