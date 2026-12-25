/** Where an open checkpoint card may sit: inside the visible map and clear of what floats over it. */

const EDGE_GAP = 12 // px between a card and an edge or obstacle
const LIST_RESERVE = 40 // px a card listing several checkpoints leaves for its tip, its offset and its dot
const LIST_MIN_HEIGHT = 240 // px: about one checkpoint's section, the least such a card is cut to

export interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

export interface ScreenPoint {
  x: number
  y: number
}

/** The part of the map a card can use, in window coordinates: the map's box within the window, 12 px in
 *  from its edges and above the attribution. null before the map has a size (as in tests). */
export function clearArea(container: HTMLElement): Rect | null {
  const map = container.getBoundingClientRect()
  if (map.width === 0 || map.height === 0) return null
  const attribution = container.querySelector('.maplibregl-ctrl-bottom-right')?.getBoundingClientRect()
  const floor = attribution && attribution.height > 0 ? attribution.top : map.bottom
  return {
    left: Math.max(map.left, 0) + EDGE_GAP,
    right: Math.min(map.right, window.innerWidth) - EDGE_GAP,
    top: Math.max(map.top, 0) + EDGE_GAP,
    bottom: Math.min(map.bottom, floor, window.innerHeight) - EDGE_GAP,
  }
}

/** How tall a card listing several checkpoints may grow before it scrolls: the area's height, less room
 *  for its tip and its dot, so the dot stays in view too; but never less than about one checkpoint's
 *  section (on a phone the map can be mostly scrolled away), and then cardNudge lines up its top. null
 *  before the map has a size. */
export function listMaxHeight(area: Rect | null): number | null {
  return area ? Math.max(area.bottom - area.top - LIST_RESERVE, LIST_MIN_HEIGHT) : null
}

const SIDES = ['left', 'right', 'bottom-left', 'bottom-right', 'top-left', 'top-right', 'bottom', 'top'] as const
export type CardSide = (typeof SIDES)[number]
const BESIDE = 22 // px from a dot to its card's edge: the offset and the tip
const CORNER = 8 // px sideways, for a card that hangs from its corner
const COVERS = 2 // px of moving the map that keeping one checkpoint uncovered is worth
const BLOCKS = 400 // the same for keeping clear of the map's buttons

/** Which part of the card to pin to its dot, as MapLibre names it ('left': the card is right of the dot): the
 * one that moves the map least and covers the fewest checkpoints. MapLibre's own choice looks only for room
 * above and below, and throws a tall card's dot across the map. */
export function cardSide(dot: ScreenPoint, size: { width: number; height: number }, area: Rect, obstacles: Rect[], checkpoints: ScreenPoint[]): CardSide {
  const cost = (side: CardSide) => {
    const corner = side.includes('-')
    const gapX = corner ? CORNER : BESIDE
    const left = side.endsWith('left') ? dot.x + gapX : side.endsWith('right') ? dot.x - gapX - size.width : dot.x - size.width / 2
    const top = side.startsWith('top') ? dot.y + BESIDE : side.startsWith('bottom') ? dot.y - BESIDE - size.height : dot.y - size.height / 2
    const card = { left, right: left + size.width, top, bottom: top + size.height }
    const { x, y } = cardNudge(card, area, obstacles)
    const covered = checkpoints.filter(p => p.x > card.left && p.x < card.right && p.y > card.top && p.y < card.bottom).length
    return Math.hypot(x, y) + COVERS * covered + (obstacles.some(o => overlaps(shifted(card, x, y), o)) ? BLOCKS : 0)
  }
  return SIDES.map(side => ({ side, cost: cost(side) })).reduce((best, next) => (next.cost < best.cost ? next : best)).side
}

