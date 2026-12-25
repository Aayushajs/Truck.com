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

describe('app', () => {
  it('starts each plan’s heatmap at departure', async () => {
    const reply = heldFetch()
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    await reply(200, makePlan([makeRoute('A', { rank: 1 })], { heatmap: makeGrid() }))
    const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast hour' })
    fireEvent.change(slider(), { target: { value: '12' } })
    expect(slider().value).toBe('12')
    fireEvent.click(screen.getByRole('button', { name: 'Change trip' }))
    fireEvent.click(submitButton())
    await reply(200, makePlan([makeRoute('A', { rank: 1 })], { heatmap: makeGrid() }))
    expect(slider().value).toBe('0')
    expect(screen.getByText('Squares: risk at the slider’s hour.')).toBeTruthy()
    expect(screen.getByText('Each route’s truck at the slider’s hour')).toBeTruthy()
  })

  it('leaves the slider and the squares out when a plan has no heat cells', async () => {
    const reply = heldFetch()
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    await reply(200, PAIR_OF_ROUTES())
    expect(screen.queryByRole('slider')).toBeNull()
    expect(document.querySelector('.key-square')).toBeNull()
  })

  it('checks the form before sending anything', () => {
    const fakeFetch = answer(200, {})
    render(<App />)
    fireEvent.click(submitButton())
    expect(screen.getByText('Enter where the trip starts.')).toBeTruthy()
    expect(screen.getByText('Enter where the trip ends.')).toBeTruthy()
    expect(screen.getByText('Enter the load weight in pounds.')).toBeTruthy()
    expect(document.activeElement?.id).toBe('origin')
    expect(fakeFetch).not.toHaveBeenCalled()
  })

  it('clears a field’s error as soon as it is edited', () => {
    answer(200, {})
    render(<App />)
    fireEvent.click(submitButton())
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'Dallas, TX' } })
    expect(screen.queryByText('Enter where the trip starts.')).toBeNull()
    expect(screen.getByText('Enter where the trip ends.')).toBeTruthy()
  })

  it('sends the trip and shows the recommendation', async () => {
    const fakeFetch = answer(200, makePlan([makeRoute('B', { rank: 1, average: 0.03 }), makeRoute('A', { rank: 2, average: 0.1 })]))
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    const heading = await screen.findByRole('heading', { name: 'Take Route B' })
    await waitFor(() => expect(document.activeElement).toBe(heading)) // focus moves in an effect after the render
    const body = JSON.parse((fakeFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body).toMatchObject({ origin: 'Dallas, TX', destination: 'Denver, CO', load_lb: 35000, interval_miles: 25 })
    expect(body.departure).toMatch(/^\d{4}-\d\d-\d\dT\d\d:00:00[-+]\d\d:\d\d$/)
    expect(screen.getByRole('button', { name: 'Change trip' })).toBeTruthy()
    expect(screen.queryByLabelText('From')).toBeNull() // the form folds into the summary
  })

  it('details the recommended route, then the one picked from the list', async () => {
    answer(200, PAIR_OF_ROUTES())
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    expect(await screen.findByRole('heading', { name: 'Checkpoints on Route B' })).toBeTruthy()
    const routeA = screen.getByRole('button', { name: /Route A\. ?Arrives/ })
    fireEvent.click(routeA)
    expect(screen.getByRole('heading', { name: 'Checkpoints on Route A' })).toBeTruthy()
    fireEvent.click(routeA)
    expect(screen.getByRole('heading', { name: 'Checkpoints on Route B' })).toBeTruthy()
  })

  it('puts the server’s field errors under their fields', async () => {
    const message = 'Couldn\'t find "qwxzzy". Try adding a state or country.'
    answer(400, { error: message, fields: { origin: [message] } })
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.getByLabelText('From').getAttribute('aria-invalid')).toBe('true')
  })

  it('announces the wait in a status region that is always there', async () => {
    const reply = heldFetch()
    render(<App />)
    // The app's own region; the form has some too, for its place suggestions and the user's location.
    const status = screen.getAllByRole('status').find(region => !region.closest('#trip-form'))!
    expect(status.textContent).toBe('')
    enterTrip()
    fireEvent.click(submitButton())
    expect(status.textContent).toBe(BUSY_TEXT)
    await reply(200, PAIR_OF_ROUTES())
    expect(status.textContent).toBe('')
  })

  it('reopens the form for field errors even if it was folded while waiting', async () => {
    const reply = heldFetch()
    await planAgainAfterUnknownPlace(reply)
    fireEvent.click(screen.getByRole('button', { name: 'Change trip' })) // folded while busy
    await reply(400, { error: MISSING_PLACE, fields: { origin: [MISSING_PLACE] } })
    expect(screen.getByText(MISSING_PLACE)).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('From'))
    expect(screen.getByRole('button', { name: 'Change trip' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('drops a field error about a value the user has already changed', async () => {
    const reply = heldFetch()
    await planAgainAfterUnknownPlace(reply)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'Dallas, TX' } }) // fixed while waiting
    await reply(400, { error: MISSING_PLACE, fields: { origin: [MISSING_PLACE] } })
    expect(screen.queryByText(MISSING_PLACE)).toBeNull()
    expect(screen.getByLabelText('From').getAttribute('aria-invalid')).toBeNull()
  })

  it('opens a trip link with the form filled in, and plans nothing by itself', () => {
    window.location.hash = '#from=Dallas%2C+TX&to=Denver%2C+CO&load=35000&every=50'
    const fakeFetch = answer(200, {})
    render(<App />)
    window.location.hash = ''
    expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('Dallas, TX')
    expect(screen.getByLabelText<HTMLInputElement>('Load weight').value).toBe('35000')
    expect(screen.getByLabelText<HTMLInputElement>('50 mi').checked).toBe(true)
    expect(fakeFetch).not.toHaveBeenCalled()
  })

  it('waits out a rate limit before allowing another try', async () => {
    answer(503, { error: 'The weather service is busy.', retry_after_seconds: 42 })
    render(<App />)
    enterTrip()
    fireEvent.click(submitButton())
    expect(await screen.findByText('The weather service is busy.')).toBeTruthy()
    expect(screen.getByText('Try again in 42 s')).toBeTruthy()
    expect(submitButton().getAttribute('aria-disabled')).toBe('true')
  })
})
