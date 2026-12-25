/** The heatmap slider's hour, kept outside React state: moving the slider re-renders only the slider
 * (which reads it with useSyncExternalStore) and tells the map, never the panel. */
export interface HourSignal {
  get: () => number
  /** `pace`: the ms a playing forecast takes to get there; 0 (the default) when the user moved the slider. */
  set: (hour: number, pace?: number) => void
  pace: () => number
  subscribe: (listener: () => void) => () => void
}

export function makeHourSignal(): HourSignal {
  let hour = 0
  let pace = 0
  const listeners = new Set<() => void>()
  return {
    get: () => hour,
    pace: () => pace,
    set: (next, over = 0) => {
      if (next === hour) return
      hour = next
      pace = over
      for (const listener of listeners) listener()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
