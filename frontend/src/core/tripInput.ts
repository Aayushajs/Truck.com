/** The trip form: its values, the checks the server also makes, and the request it sends. */

import type { InputErrors, SpacingMiles, TripQuery } from '../services/contracts'
import { departureIssue, fromLocalInput, toServerDeparture } from './clock'

export const LOAD_LIMIT_LB = 200_000
export const SPACING_CHOICES: SpacingMiles[] = [10, 25, 50]

export interface TripInputs {
  origin: string
  destination: string
  departure: string // <input type="datetime-local"> value, local time
  load: string // as typed; "35,000" is accepted
  interval: SpacingMiles
}

/** The load as a number, or null if it isn't one. */
export function readLoad(text: string): number | null {
  const cleaned = text.replace(/[\s,]/g, '')
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(cleaned)) return null
  return Number(cleaned)
}

/** What is wrong with each field; empty when the form can be sent. */
export function checkInputs(values: TripInputs, now: Date): InputErrors {
  const errors: InputErrors = {}
  const origin = placeIssue(values.origin, 'Enter where the trip starts.')
  const destination = placeIssue(values.destination, 'Enter where the trip ends.')
  const departure = departureIssue(values.departure, now)
  const load = loadIssue(values.load)
  if (origin) errors.origin = origin
  if (destination) errors.destination = destination
  if (departure) errors.departure = departure
  if (load) errors.load_lb = load
  return errors
}

/** The API request for values that passed validate(). */
export function toTripQuery(values: TripInputs): TripQuery {
  const departure = fromLocalInput(values.departure)
  const load = readLoad(values.load)
  if (departure === null || load === null) throw new Error('validate the form first')
  return {
    origin: values.origin.trim(),
    destination: values.destination.trim(),
    departure: toServerDeparture(departure),
    load_lb: load,
    interval_miles: values.interval,
  }
}

function placeIssue(value: string, missing: string): string | null {
  const text = value.trim()
  if (text.length === 0) return missing
  if (text.length < 2) return 'Enter at least 2 characters.'
  if (text.length > 200) return 'Enter at most 200 characters.'
  return null
}

function loadIssue(value: string): string | null {
  if (value.trim().startsWith('-')) return "The load weight can't be negative."
  const load = readLoad(value)
  if (load === null) return 'Enter the load weight in pounds.'
  if (load > LOAD_LIMIT_LB) return `The load weight must be at most ${LOAD_LIMIT_LB.toLocaleString('en-US')} lb.`
  return null
}
