// Fechas como 'YYYY-MM-DD' en la zona horaria de la casa.
// La aritmética se hace en UTC para no depender de la zona del teléfono.

export function todayIn(tz: string, d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

const toUTC = (iso: string) => new Date(iso + 'T00:00:00Z')
const fromUTC = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(iso: string, n: number): string {
  const d = toUTC(iso); d.setUTCDate(d.getUTCDate() + n); return fromUTC(d)
}

/** Lunes de la semana de `iso`. */
export function weekStart(iso: string): string {
  const dow = (toUTC(iso).getUTCDay() + 6) % 7  // 0 = lunes
  return addDays(iso, -dow)
}

export function monthStart(iso: string): string { return iso.slice(0, 8) + '01' }

export function dayLetter(iso: string): string {
  return 'DLMMJVS'[toUTC(iso).getUTCDay()]
}

const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' })
export function ago(ts: string, now = Date.now()): string {
  const s = Math.round((new Date(ts).getTime() - now) / 1000)
  const a = Math.abs(s)
  if (a < 45) return 'recién'
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute')
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour')
  if (a < 86400 * 7) return rtf.format(Math.round(s / 86400), 'day')
  return new Date(ts).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })
}

export function monthEnd(iso: string): string {
  const d = toUTC(monthStart(iso)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return fromUTC(d)
}

export function addMonths(iso: string, n: number): string {
  const d = toUTC(monthStart(iso)); d.setUTCMonth(d.getUTCMonth() + n); return fromUTC(d)
}

/** 0 = lunes … 6 = domingo */
export function weekdayMon(iso: string): number { return (toUTC(iso).getUTCDay() + 6) % 7 }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Sábado 28 de noviembre" (o sin mes con short) */
export function dayLabel(iso: string, withMonth = true): string {
  const o: Intl.DateTimeFormatOptions = withMonth ? { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } : { weekday: 'long', day: 'numeric', timeZone: 'UTC' }
  return cap(new Intl.DateTimeFormat('es-CL', o).format(toUTC(iso)))
}

export function monthLabel(iso: string): string {
  return cap(new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(toUTC(iso)))
}

export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(toUTC(iso))
}

/** Hora local de la casa para un timestamp */
export function timeIn(ts: string, tz: string): string {
  return new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date(ts))
}
