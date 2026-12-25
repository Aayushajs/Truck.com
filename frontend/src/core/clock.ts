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

const fullStamp = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})
const dayStamp = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})
const spokenStamp = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})
const clockStamp = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

/** "Sun, Oct 25, 2:30 PM CDT" in the browser's time zone. */
export function showDateTime(iso: string): string {
  return fullStamp.format(new Date(iso))
}

/** "Sun, 2:30 PM CDT" in the browser's time zone. */
export function showDayTime(iso: string): string {
  return dayStamp.format(new Date(iso))
}

/** "Sunday, 2:30 PM CDT" in the browser's time zone: the weekday in full, for screen readers. */
export function speakDayTime(iso: string): string {
  return spokenStamp.format(new Date(iso))
}

const clockFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
const weekdayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short' })

/** A time on the strips' scale: "9 AM", "1:30 PM", with the weekday when `withDay`. */
export function formatClock(ms: number, withDay: boolean): string {
  const clock = clockFormat.format(ms).replace(':00', '')
  return withDay ? `${weekdayFormat.format(ms)} ${clock}` : clock
}

const dateOnly = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'numeric', day: 'numeric' })

/** The hour that ends at `iso`, in the browser's time zone: "Sun, 1:00 – 2:00 PM CDT". Both ends are
 * written in full when the hour crosses midnight ("Sun, 11:00 PM CDT – Mon, 12:00 AM CDT") or a clock
 * change, where formatRange would show the repeated 1 AM hour as a single time. */
export function showHourEnd(iso: string): string {
  const end = new Date(iso)
  const start = new Date(end.getTime() - MS_PER_HOUR)
  const oneDay = dateOnly.format(start) === dateOnly.format(end)
  return oneDay && start.getTimezoneOffset() === end.getTimezoneOffset()
    ? dayStamp.formatRange(start, end)
    : `${dayStamp.format(start)}\u2009–\u2009${dayStamp.format(end)}`
}

/** The browser's time-zone abbreviation at that moment, e.g. "CDT". */
export function timeZoneLabel(date: Date): string {
  return clockStamp.formatToParts(date).find(part => part.type === 'timeZoneName')?.value ?? ''
}
