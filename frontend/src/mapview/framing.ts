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

/** How far an open card must move on screen to sit inside `area` and 12 px clear of each obstacle (the
 *  zoom buttons), the shortest way. MapLibre only flips a card
 *  to the side of its dot with more room, so on a small map it can still hang over an edge. A move off one
 *  obstacle must keep the card inside the area and off every other obstacle; when none can, the card stays
 *  where it is and draws over the obstacle (styles/map.css: .cp-popup). */
export function cardNudge(card: Rect, area: Rect | null, obstacles: Rect[]): { x: number; y: number } {
  let x = area ? clampSpan(card.left, card.right, area.left, area.right) : 0
  let y = area ? clampSpan(card.top, card.bottom, area.top, area.bottom) : 0
  for (const o of obstacles) {
    const p = shifted(card, x, y)
    if (!overlaps(p, o)) continue
    const moves = [
      { x: o.right + EDGE_GAP - p.left, y: 0 },
      { x: o.left - EDGE_GAP - p.right, y: 0 },
      { x: 0, y: o.bottom + EDGE_GAP - p.top },
      { x: 0, y: o.top - EDGE_GAP - p.bottom },
    ].filter(move => {
      const q = shifted(p, move.x, move.y)
      return (!area || isWithin(q, area)) && obstacles.every(other => !overlaps(q, other))
    })
    if (moves.length === 0) continue
    const best = moves.reduce((a, b) => (Math.abs(b.x + b.y) < Math.abs(a.x + a.y) ? b : a))
    x += best.x
    y += best.y
  }
  return { x, y }
}

/** Whether a card comes within 12 px of an obstacle (one with no width, such as a hidden one, never counts). */
function overlaps(card: Rect, o: Rect): boolean {
  return (
    o.right > o.left &&
    card.left < o.right + EDGE_GAP &&
    card.right > o.left - EDGE_GAP &&
    card.top < o.bottom + EDGE_GAP &&
    card.bottom > o.top - EDGE_GAP
  )
}

/** The move that brings [start, end] inside [min, max]; a span too long for it lines up with min (the
 *  card's title and close button). */
function clampSpan(start: number, end: number, min: number, max: number): number {
  if (end - start > max - min || start < min) return min - start
  return end > max ? max - end : 0
}

function shifted(box: Rect, x: number, y: number): Rect {
  return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y }
}

function isWithin(box: Rect, area: Rect): boolean {
  return box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom
}
