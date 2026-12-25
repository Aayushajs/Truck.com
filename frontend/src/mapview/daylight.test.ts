import { describe, expect, it } from 'vitest'
import { lookAt, sunAt, lightAt } from './daylight'

const DENVER: [number, number] = [-104.99, 39.74]

describe('daylight', () => {
  it('puts the sun where it stands', () => {
    // Denver at local solar noon on the June and December solstices: 90 - latitude, more or less the axis.
    const june = sunAt(Date.UTC(2026, 5, 21, 19, 2), DENVER)
    expect(june.altitude).toBeCloseTo(73.7, 0)
    expect(Math.abs(june.azimuth - 180)).toBeLessThan(3)
    expect(sunAt(Date.UTC(2026, 11, 21, 18, 58), DENVER).altitude).toBeCloseTo(26.8, 0)
    expect(sunAt(Date.UTC(2026, 5, 21, 7), DENVER).altitude).toBeLessThan(-20) // 1 AM
    const morning = sunAt(Date.UTC(2026, 5, 21, 14), DENVER) // 8 AM
    expect(morning.azimuth).toBeGreaterThan(60)
    expect(morning.azimuth).toBeLessThan(110) // in the east
  })

  it('dims the land and lights the cities as the sun goes down, and only then', () => {
    expect(lookAt(60)).toMatchObject({ bright: 1, lights: 0 })
    expect(lookAt(-40).lights).toBeGreaterThan(0)
    const evening = [20, 5, 0, -6, -20].map(altitude => lookAt(altitude).bright)
    expect(evening).toEqual([...evening].sort((a, b) => b - a))
    expect(evening.at(-1)).toBeGreaterThan(0.6) // still a map to read
  })
})

it('is told in a word for the page, whose clock may be another zone’s', () => {
  const denver: [number, number] = [-104.99, 39.74]
  expect(lightAt(Date.parse('2026-12-25T19:00:00Z'), denver)).toBe('Day') // noon there
  expect(lightAt(Date.parse('2026-12-26T00:00:00Z'), denver)).toBe('Twilight') // 5 PM, sunset was at 4:41
  expect(lightAt(Date.parse('2026-12-26T06:00:00Z'), denver)).toBe('Night')
})
