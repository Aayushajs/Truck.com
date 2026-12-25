/** The assignment's risk limits, as the page explains them. The server does the rating
 * (backend/weather_routing/risk/weather_risk.py); these numbers are only shown, never used to rate anything. */

import { showPounds } from './display'

export const NO_TRAVEL_LOAD_LB = 30_000
export const SEVERE_LOAD_LB = 40_000

export interface LimitRow {
  level: 0 | 1 | 2 | 3 | 4
  wind: string | null // null: no wind speed gives this level with this load
  rain: string
  snow: string
}

/** Where each level starts, for a load in pounds (null while none is entered: the base limits). */
export function limitsFor(load: number | null): LimitRow[] {
  const overNoTravel = load !== null && load > NO_TRAVEL_LOAD_LB
  const overSevere = load !== null && load > SEVERE_LOAD_LB
  return [
    { level: 0, wind: 'under 25', rain: 'under 0.10', snow: 'under 0.5' },
    { level: 1, wind: '25 and up', rain: '0.10 and up', snow: '0.5 and up' },
    { level: 2, wind: overSevere ? null : '35 and up', rain: '0.25 and up', snow: '1.0 and up' },
    { level: 3, wind: overSevere ? '35 and up' : overNoTravel ? null : '45 and up', rain: '0.50 and up', snow: '2.0 and up' },
    { level: 4, wind: overNoTravel ? '45 and up' : '55 and up', rain: 'over 1.00', snow: 'over 3.0' },
  ]
}

/** What the load does to the wind limits, in a sentence. */
export function loadEffect(load: number | null): string {
  if (load === null) {
    return `Heavier loads get stricter wind limits, starting over ${showPounds(NO_TRAVEL_LOAD_LB)}.`
  }
  const subject = `With ${showPounds(load)}`
  if (load > SEVERE_LOAD_LB) return `${subject}, wind is Severe from 35 mph and No Travel from 45 mph.`
  if (load > NO_TRAVEL_LOAD_LB) return `${subject}, wind is No Travel from 45 mph instead of 55.`
  return `${subject}, the standard wind limits apply. They get stricter over ${showPounds(NO_TRAVEL_LOAD_LB)}.`
}
