/** The app's truck as SVG paths: from above for the map, where it turns with the
 * road, and for the map key. */

export interface ModelPart {
  d: string
  paint: 'body' | 'light' // the truck's colour, or white
  opacity?: number
}

export interface TruckModel {
  width: number // grid units
  height: number
  parts: ModelPart[]
}

/** Seen from above, heading right (east), on a 40 x 16 grid. `trailer` is the middle of the trailer's
 * roof, where the map paints the route letter. */
export const TRUCK_FROM_ABOVE: TruckModel & { trailer: { x: number; y: number } } = {
  width: 40,
  height: 16,
  trailer: { x: 14, y: 8 },
  parts: [
    { d: 'M2.2 2h23.6a1.2 1.2 0 0 1 1.2 1.2v9.6a1.2 1.2 0 0 1-1.2 1.2H2.2A1.2 1.2 0 0 1 1 12.8V3.2A1.2 1.2 0 0 1 2.2 2z', paint: 'body' }, // trailer
    { d: 'M27 6.5h2.5v3H27z', paint: 'body' }, // coupling
    { d: 'M29.5 2.5h6.5a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-6.5z', paint: 'body' }, // cab, rounded at the front
    { d: 'M33.2 1.2h1.2v1.3h-1.2zM33.2 13.5h1.2v1.3h-1.2z', paint: 'body' }, // mirrors
    { d: 'M34 3.8h1.7v8.4H34z', paint: 'light', opacity: 0.85 }, // windscreen
  ],
}
