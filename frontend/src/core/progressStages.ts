import type { TripQuery } from '../services/contracts'
import { showPounds } from './display'

/** What the server does with a plan request, in order, for the Plan routes button. The answer comes
 * back in one piece, so the page can't see which step is running: the steps advance on a timer
 * (STAGE_MS in ui/ProgressNotice.tsx) and stop at the last one rather than looping. */
export function progressStages(request: Pick<TripQuery, 'interval_miles' | 'load_lb'>): string[] {
  // Each fits the 14em label slot on the button (styles/form.css: .button-step), so none is cut off, even on a
  // 320 px phone. The widest, "Scoring risk for 200,000 lb…", is 219 px.
  return [
    'Looking up your places…',
    'Asking TomTom for routes…',
    'Finding up to 3 routes…',
    `Checkpoints every ${request.interval_miles} mi…`,
    'Forecasts at each ETA…',
    `Scoring risk for ${showPounds(request.load_lb)}…`,
    'Ranking the routes…',
  ]
}
