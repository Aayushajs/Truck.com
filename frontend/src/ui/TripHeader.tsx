import type { TripPlan } from '../services/contracts'
import { showPounds } from '../core/display'
import { showDateTime } from '../core/clock'

/** The planned trip, with a button that reopens the form. */
export function TripHeader({ plan, formOpen, onToggle }: { plan: TripPlan; formOpen: boolean; onToggle: () => void }) {
  return (
    <div className="trip">
      <p className="trip-places">
        {plan.origin.name} <span className="trip-to">to</span> {plan.destination.name}
      </p>
      <button type="button" className="button-secondary trip-change" aria-expanded={formOpen} aria-controls="trip-form" onClick={onToggle}>
        Change trip
      </button>
      <p className="trip-facts">
        <span>Leaves {showDateTime(plan.departure)}</span>
        <span>{showPounds(plan.load_lb)}</span>
        <span>Weather every {plan.interval_miles} mi</span>
      </p>
    </div>
  )
}
