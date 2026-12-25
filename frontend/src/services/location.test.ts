import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCATION_MESSAGES, placeText, requestCurrentPlace } from './location'

const DENVER = { road: 'Bannock Street', city: 'Denver', state: 'Colorado', 'ISO3166-2-lvl4': 'US-CO', postcode: '80204', country_code: 'us' }

function stubPosition(answer: { coords?: { latitude: number; longitude: number }; code?: number }) {
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (found: (p: unknown) => void, failed: (e: unknown) => void) =>
        answer.coords ? found({ coords: answer.coords }) : failed({ code: answer.code, PERMISSION_DENIED: 1 }),
    },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('current location', () => {
  it('writes the address the way the place search reads it', () => {
    expect(placeText(DENVER)).toBe('Bannock Street, Denver, CO 80204')
    expect(placeText({ village: 'Lost Springs', state: 'Wyoming', 'ISO3166-2-lvl4': 'US-WY', country_code: 'us' })).toBe('Lost Springs, WY')
    expect(placeText({ city: 'Guadalajara', state: 'Jalisco', 'ISO3166-2-lvl4': 'MX-JAL', country_code: 'mx' })).toBe('Guadalajara, Jalisco')
  })

  it('refuses places the planner does not cover, or that have no name', () => {
    expect(() => placeText({ city: 'Jaipur', state: 'Rajasthan', country_code: 'in' })).toThrow(LOCATION_MESSAGES.outside)
    expect(() => placeText({})).toThrow(LOCATION_MESSAGES.unnamed)
  })

  it('asks for the name of the browser’s position', async () => {
    stubPosition({ coords: { latitude: 39.739236, longitude: -104.990251 } })
    const fakeFetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ address: DENVER })))
    vi.stubGlobal('fetch', fakeFetch)
    expect(await requestCurrentPlace()).toBe('Bannock Street, Denver, CO 80204')
    expect(fakeFetch.mock.calls[0][0]).toContain('lat=39.73924&lon=-104.99025')
  })

  it('says what went wrong', async () => {
    stubPosition({ code: 1 })
    await expect(requestCurrentPlace()).rejects.toThrow(LOCATION_MESSAGES.denied)
    stubPosition({ code: 3 })
    await expect(requestCurrentPlace()).rejects.toThrow(LOCATION_MESSAGES.unavailable)
    vi.stubGlobal('navigator', {})
    await expect(requestCurrentPlace()).rejects.toThrow(LOCATION_MESSAGES.unsupported)
    stubPosition({ coords: { latitude: 0, longitude: 0 } })
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }))
    await expect(requestCurrentPlace()).rejects.toThrow(LOCATION_MESSAGES.unnamed)
  })
})
