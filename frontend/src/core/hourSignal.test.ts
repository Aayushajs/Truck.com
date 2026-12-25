import { describe, expect, it, vi } from 'vitest'
import { makeHourSignal } from './hourSignal'

describe('slider hour store', () => {
  it('starts at departure and tells its subscribers about each new hour', () => {
    const store = makeHourSignal()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    expect(store.get()).toBe(0)
    store.set(7)
    store.set(7) // the same hour again: nothing to tell
    expect(store.get()).toBe(7)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    store.set(8)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('tells how long a playing forecast takes to the hour, and nothing for an hour the user picks', () => {
    const store = makeHourSignal()
    const paces: number[] = []
    store.subscribe(() => paces.push(store.pace())) // the pace is there when the map hears of the hour
    expect(store.pace()).toBe(0)
    store.set(1, 400)
    store.set(2, 1_600)
    store.set(12)
    expect(paces).toEqual([400, 1_600, 0])
  })
})
