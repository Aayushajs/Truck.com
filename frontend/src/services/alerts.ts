/** Official warnings from the US National Weather Service, asked for by the browser itself: the service is
 * public, needs no key and answers other sites' pages. It covers the United States only. */

import type { RouteCheckpoint } from './contracts'

const URL_AT = 'https://api.weather.gov/alerts/active?status=actual&message_type=alert,update&point='
const POINTS = 12 // asked about at most, spread evenly over the drive
const ALERTS_WAIT_MS = 12_000

export interface Alert {
  id: string
  event: string // "High Wind Warning"
  severity: string
  area: string
  headline: string
  instruction: string
  starts: number
  ends: number
  checkpoint: number // the first checkpoint asked about that it covers
}

export interface AlertReport {
  meets: Alert[] // in force when the truck passes
  others: number // over before the truck gets there, or not begun
}

interface Feature {
  properties: Record<'id' | 'event' | 'severity' | 'areaDesc', string> &
    Record<'headline' | 'instruction' | 'onset' | 'ends' | 'expires', string | null> & { effective: string }
}

/** The checkpoints to ask about: the first, the last and evenly between. */
export function samplePoints(count: number, most = POINTS): number[] {
  const n = Math.min(count, most)
  return n < 2 ? [0].slice(0, count) : [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (count - 1)) / (n - 1))))]
}

/** The warnings along a route. Rejects only when not one place could be asked about. */
export async function requestAlerts(checkpoints: RouteCheckpoint[], signal: AbortSignal): Promise<AlertReport> {
  const asked = samplePoints(checkpoints.length)
  const answers = await Promise.allSettled(
    asked.map(async index => {
      const { lat, lon } = checkpoints[index]
      const response = await fetch(`${URL_AT}${lat.toFixed(4)},${lon.toFixed(4)}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(ALERTS_WAIT_MS)]),
        headers: { Accept: 'application/geo+json' },
      })
      if (!response.ok) throw new Error(`weather.gov answered ${response.status}`)
      return { index, features: ((await response.json()) as { features: Feature[] }).features }
    }),
  )
  const found = answers.flatMap(answer => (answer.status === 'fulfilled' ? [answer.value] : []))
  if (found.length === 0) throw new Error('No answer from weather.gov')
  const meets = new Map<string, Alert>()
  const seen = new Set<string>()
  for (const { index, features } of found) {
    const eta = Date.parse(checkpoints[index].eta)
    for (const { properties: p } of features) {
      seen.add(p.id)
      const starts = Date.parse(p.onset ?? p.effective)
      const ends = Date.parse(p.ends ?? p.expires ?? '') || Infinity
      if (eta < starts || eta > ends || meets.has(p.id)) continue
      meets.set(p.id, { id: p.id, event: p.event, severity: p.severity, area: p.areaDesc, headline: p.headline ?? '', instruction: p.instruction ?? '', starts, ends, checkpoint: index })
    }
  }
  return { meets: [...meets.values()], others: seen.size - meets.size }
}
