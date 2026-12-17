export function isWeekend(date) {
  const day = new Date(date + 'T12:00:00Z').getUTCDay()
  return day === 0 || day === 6
}
