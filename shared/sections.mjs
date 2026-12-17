export function sectionLabel(section, separator = ' / ') {
  if (!section) return ''
  return [section.grade, section.section, section.shift, section.audience !== 'Mixed' && section.audience].filter(Boolean).join(separator)
}
