import { describe, expect, it } from 'vitest'
import {
  showAverageRisk,
  showTableMiles,
  showDuration,
  showPounds,
  showRate,
  showRiskMiles,
  showMiles,
  showWind,
  levelLabel,
} from './display'

describe('formatting', () => {
  it('names risk levels, with No data for missing ones', () => {
    expect([0, 1, 2, 3, 4, null].map(level => levelLabel(level as never))).toEqual([
      'Low',
      'Moderate',
      'High',
      'Severe',
      'No Travel',
      'No data',
    ])
  })

  it('formats distances, durations and weights', () => {
    expect(showDuration(46_380)).toBe('12 h 53 min')
    expect(showDuration(2_700)).toBe('45 min')
    expect(showDuration(183_960)).toBe('51 h 6 min')
    expect(showPounds(35000)).toBe('35,000 lb')
    expect(showMiles(3018.6)).toBe('3,019 mi')
  })

  it('shows board values as the server ranks them', () => {
    expect(showRiskMiles(0)).toBe('0')
    expect(showRiskMiles(25)).toBe('25.0')
    expect(showRiskMiles(1234.5)).toBe('1,234.5')
    expect(showAverageRisk(0.1)).toBe('0.10')
    expect(showTableMiles(999.9)).toBe('999.9')
    expect(showTableMiles(1234.5)).toBe('1,235')
    expect(showTableMiles(0)).toBe('0')
  })

  it('keeps the forecast precision near thresholds and says No data when missing', () => {
    expect(showWind(24.94)).toBe('24.9 mph')
    expect(showWind(null)).toBe('No data')
    expect(showRate(0.249)).toBe('0.249 in/hr')
    expect(showRate(0.1)).toBe('0.1 in/hr')
    expect(showRate(0)).toBe('0 in/hr')
    expect(showRate(null)).toBe('No data')
  })
})
