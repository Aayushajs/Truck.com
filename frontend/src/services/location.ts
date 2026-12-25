/** Where the user is, as text for the From field: the browser's position, named by OpenStreetMap's
 * Nominatim. Runs only when the user asks for it. The plan API takes places as text, so it stays unchanged. */

const POSITION_TIMEOUT_MS = 15_000
const NAME_TIMEOUT_MS = 8_000
const POSITION_MAX_AGE_MS = 5 * 60_000

const COVERED = new Set(['us', 'ca', 'mx']) // the countries the server looks places up in

export const LOCATION_MESSAGES = {
  unsupported: "This browser can't share your location. Type the place instead.",
  denied: 'Location access is off for this site. Allow it in the browser, or type the place.',
  unavailable: "Your location couldn't be found. Type the place instead.",
  unnamed: "Your location was found, but not its address. Type the place instead.",
  outside: 'You seem to be outside the US, Canada and Mexico, where this planner works. Type a place there.',
}

/** A location that can't be used, with what to tell the user. */
export class LocationError extends Error {}

/** The address at the user's position, e.g. "Bannock Street, Denver, CO 80204". Rejects with a LocationError. */
export async function requestCurrentPlace(): Promise<string> {
  const { latitude, longitude } = (await currentPosition()).coords
  const query = new URLSearchParams({
    format: 'jsonv2',
    lat: latitude.toFixed(5),
    lon: longitude.toFixed(5),
    zoom: '17', // streets, not house numbers
    'accept-language': 'en',
  })
  let address: unknown
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, {
      signal: AbortSignal.timeout(NAME_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    address = ((await response.json()) as { address?: unknown } | null)?.address
  } catch {
    throw new LocationError(LOCATION_MESSAGES.unnamed)
  }
  return placeText((address ?? {}) as Record<string, string | undefined>)
}

/** Nominatim's address parts in the form the place search reads best: street, town, state and ZIP code. */
export function placeText(address: Record<string, string | undefined>): string {
  const country = address.country_code
  if (country !== undefined && !COVERED.has(country)) throw new LocationError(LOCATION_MESSAGES.outside)
  const town = address.city ?? address.town ?? address.village ?? address.hamlet ?? address.municipality ?? address.county
  // "US-CO" is Colorado: two-letter codes in the US and Canada, names in Mexico, as people write them.
  const code = address['ISO3166-2-lvl4']?.split('-')[1]
  const state = country === 'mx' ? address.state : (code ?? address.state)
  if (country === undefined || town === undefined || state === undefined) throw new LocationError(LOCATION_MESSAGES.unnamed)
  return [address.road, town, [state, address.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new LocationError(LOCATION_MESSAGES.unsupported))
      return
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      error => reject(new LocationError(error.code === error.PERMISSION_DENIED ? LOCATION_MESSAGES.denied : LOCATION_MESSAGES.unavailable)),
      { timeout: POSITION_TIMEOUT_MS, maximumAge: POSITION_MAX_AGE_MS },
    )
  })
}
