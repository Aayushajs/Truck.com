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

/** The label shown while the mouse rests on a checkpoint: which one, its ETA and its risk. The card a
 * click opens says the same and more, so screen readers skip the label. */
export function buildCheckpointTooltip(route: RouteOption, index: number): HTMLElement {
  const checkpoint = route.checkpoints[index]
  const root = createEl('div', 'cp-tip-body')
  root.setAttribute('aria-hidden', 'true')
  const line = createEl('p', 'cp-tip-line')
  line.append(createEl('span', '', `ETA ${showDayTime(checkpoint.eta)}`), levelTag(checkpoint.level))
  root.append(createEl('p', 'cp-tip-title', cardHeading(route, index)), line)
  return root
}

export function cardHeading(route: RouteOption, index: number): string {
  const mile = route.checkpoints[index].mile.toFixed(1)
  if (index === 0) return `Route ${route.id}, start (mile ${mile})`
  if (index === route.checkpoints.length - 1) return `Route ${route.id}, destination (mile ${mile})`
  return `Route ${route.id}, mile ${mile}`
}

/** Which load rule raised the wind level, if one did. */
export function loadRuleText(checkpoint: RouteCheckpoint): string | null {
  if (!checkpoint.load_rule_applied) return null
  if (checkpoint.wind_level === 4) {
    return 'Raised from Severe to No Travel by the load rule: wind of 45 up to 55 mph with a load over 30,000 lb.'
  }
  if (checkpoint.wind_level === 3) {
    return 'Raised from High to Severe by the load rule: wind of 35 up to 45 mph with a load over 40,000 lb.'
  }
  return null
}

/** Why the overall risk is No data, when it is. */
export function missingText(checkpoint: RouteCheckpoint): string | null {
  if (checkpoint.level !== null) return null
  const known = [checkpoint.wind_mph, checkpoint.rain_in_hr, checkpoint.snow_in_hr].filter(value => value !== null)
  return known.length === 0 ? 'No forecast for this place and hour.' : 'Part of the forecast is missing, so the risk is unknown.'
}

function makeCloseButton(onClose: () => void): HTMLButtonElement {
  const button = createEl('button', 'cp-close')
  button.type = 'button'
  button.setAttribute('aria-label', 'Close checkpoint details')
  const icon = document.createElementNS(SVG_NS, 'svg')
  icon.setAttribute('viewBox', '0 0 16 16')
  icon.setAttribute('aria-hidden', 'true')
  const cross = document.createElementNS(SVG_NS, 'path')
  cross.setAttribute('d', 'M4 4l8 8M12 4l-8 8')
  icon.append(cross)
  button.append(icon)
  button.addEventListener('click', onClose)
  return button
}

function factorLine(name: string, value: string, level: HTMLElement, decides: boolean): HTMLTableRowElement {
  const row = createEl('tr', decides ? 'cp-decides' : '')
  const levelTd = createEl('td', 'cp-level')
  levelTd.append(level)
  row.append(createEl('th', '', name), createEl('td', 'cp-value', value), levelTd)
  return row
}

/** A level's colour swatch and name, so colour is never the only cue. */
function levelChip(level: RiskLevel): HTMLElement {
  const chip = createEl('span', 'cp-swatch')
  chip.append(createEl('span', `dot ${level === null ? 'dot-none' : `dot-${level}`}`), document.createTextNode(levelLabel(level)))
  return chip
}

function levelTag(level: RiskLevel): HTMLElement {
  return createEl('span', `pill pill-level pill-level-${level ?? 'none'}`, levelLabel(level))
}

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}
