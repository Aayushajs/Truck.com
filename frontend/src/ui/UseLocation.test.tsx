import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCATION_MESSAGES, LocationError, requestCurrentPlace } from '../services/location'
import { UseLocation } from './UseLocation'

vi.mock('../services/location', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/location')>()),
  requestCurrentPlace: vi.fn(),
}))
const locate = vi.mocked(requestCurrentPlace)
const PLACE = 'Bannock Street, Denver, CO 80204'

function LocationHost() {
  const [value, setValue] = useState('')
  return (
    <>
      <input aria-label="From" value={value} onChange={event => setValue(event.target.value)} />
      <UseLocation value={value} onFound={setValue} />
    </>
  )
}

/** A search the test ends itself, with a place or an error. */
function pending() {
  let found!: (place: string) => void
  let failed!: (error: Error) => void
  locate.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      found = resolve
      failed = reject
    }),
  )
  return { find: (place: string) => act(async () => found(place)), fail: (error: Error) => act(async () => failed(error)) }
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'From' })
const type = (text: string) => fireEvent.change(field(), { target: { value: text } })
const button = () => screen.getByRole('button')
const note = () => screen.getByRole('status').textContent

beforeEach(() => locate.mockReset())

describe('use my location', () => {
  it('fills the field and says where the text came from, until it is edited', async () => {
    const search = pending()
    render(<LocationHost />)
    fireEvent.click(button())
    await search.find(PLACE)
    expect(field().value).toBe(PLACE)
    expect(note()).toMatch(/^Your location\./)
    type('Bannock Street, Denver')
    expect(note()).toBe('')
  })

  it('is busy while it looks, and looks only once', async () => {
    const search = pending()
    render(<LocationHost />)
    expect(button().textContent).toBe('Use my location')
    expect(button().getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(button())
    expect(button().textContent).toBe('Finding you…')
    expect(button().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button())
    expect(locate).toHaveBeenCalledTimes(1)
    await search.find(PLACE)
    expect(button().textContent).toBe('Use my location')
    expect(button().getAttribute('aria-disabled')).toBeNull()
  })

  it('says when access is denied, until a place is typed instead', async () => {
    const search = pending()
    render(<LocationHost />)
    fireEvent.click(button())
    await search.fail(new LocationError(LOCATION_MESSAGES.denied))
    expect(note()).toBe(LOCATION_MESSAGES.denied)
    expect(field().value).toBe('')
    expect(button().textContent).toBe('Use my location') // can be tried again
    type('Denver, CO')
    expect(note()).toBe('')
  })

  it('has words for a failure it does not know', async () => {
    const search = pending()
    render(<LocationHost />)
    fireEvent.click(button())
    await search.fail(new Error('boom'))
    expect(note()).toBe(LOCATION_MESSAGES.unavailable)
  })

  it('keeps what was typed while it was looking', async () => {
    const search = pending()
    render(<LocationHost />)
    fireEvent.click(button())
    type('Dallas, TX')
    await search.find(PLACE)
    expect(field().value).toBe('Dallas, TX')
    expect(note()).toBe('')
    expect(button().textContent).toBe('Use my location')
  })

  it('leaves the form alone once it has been folded away', async () => {
    const search = pending()
    const onFound = vi.fn()
    const view = render(<UseLocation value="" onFound={onFound} />)
    fireEvent.click(button())
    view.unmount()
    await search.find(PLACE)
    expect(onFound).not.toHaveBeenCalled()
  })
})
