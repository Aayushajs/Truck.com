/** Departure input and time display. Times are entered and shown in the browser's time zone; the
 * API gets ISO 8601 with the offset that applies at that moment (README "Assumptions" 21). */

const MS_PER_HOUR = 3_600_000
export const LATE_ALLOWANCE_MS = MS_PER_HOUR
export const MAX_LEAD_DAYS = 13

export const DEPARTURE_TEXT = {
  missing: 'Enter the departure date and time.',
  past: 'The departure time is in the past.',
  tooFar: `Choose a departure within the next ${MAX_LEAD_DAYS} days, so the forecast covers the 48 hours after it.`,
}

/** A Date as the value of an <input type="datetime-local">: "2026-10-25T14:00", local time. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The next full hour, as the form's starting departure. */
export function initialDeparture(now: Date): string {
  const next = new Date(now)
  next.setMinutes(60, 0, 0)
  return toLocalInput(next)
}

/** A datetime-local value as a Date in the browser's time zone, or null if it isn't one. */
export function fromLocalInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null
  const date = new Date(value) // a date-time without an offset is local time
  return Number.isNaN(date.getTime()) ? null : date
}

/** ISO 8601 with the local offset, e.g. "2026-10-25T14:00:00-05:00". */
export function toServerDeparture(date: Date): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const local = `${toLocalInput(date)}:${pad(date.getSeconds())}`
  return `${local}${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
}

/** What is wrong with the departure, or null; the server checks the same. */
export function departureIssue(value: string, now: Date): string | null {
  const date = fromLocalInput(value)
  if (date === null) return DEPARTURE_TEXT.missing
  if (date.getTime() < now.getTime() - LATE_ALLOWANCE_MS) return DEPARTURE_TEXT.past
  if (date.getTime() > now.getTime() + MAX_LEAD_DAYS * 24 * MS_PER_HOUR) return DEPARTURE_TEXT.tooFar
  return null
}

