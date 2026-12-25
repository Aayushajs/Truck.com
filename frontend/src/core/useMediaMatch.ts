import { useCallback, useSyncExternalStore } from 'react'

/** Whether a CSS media query matches, kept up to date. */
export function useMediaMatch(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

/** Wide enough for the map to stand beside the page (styles/layout.css has the same query). */
export const SIDE_BY_SIDE = '(min-width: 960px) and (min-height: 560px)'
export const CALM_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export function wantsCalmMotion(): boolean {
  return window.matchMedia(CALM_MOTION_QUERY).matches
}
