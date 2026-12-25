/** What the heatmap says about the corridor as a whole, hour by hour. */

import type { RiskGrid, RiskLevel } from '../services/contracts'

/** The share of the heatmap's squares at each level (0 to 1): Low to No Travel, then No data. */
export type Shares = [low: number, moderate: number, high: number, severe: number, noTravel: number, noData: number]

const SCALES = [0.1, 0.25, 0.5, 1]

export function hourShares(levels: RiskLevel[]): Shares {
  const shares: Shares = [0, 0, 0, 0, 0, 0]
  for (const level of levels) shares[level ?? 5] += 1
  return levels.length === 0 ? shares : (shares.map(count => count / levels.length) as Shares)
}

/** Every slider hour's shares. Work it out once per plan. */
export function corridorOutlook(heatmap: RiskGrid): Shares[] {
  return heatmap.levels.map(hourShares)
}

/** What the chart draws: everything that isn't Low. */
export function concern(shares: Shares): number {
  return shares.slice(1).reduce((sum, share) => sum + share, 0)
}

/** The top of the chart's scale: the smallest round share that fits the worst hour. */
export function chartScale(outlook: Shares[]): number {
  const worst = Math.max(0, ...outlook.map(concern))
  return SCALES.find(scale => worst <= scale + 1e-9) ?? 1
}

/** "0%", "<1%" or "12%", so a square or two never reads as none. */
export function formatShare(share: number): string {
  if (share === 0) return '0%'
  return share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`
}
