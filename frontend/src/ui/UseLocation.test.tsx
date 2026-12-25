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

