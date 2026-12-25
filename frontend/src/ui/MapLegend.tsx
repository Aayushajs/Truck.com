import { TRUCK_FROM_ABOVE } from '../core/truckModel'
import { TruckGlyph } from './glyphs'

const MILES_PER_DEGREE = 69 // of latitude

/** What the map's marks mean. `cellDeg`: the size of the heatmap's squares, or null when the plan has none. */
export function MapLegend({ cellDeg }: { cellDeg: number | null }) {
  return (
    <section className="block" aria-labelledby="key-heading">
      <h2 id="key-heading">Map key</h2>
      <ul className="key" role="list">
        <li>
          <span className="key-mark">
            <span className="dot dot-2" aria-hidden="true" />
          </span>
          Dots: risk when the truck gets there (ETA). Select a dot for details.
        </li>
        {cellDeg !== null && (
          <>
            <li>
              <span className="key-mark">
                <span className="key-square key-square-2" aria-hidden="true" />
              </span>
              <span>
                <span>Squares: risk at the slider’s hour.</span> Each is one forecast for an area about{' '}
                {Math.round(cellDeg * MILES_PER_DEGREE)} miles from north to south, so it can differ from a dot inside it. In 3D, squares above Low stand up, taller for
                worse weather.
              </span>
            </li>
            <li>
              <span className="key-mark">
                <TruckGlyph shape={TRUCK_FROM_ABOVE} className="key-truck" />
              </span>
              Each route’s truck at the slider’s hour
            </li>
          </>
        )}
        <li>
          <span className="key-mark">
            <span className="key-line key-line-spot" aria-hidden="true" />
          </span>
          Recommended or selected route
        </li>
        <li>
          <span className="key-mark">
            <span className="key-line" aria-hidden="true" />
          </span>
          Other routes
        </li>
      </ul>
    </section>
  )
}
