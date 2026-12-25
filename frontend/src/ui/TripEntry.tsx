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

/** The trip form. The browser's own validation is off: the same checks as the server's run on submit. */
export function TripEntry({ values, errors, busySince, steps, blocked, onChange, onSubmit }: Props) {
  const busy = busySince !== null
  const [limits, setLimits] = useState(departureBounds)
  const [zoneNow] = useState(() => timeZoneLabel(new Date())) // shown while the date is incomplete
  const departure = fromLocalInput(values.departure)
  const set = (field: keyof TripInputs) => (event: ChangeEvent<HTMLInputElement>) =>
    onChange({ ...values, [field]: event.target.value })
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!busy && !blocked) onSubmit()
  }

  return (
    <form id="trip-form" className="trip-form" noValidate onSubmit={submit}>
      <div className="places">
        <FormRow
          name="origin"
          label="From"
          error={errors.origin}
          action={<UseLocation value={values.origin} onFound={origin => onChange({ ...values, origin })} />}
        >
          <PlaceInput
            {...rowAria('origin', errors)}
            placeholder="City, address or place"
            value={values.origin}
            onChange={origin => onChange({ ...values, origin })}
          />
        </FormRow>
        <button
          type="button"
          className="swap"
          aria-label="Swap From and To"
          onClick={() => onChange({ ...values, origin: values.destination, destination: values.origin })}
        >
          <ArrowsDownUpIcon size={20} weight="bold" aria-hidden />
        </button>
        <FormRow name="destination" label="To" error={errors.destination}>
          <PlaceInput
            {...rowAria('destination', errors)}
            placeholder="City, address or place"
            value={values.destination}
            onChange={destination => onChange({ ...values, destination })}
          />
        </FormRow>
      </div>
      <FormRow name="departure" label="Departure" error={errors.departure} helper="In your time zone, up to 13 days ahead.">
        <div className="with-zone">
          <input
            {...rowAria('departure', errors, true)}
            type="datetime-local"
            step={60}
            min={limits.min}
            max={limits.max}
            value={values.departure}
            onFocus={() => setLimits(departureBounds())}
            onChange={set('departure')}
          />
          <span className="zone">{departure ? timeZoneLabel(departure) : zoneNow}</span>
        </div>
      </FormRow>
      <div className="load-row">
        <FormRow name="load_lb" label="Load weight" error={errors.load_lb} helper="0 to 200,000 lb">
          <div className="with-suffix">
            <input
              {...rowAria('load_lb', errors, true)}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={values.load}
              onChange={set('load')}
            />
            <span className="suffix" aria-hidden="true">
              lb
            </span>
          </div>
        </FormRow>
        <fieldset className="segments">
          <legend>Check weather every</legend>
          <div className="segment-row">
            {SPACING_CHOICES.map(interval => (
              <label key={interval} className="segment">
                <input
                  type="radio"
                  name="interval"
                  value={interval}
                  checked={values.interval === interval}
                  onChange={() => onChange({ ...values, interval })}
                />
                <span>{interval} mi</span>
              </label>
            ))}
          </div>
          {errors.interval_miles && <RowError id="interval_miles-error" message={errors.interval_miles} />}
        </fieldset>
      </div>
      <button
        type="submit"
        className={`button-primary${busy ? ' is-busy' : ''}`}
        aria-disabled={busy || blocked ? 'true' : undefined}
        aria-label={busy ? 'Planning…' : undefined}
      >
        {busySince !== null ? (
          <>
            <span className="spinner" aria-hidden="true" />
            <ProgressLabel startedAt={busySince} steps={steps} />
          </>
        ) : (
          'Plan routes'
        )}
      </button>
    </form>
  )
}

interface FieldProps {
  name: InputName
  label: string
  error?: string
  helper?: string
  action?: ReactNode // a button beside the label
  children: ReactNode
}

function FormRow({ name, label, error, helper, action, children }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {children}
      {action}
      {helper && (
        <p className="helper" id={`${name}-helper`}>
          {helper}
        </p>
      )}
      {error && <RowError id={`${name}-error`} message={error} />}
    </div>
  )
}

function RowError({ id, message }: { id: string; message: string }) {
  return (
    <p className="field-error" id={id}>
      <WarningCircleIcon size={16} weight="fill" aria-hidden />
      {message}
    </p>
  )
}

function rowAria(name: InputName, errors: InputErrors, hasHelper = false) {
  const ariaDescribedBy = [errors[name] ? `${name}-error` : '', hasHelper ? `${name}-helper` : ''].filter(Boolean).join(' ')
  return {
    id: name,
    name,
    className: 'input',
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': ariaDescribedBy || undefined,
  }
}

function departureBounds() {
  const now = Date.now()
  return {
    min: toLocalInput(new Date(now - LATE_ALLOWANCE_MS)),
    max: toLocalInput(new Date(now + MAX_LEAD_DAYS * 24 * 3_600_000)),
  }
}
