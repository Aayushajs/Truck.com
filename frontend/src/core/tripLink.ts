/** The trip form in a link, after the #: the browser keeps that part to itself, so the places never reach
 * a server's log. */

import type { SpacingMiles, TripPlan } from '../services/contracts'
import { type TripInputs, SPACING_CHOICES } from './tripInput'
import { toLocalInput } from './clock'

export function tripLink(plan: TripPlan, page: string): string {
  const trip = new URLSearchParams({
    from: plan.origin.name,
    to: plan.destination.name,
    leave: plan.departure,
    load: String(plan.load_lb),
    every: String(plan.interval_miles),
  })
  return `${page.split('#')[0]}#${trip}`
}

/** The form's values in a link's hash; only what it holds and what makes sense. A departure that has passed
 * is left out, so the form starts at the next hour. */
export function tripFromHash(hash: string, now: Date): Partial<TripInputs> {
  const trip = new URLSearchParams(hash.replace(/^#/, ''))
  const values: Partial<TripInputs> = {}
  const text = (key: string) => trip.get(key)?.trim().slice(0, 200) || undefined
  const [from, to, load] = [text('from'), text('to'), text('load')]
  if (from) values.origin = from
  if (to) values.destination = to
  if (load && /^\d+(\.\d+)?$/.test(load)) values.load = load
  const leave = new Date(trip.get('leave') ?? NaN)
  if (leave.getTime() > now.getTime()) values.departure = toLocalInput(leave)
  const every = Number(trip.get('every')) as SpacingMiles
  if (SPACING_CHOICES.includes(every)) values.interval = every
  return values
}
