import { CrosshairSimpleIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { LOCATION_MESSAGES, LocationError, requestCurrentPlace } from '../services/location'

type State = { step: 'idle' | 'finding' | 'found' } | { step: 'failed'; message: string }

interface Props {
  value: string // the field it fills
  onFound: (place: string) => void
}

/** The button that fills From with where the user is, and what came of it. */
export function UseLocation({ value, onFound }: Props) {
  const [state, setState] = useState<State>({ step: 'idle' })
  const [about, setAbout] = useState<string | null>(null) // the field's text the outcome is about
  const latest = useRef({ value, onFound })
  const mounted = useRef(true)
  const finding = state.step === 'finding'

  useEffect(() => {
    latest.current = { value, onFound }
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const locate = async () => {
    if (finding) return
    const before = value
    setState({ step: 'finding' })
    try {
      const place = await requestCurrentPlace()
      if (!mounted.current) return
      if (latest.current.value !== before) {
        setState({ step: 'idle' }) // the user typed a place meanwhile: theirs stays
        return
      }
      latest.current.onFound(place)
      setAbout(place)
      setState({ step: 'found' })
    } catch (error) {
      if (!mounted.current) return
      setAbout(before)
      setState({ step: 'failed', message: error instanceof LocationError ? error.message : LOCATION_MESSAGES.unavailable })
    }
  }

  // What it says is about the text it filled in, or the field as it was: gone once that is edited.
  const outcome = state.step === 'failed' ? state.message : state.step === 'found' ? 'Your location. Edit it if it’s off.' : ''
  const note = value === about ? outcome : ''
  return (
    <>
      <button type="button" className="locate" aria-disabled={finding || undefined} onClick={locate}>
        <CrosshairSimpleIcon size={18} weight="bold" className={finding ? 'is-finding' : undefined} aria-hidden />
        {finding ? 'Finding you…' : 'Use my location'}
      </button>
      <p className="locate-note" role="status">
        {note}
      </p>
    </>
  )
}
