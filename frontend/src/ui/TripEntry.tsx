import { ArrowsDownUpIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { useState, type ChangeEvent, type ReactNode, type SubmitEvent } from 'react'
import type { InputErrors, InputName } from '../services/contracts'
import { type TripInputs, SPACING_CHOICES } from '../core/tripInput'
import { MAX_LEAD_DAYS, LATE_ALLOWANCE_MS, fromLocalInput, toLocalInput, timeZoneLabel } from '../core/clock'
import { PlaceInput } from './PlaceInput'
import { ProgressLabel } from './ProgressNotice'
import { UseLocation } from './UseLocation'

interface Props {
  values: TripInputs
  errors: InputErrors
  busySince: number | null // when the plan request was sent, while it is in flight
  steps: string[] // what the button says while busy, one step every 2 seconds
  blocked: boolean // a rate limit asked us to wait before trying again
  onChange: (values: TripInputs) => void
  onSubmit: () => void
}

