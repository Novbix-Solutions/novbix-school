const dateFormat = new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' })
const monthFormat = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' })
const numberFormat = new Intl.NumberFormat('en-PK')

export const feeMoney = amount => 'PKR ' + numberFormat.format(amount)
export const feeDate = value => value ? dateFormat.format(new Date(value + 'T12:00:00Z')) : '—'
export const feeMonth = value => value ? monthFormat.format(new Date(value + '-01T12:00:00Z')) : '—'
