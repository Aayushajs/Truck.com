import type { ExpressionSpecification, MapLibreMap } from 'maplibre-gl'
import { TRUCK_FROM_ABOVE } from '../core/truckModel'
import { TONE, BADGE } from './palette'

const SPRITE_SCALE = 2
export const BADGE_SIDES = ['n', 's', 'e', 'w'] as const

export const ROOM = 'room'

/** A clear square: symbols drawn with it keep the base map's names off the roads and dots beneath. */
export function addRoomImage(map: MapLibreMap): void {
  map.addImage(ROOM, { width: 6, height: 6, data: new Uint8Array(6 * 6 * 4) })
}

/** Plate images, named plate-{rec|alt}-{side}: a rounded panel with a pointer toward the route.
 * "n" sits north of its point with the pointer down; the others are the same shape rotated. */
export function addBadgeSprites(map: MapLibreMap): void {
  for (const kind of ['rec', 'alt'] as const) {
    for (const side of BADGE_SIDES) {
      const image = paintBadge(kind, side)
      if (image) map.addImage(`plate-${kind}-${side}`, image, { pixelRatio: SPRITE_SCALE })
    }
  }
}

function paintBadge(kind: 'rec' | 'alt', side: (typeof BADGE_SIDES)[number]): ImageData | null {
  const { body, pointer, margin } = BADGE
  const long = body + pointer + 2 * margin // along the pointer
  const short = body + 2 * margin
  const vertical = side === 'n' || side === 's'
  const width = (vertical ? short : long) * SPRITE_SCALE
  const height = (vertical ? long : short) * SPRITE_SCALE
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null

  // Draw the "n" shape (pointer down) in CSS px, rotated about the image centre for other sides.
  context.scale(SPRITE_SCALE, SPRITE_SCALE)
  context.translate(width / SPRITE_SCALE / 2, height / SPRITE_SCALE / 2)
  context.rotate({ n: 0, s: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[side])
  context.translate(-short / 2, -long / 2)

  if (kind === 'rec') {
    badgeOutline(context, 0)
    context.lineJoin = 'round'
    context.lineWidth = 2 * BADGE.border // half of it shows outside: a white halo
    context.strokeStyle = TONE.white
    context.stroke()
    context.fillStyle = TONE.sign
    context.fill()
  } else {
    badgeOutline(context, 0)
    context.fillStyle = TONE.white
    context.fill()
    badgeOutline(context, BADGE.border / 2) // a border drawn just inside the edge
    context.lineJoin = 'round'
    context.lineWidth = BADGE.border
    context.strokeStyle = TONE.other
    context.stroke()
  }
  return context.getImageData(0, 0, width, height)
}

/** The plate outline: a rounded square with a pointer centred under it, shrunk by `inset`. */
function badgeOutline(context: CanvasRenderingContext2D, inset: number): void {
  const { body, radius, pointer, pointerBase, margin } = BADGE
  const left = margin + inset
  const top = margin + inset
  const right = margin + body - inset
  const bottom = margin + body - inset
  const r = radius - inset
  const middle = margin + body / 2
  const baseHalfWidth = pointerBase / 2 - inset
  context.beginPath()
  context.moveTo(left + r, top)
  context.arcTo(right, top, right, bottom, r)
  context.arcTo(right, bottom, left, bottom, r)
  context.lineTo(middle + baseHalfWidth, bottom)
  context.lineTo(middle, bottom + pointer - inset)
  context.lineTo(middle - baseHalfWidth, bottom)
  context.arcTo(left, bottom, left, top, r)
  context.arcTo(left, top, right, top, r)
  context.closePath()
}

const TRUCK_PX_PER_UNIT = 1.2 // CSS px per unit of the top-down truck's 40 x 16 grid: about 48 x 19 px
const TRUCK_OUTLINE_PX = 1.5 // CSS px of white round the truck, so it stands out on lines, dots and squares
const ROUTE_LETTERS = ['A', 'B', 'C'] // the API names routes A to C
const LETTER_UNITS = 10 // grid units, about 12 px
const LETTER_FAMILY = "Barlow, system-ui, sans-serif"

type TruckTone = 'ink' | 'other'

const truckSpriteId = (colour: TruckTone, west: boolean, letter: string) => `truck-${colour}-${west ? 'w' : 'e'}-${letter}`

/** The icon-image expression for a truck layer: each feature's truck by its route letter (rid) and the
 * image it is drawn from (west). */
export function truckSprite(colour: TruckTone): ExpressionSpecification {
  return ['concat', `truck-${colour}-`, ['case', ['boolean', ['get', 'west'], false], 'w', 'e'], '-', ['get', 'rid']]
}

/** Trucks seen from above, heading east and west, with each route's letter on the trailer's roof: dark for
 * the spotlighted route, grey for the others. The map turns them to the road (truckMotion.ts, truckPlacement). */
export function addTruckSprites(map: MapLibreMap): void {
  for (const colour of ['ink', 'other'] as const) {
    for (const west of [false, true]) {
      for (const letter of ROUTE_LETTERS) {
        const image = paintTruck(TONE[colour], west, letter)
        if (image) map.addImage(truckSpriteId(colour, west, letter), image, { pixelRatio: SPRITE_SCALE })
      }
    }
  }
}

/** The top-down truck (core/truckModel.ts) with a white halo, mirrored when it heads west, and the route's
 * letter in white on the trailer's roof, never mirrored. */
function paintTruck(colour: string, west: boolean, letter: string): ImageData | null {
  const { width: gridWidth, height: gridHeight, parts, trailer } = TRUCK_FROM_ABOVE
  const width = Math.ceil((gridWidth * TRUCK_PX_PER_UNIT + 2 * TRUCK_OUTLINE_PX) * SPRITE_SCALE)
  const height = Math.ceil((gridHeight * TRUCK_PX_PER_UNIT + 2 * TRUCK_OUTLINE_PX) * SPRITE_SCALE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.scale(SPRITE_SCALE, SPRITE_SCALE)
  context.translate(TRUCK_OUTLINE_PX, TRUCK_OUTLINE_PX)
  context.scale(TRUCK_PX_PER_UNIT, TRUCK_PX_PER_UNIT) // grid units from here on

  context.save()
  if (west) {
    context.translate(gridWidth, 0)
    context.scale(-1, 1)
  }
  const paths = parts.map(part => ({ ...part, path: new Path2D(part.d) }))
  context.lineJoin = 'round'
  context.lineWidth = (2 * TRUCK_OUTLINE_PX) / TRUCK_PX_PER_UNIT // half of it shows outside the shape
  context.strokeStyle = TONE.white
  for (const part of paths) if (part.paint === 'body') context.stroke(part.path)
  for (const part of paths) {
    context.globalAlpha = part.opacity ?? 1
    context.fillStyle = part.paint === 'body' ? colour : TONE.white
    context.fill(part.path)
  }
  context.restore() // also back to full opacity

  context.fillStyle = TONE.white
  context.font = `700 ${LETTER_UNITS}px ${LETTER_FAMILY}`
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  const capUnits = 0.7 * LETTER_UNITS
  context.fillText(letter, west ? gridWidth - trailer.x : trailer.x, trailer.y + capUnits / 2)
  return context.getImageData(0, 0, width, height)
}

export const STRIPES = 'hatch-nodata'
const STRIPE_TILE_PX = 10 // CSS px

/** No data heat cells: one 45° line per 10 px tile, plus its two corner pieces so the tiles join. */
export function addStripeSprite(map: MapLibreMap): void {
  const size = STRIPE_TILE_PX * SPRITE_SCALE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return
  context.strokeStyle = 'rgba(214, 228, 236, 0.6)'
  context.lineWidth = 2 // device px
  for (const shift of [-size, 0, size]) {
    context.beginPath()
    context.moveTo(shift, size)
    context.lineTo(shift + size, 0)
    context.stroke()
  }
  map.addImage(STRIPES, context.getImageData(0, 0, size, size), { pixelRatio: SPRITE_SCALE })
}
