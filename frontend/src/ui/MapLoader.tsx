import { BigRig } from './Highway'

/** Over the map while its code or its first tiles are on their way. The page doesn't wait for it: the
 * routes are drawn, and the tables work, underneath. */
export function MapLoader() {
  return (
    <div className="map-loader" aria-hidden="true">
      <div className="map-loader-road">
        <BigRig />
        <span className="highway-lane" />
      </div>
      Loading the map
    </div>
  )
}
