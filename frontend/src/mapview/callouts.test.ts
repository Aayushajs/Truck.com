import { describe, expect, it } from 'vitest'
import { makeCheckpoint, makeRoute } from '../testing/samples'
import { showDayTime, showHourEnd } from '../core/clock'
import { buildCheckpointCard, buildCheckpointPopup, buildCheckpointTooltip, loadRuleText, missingText, cardHeading } from './callouts'

describe('checkpoint popup', () => {
  const b = makeRoute('B', { rank: 1, levels: [0, 3, 1] })

  it('names the start and the destination', () => {
    expect([0, 1, 2].map(i => cardHeading(b, i))).toEqual([
      'Route B, start (mile 0.0)',
      'Route B, mile 25.0',
      'Route B, destination (mile 50.0)',
    ])
  })

  it('labels a checkpoint with its ETA and risk, out of screen readers’ way', () => {
    const late = makeRoute('B', { rank: 1, levels: [0, 3, 1] })
    // Its own times, so the label can be seen to show the ETA and not another time on the card.
    late.checkpoints[1] = { ...late.checkpoints[1], eta: '2026-10-25T15:20:00Z', forecast_time: '2026-10-25T15:00:00Z', totals_time: '2026-10-25T16:00:00Z' }
    const tip = buildCheckpointTooltip(late, 1)
    expect(tip.querySelector('.cp-tip-title')?.textContent).toBe('Route B, mile 25.0')
    expect(tip.textContent).toContain(`ETA ${showDayTime('2026-10-25T15:20:00Z')}`)
    expect(tip.querySelector('.pill-level')?.textContent).toBe('Severe')
    expect(tip.getAttribute('aria-hidden')).toBe('true')
  })

  it('says when the truck gets there and which forecast hours its weather comes from', () => {
    const late = makeRoute('A', { rank: 1, levels: [0] })
    late.checkpoints[0] = makeCheckpoint({
      eta: '2026-10-25T14:20:00Z',
      forecast_time: '2026-10-25T14:00:00Z', // the hour nearest the ETA
      totals_time: '2026-10-25T15:00:00Z', // the hour the ETA falls in ends then
    })
    const card = buildCheckpointPopup(late, 0)
    const rows = [...card.querySelectorAll('.cp-times dt')].map(dt => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(rows).toEqual([
      ['ETA', showDayTime('2026-10-25T14:20:00Z')],
      ['Wind at', showDayTime('2026-10-25T14:00:00Z')],
      ['Rain, snow', showHourEnd('2026-10-25T15:00:00Z')],
    ])
  })

  it('says which load rule raised the wind level', () => {
    expect(loadRuleText(makeCheckpoint({ load_rule_applied: true, wind_level: 3 }))).toBe(
      'Raised from High to Severe by the load rule: wind of 35 up to 45 mph with a load over 40,000 lb.',
    )
    expect(loadRuleText(makeCheckpoint({ load_rule_applied: true, wind_level: 4 }))).toBe(
      'Raised from Severe to No Travel by the load rule: wind of 45 up to 55 mph with a load over 30,000 lb.',
    )
    expect(loadRuleText(makeCheckpoint({ load_rule_applied: false, wind_level: 4 }))).toBeNull()
  })

  it('explains a No data risk', () => {
    const none = { level: null, wind_mph: null, rain_in_hr: null, snow_in_hr: null } as const
    expect(missingText(makeCheckpoint(none))).toBe('No forecast for this place and hour.')
    expect(missingText(makeCheckpoint({ ...none, wind_mph: 12 }))).toBe('Part of the forecast is missing, so the risk is unknown.')
    expect(missingText(makeCheckpoint())).toBeNull()
  })

