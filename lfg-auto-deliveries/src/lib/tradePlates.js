export function normalizeTradePlate(value) {
  return String(value ?? '').trim().toUpperCase().replace(/[ -]+/g, '')
}

export function tradePlateError(isTrade, value, disposition) {
  if (!isTrade) return ''
  if (!/^[A-Z0-9]{1,12}$/.test(normalizeTradePlate(value))) return 'Enter the trade-in or lease-return plate number before continuing.'
  if (!['mvc_pending', 'client'].includes(disposition)) return 'Choose whether LFG kept the plates for MVC or gave them back to the client.'
  return ''
}
