import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { BUSY_TEXT } from './ui/ProgressNotice'
import { makeGrid, makePlan, makeRoute } from './testing/samples'

vi.mock('./mapview/TripMap', () => ({ TripMap: () => <div data-testid="map" /> })) // jsdom has no WebGL
vi.mock('./services/alerts', () => ({ requestAlerts: () => Promise.resolve({ meets: [], others: 0 }) }))
vi.mock('./services/placeSearch', () => ({ searchPlaces: () => Promise.resolve([]) })) // only plan requests reach fetch

function answer(status: number, body: unknown) {
  const fakeFetch = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fakeFetch)
  return fakeFetch
}

function enterTrip() {
  fireEvent.change(screen.getByLabelText('From'), { target: { value: ' Dallas, TX ' } })
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'Denver, CO' } })
  fireEvent.change(screen.getByLabelText('Load weight'), { target: { value: '35,000' } })
}

const submitButton = () => screen.getByRole('button', { name: /Plan routes|Planning/ })

/** Fetch answers given one at a time by the test, to act while a request is in flight. */
function heldFetch() {
  const pending: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => pending.push(resolve))))
  return async (status: number, body: unknown) => {
    const resolve = pending.shift()!
    await act(async () => resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })))
  }
}

const MISSING_PLACE = 'Couldn\'t find "qwxzzy". Try adding a state or country.'
const PAIR_OF_ROUTES = () => makePlan([makeRoute('B', { rank: 1, average: 0.03 }), makeRoute('A', { rank: 2, average: 0.1 })])

/** Plans once, then reopens the form and asks for a trip from "qwxzzy", leaving the request open. */
async function planAgainAfterUnknownPlace(reply: (status: number, body: unknown) => Promise<void>) {
  render(<App />)
  enterTrip()
  fireEvent.click(submitButton())
  await reply(200, PAIR_OF_ROUTES())
  fireEvent.click(screen.getByRole('button', { name: 'Change trip' }))
  fireEvent.change(screen.getByLabelText('From'), { target: { value: 'qwxzzy' } })
  fireEvent.click(submitButton())
}

afterEach(() => vi.unstubAllGlobals())

