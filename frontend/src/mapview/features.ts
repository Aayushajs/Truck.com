import type { FeatureCollection, LineString, MultiLineString, Point } from 'geojson'
import type { TripPlan } from '../services/contracts'
import { DOT_SIZE, DOT_GAP_SHARE, UNKNOWN_LEVEL } from './palette'
import { layoutBadges, type BadgeSide } from './badgePlacement'

export interface RouteFeatureProps {
  rid: string // the route letter
  rank: number
  rec: boolean // the recommended route
}

export interface TripFeatures {
  routes: FeatureCollection<LineString, RouteFeatureProps>
  solo: FeatureCollection<MultiLineString, { rid: string }> // stretches no other route shares
  plates: FeatureCollection<Point, { rid: string; rec: boolean; side: BadgeSide }>
  checkpoints: FeatureCollection<Point, { lvl: number; rec: boolean }>
  ends: FeatureCollection<Point, { name: string }>
  dots: DotZoomRange
  bounds: [[number, number], [number, number]]
}

/** Zooms where checkpoint dots reach their small (zA) and full (zB) size for this plan's spacing. */
export interface DotZoomRange {
  zA: number
  zB: number
}

/** Feature ids: routes, solo stretches and plates use the route's index; checkpoints this. */
export function checkpointKey(route: number, index: number): number {
  return route * 10_000 + index
}

export function checkpointFrom(id: number): { route: number; index: number } {
  return { route: Math.floor(id / 10_000), index: id % 10_000 }
}

