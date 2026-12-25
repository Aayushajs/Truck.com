import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { TripPlanError, SERVICE_DOWN, fetchTripPlan } from '../services/planApi'
import type { InputErrors, InputName, TripPlan } from '../services/contracts'
import { type TripInputs, toTripQuery, checkInputs } from './tripInput'
import { progressStages } from './progressStages'
import { initialDeparture, toLocalInput } from './clock'
import { tripFromHash, tripLink } from './tripLink'

export const SLOW_AT_MS = 25_000
const COUNTDOWN_LIMIT_S = 120 // longer waits get the message only

const INPUT_FOR: Record<keyof TripInputs, InputName> = {
  origin: 'origin',
  destination: 'destination',
  departure: 'departure',
  load: 'load_lb',
  interval: 'interval_miles',
}
const KEY_FOR = Object.fromEntries(Object.entries(INPUT_FOR).map(([key, field]) => [field, key])) as Record<
  InputName,
  keyof TripInputs
>

export interface PlanFailure {
  message: string
  retryAt: number | null
}

/** Where focus belongs after an answer, or after the form is opened. */
export type FocusTarget = 'errors' | 'answer' | 'origin'

/** The trip form and the plan request behind it: values, field errors, the wait, and the latest plan.
 * `onFocus` is called once what it names has rendered; `onPlan` as each new plan arrives. */
export function usePlanner({ onFocus, onPlan }: { onFocus: (target: FocusTarget) => void; onPlan: () => void }) {
  const [values, setValues] = useState<TripInputs>(() => ({
    origin: '',
    destination: '',
    departure: initialDeparture(new Date()),
    load: '',
    interval: 25,
    ...tripFromHash(window.location.hash, new Date()), // opened from a trip link
  }))
  const [errors, setErrors] = useState<InputErrors>({})
  const [failure, setFailure] = useState<PlanFailure | null>(null)
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null)
  const [busySince, setBusySince] = useState<number | null>(null)
  const [slow, setSlow] = useState(false) // the plan has taken over 25 s
  const [retryReady, setRetryReady] = useState(false) // a rate-limit wait just ended
  const [steps, setSteps] = useState<string[]>([]) // what the Plan routes button says while busy
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [planCount, setPlanCount] = useState(0) // remounts the results, so each new plan starts afresh
  const [formOpen, setFormOpen] = useState(false)
  const focusNext = useRef<FocusTarget | null>(null)
  const currentInputs = useRef(values) // for answers that arrive after the user edited the form
  const blocked = blockedUntil !== null

  useEffect(() => {
    if (blockedUntil === null) return
    const timer = window.setTimeout(() => {
      setBlockedUntil(null)
      setRetryReady(true)
    }, Math.max(0, blockedUntil - Date.now()))
    return () => window.clearTimeout(timer)
  }, [blockedUntil])

  useEffect(() => {
    if (busySince === null) return
    const timer = window.setTimeout(() => setSlow(true), Math.max(0, busySince + SLOW_AT_MS - Date.now()))
    return () => window.clearTimeout(timer)
  }, [busySince])

  // Move focus once the elements it goes to have rendered.
  useEffect(() => {
    const target = focusNext.current
    if (target === null) return
    focusNext.current = null
    onFocus(target)
  })

  const submit = () => send(values)

  const send = async (sent: TripInputs) => {
    if (busySince !== null || blocked) return
    const problems = checkInputs(sent, new Date())
    setErrors(problems)
    setFailure(null)
    setRetryReady(false)
    if (Object.keys(problems).length > 0) {
      focusNext.current = 'errors'
      return
    }
    const request = toTripQuery(sent)
    setSteps(progressStages(request))
    setSlow(false)
    setBusySince(Date.now())
    try {
      const next = await fetchTripPlan(request)
      onPlan()
      setPlan(next)
      setPlanCount(count => count + 1)
      setFormOpen(false)
      window.history.replaceState(null, '', tripLink(next, window.location.href)) // reloading or sharing gives this trip
      focusNext.current = 'answer'
    } catch (error) {
      if (error instanceof TripPlanError && Object.keys(error.fields).length > 0) {
        // Keep only errors about values still in the form; the user may have fixed one while waiting.
        const current = Object.entries(error.fields).filter(
          ([field]) => sent[KEY_FOR[field as InputName]] === currentInputs.current[KEY_FOR[field as InputName]],
        )
        if (current.length > 0) {
          setErrors(Object.fromEntries(current))
          setFormOpen(true) // the messages are in the form, which "Change trip" may have folded meanwhile
          focusNext.current = 'errors'
        }
      } else if (error instanceof TripPlanError) {
        const wait = error.retryAfterS
        const retryTime = wait !== null && wait <= COUNTDOWN_LIMIT_S ? Date.now() + wait * 1000 : null
        setFailure({ message: error.message, retryAt: retryTime })
        setBlockedUntil(retryTime)
      } else {
        setFailure({ message: SERVICE_DOWN, retryAt: null })
      }
    } finally {
      setBusySince(null)
    }
  }

  /** New form values; an edited field's error goes away until the next submit. */
  const updateInputs = (next: TripInputs) => {
    const changed = (Object.keys(next) as (keyof TripInputs)[]).filter(key => next[key] !== currentInputs.current[key])
    setErrors(current => {
      if (!changed.some(key => current[INPUT_FOR[key]])) return current
      const remaining = { ...current }
      for (const key of changed) delete remaining[INPUT_FOR[key]]
      return remaining
    })
    currentInputs.current = next
    setValues(next)
  }

  // A trip link opened in this tab.
  const followLink = useEffectEvent(() => {
    const trip = tripFromHash(window.location.hash, new Date())
    if (Object.keys(trip).length === 0) return
    updateInputs({ ...currentInputs.current, ...trip })
    if (plan) setFormOpen(true)
  })
  useEffect(() => {
    const follow = () => followLink()
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])

  /** Plan the shown trip again, leaving at another time (ms). */
  const leaveAt = (time: number) => {
    if (plan === null) return
    const next: TripInputs = {
      origin: plan.origin.name,
      destination: plan.destination.name,
      departure: toLocalInput(new Date(time)),
      load: String(plan.load_lb),
      interval: plan.interval_miles,
    }
    updateInputs(next)
    void send(next)
  }

  const flipForm = () => {
    if (!formOpen) focusNext.current = 'origin'
    setFormOpen(!formOpen)
  }

  return { values, errors, failure, blocked, busySince, slow, retryReady, steps, plan, planCount, formOpen, submit, leaveAt, updateInputs, flipForm }
}
