import type { RouteCheckpoint, RiskLevel, RouteOption } from '../services/contracts'
import { showRate, showWind, levelLabel } from '../core/display'
import { showDayTime, showHourEnd } from '../core/clock'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** The card for the checkpoints a click lists, one per route. One checkpoint gets its own card
 * (buildCheckpointPopup); several get a list of the same, each in a section of its own, with the close
 * button in the first section's head. `onClose` wires up that button. */
export function buildCheckpointCard(stops: { route: RouteOption; index: number }[], onClose?: () => void): HTMLElement {
  if (stops.length === 1) return buildCheckpointPopup(stops[0].route, stops[0].index, onClose)
  const root = createEl('div', 'cp-stack')
  root.setAttribute('role', 'list')
  stops.forEach(({ route, index }, i) => {
    const section = buildCheckpointPopup(route, index, i === 0 ? onClose : undefined)
    section.setAttribute('role', 'listitem')
    root.append(section)
  })
  return root
}

/** The details of one checkpoint, built with DOM calls (nothing from the API is parsed as HTML).
 * `onClose` wires up the card's own close button. */
export function buildCheckpointPopup(route: RouteOption, index: number, onClose?: () => void): HTMLElement {
  const checkpoint = route.checkpoints[index]
  const root = createEl('div', `cp cp-level-${checkpoint.level ?? 'none'}`)

  const head = createEl('div', 'cp-head')
  const plate = createEl('span', `plate plate-mini${route.recommended && !route.summary.unsafe ? ' plate-rec' : ''}`, route.id)
  plate.setAttribute('aria-hidden', 'true')
  head.append(plate, createEl('p', 'cp-title', cardHeading(route, index)))
  if (onClose) head.append(makeCloseButton(onClose))
  root.append(head)

  const body = createEl('div', 'cp-body')
  const overall = createEl('p', 'cp-overall')
  overall.append(levelTag(checkpoint.level), createEl('span', 'cp-overall-note', 'risk at ETA'))
  body.append(overall)

  const times = createEl('dl', 'cp-times')
  times.append(createEl('dt', '', 'ETA'), createEl('dd', '', showDayTime(checkpoint.eta)))
  // Sustained wind is a value at the hour; rain, snow and gusts are the hour's totals (assumption 7).
  times.append(createEl('dt', '', 'Wind at'), createEl('dd', '', showDayTime(checkpoint.forecast_time)))
  times.append(createEl('dt', '', 'Rain, snow'), createEl('dd', '', showHourEnd(checkpoint.totals_time)))
  body.append(times)

  const factors = createEl('table', 'cp-factors')
  const decides = (level: RiskLevel) => level !== null && level === checkpoint.level
  factors.append(factorLine('Wind', showWind(checkpoint.wind_mph), levelChip(checkpoint.wind_level), decides(checkpoint.wind_level)))
  const rule = loadRuleText(checkpoint)
  if (rule) {
    const row = createEl('tr', 'cp-rule')
    const cell = createEl('td', '', rule)
    cell.colSpan = 2
    row.append(createEl('td', ''), cell)
    factors.append(row)
  }
  const gust = checkpoint.gust_mph === null ? null : createEl('span', 'cp-unrated', 'not rated')
  factors.append(factorLine('Gusts', showWind(checkpoint.gust_mph), gust ?? levelChip(null), false))
  factors.append(factorLine('Rain', showRate(checkpoint.rain_in_hr), levelChip(checkpoint.rain_level), decides(checkpoint.rain_level)))
  factors.append(factorLine('Snow', showRate(checkpoint.snow_in_hr), levelChip(checkpoint.snow_level), decides(checkpoint.snow_level)))
  body.append(factors)

  const missing = missingText(checkpoint)
  if (missing) body.append(createEl('p', 'cp-missing', missing))
  root.append(body)
  return root
}

