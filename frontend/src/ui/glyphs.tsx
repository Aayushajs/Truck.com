/** Route plates, risk marks and the truck. Each is decorative: the text beside it says the same thing. */

import type { RiskLevel } from '../services/contracts'
import type { TruckModel } from '../core/truckModel'

/** A route's letter, as on the map's plates. */
export function RouteBadge({ letter, recommended }: { letter: string; recommended: boolean }) {
  return (
    <span className={`plate${recommended ? ' plate-rec' : ''}`} aria-hidden="true">
      {letter}
    </span>
  )
}

/** A level's colour in the shape its checkpoints have on the map. */
export function RiskDot({ level }: { level: RiskLevel }) {
  return <span className={`dot dot-${level ?? 'none'}`} aria-hidden="true" />
}

/** One of the truck drawings (core/truckModel.ts) in the current text colour: the waiting animation and the map key. */
export function TruckGlyph({ shape, className }: { shape: TruckModel; className: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${shape.width} ${shape.height}`} aria-hidden="true">
      {shape.parts.map(part => (
        <path key={part.d} d={part.d} fill={part.paint === 'body' ? 'currentColor' : '#fff'} opacity={part.opacity} />
      ))}
    </svg>
  )
}
