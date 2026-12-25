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

