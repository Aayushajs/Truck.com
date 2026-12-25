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

