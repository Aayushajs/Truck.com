import { WarningCircleIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { wantsCalmMotion } from '../core/useMediaMatch'
import { Highway } from './Highway'

export const STAGE_MS = 2_000
export const BUSY_TEXT = 'Finding routes and checking the forecast. This usually takes 8 to 20 seconds.'
export const STILL_BUSY_TEXT = 'Still working. Long trips can take up to a minute.'
/** STILL_BUSY_TEXT's visible form: short enough for one line beside the seconds on a 320 px phone. */
export const SLOW_TEXT = 'Long trips can take up to a minute.'
export const RETRY_READY_TEXT = 'You can try again now.'

/** The Plan routes button's label while busy: the current step, changing every 2 seconds and
 * stopping at the last one. Visual only: the button keeps a steady accessible name. */
export function ProgressLabel({ startedAt, steps }: { startedAt: number; steps: string[] }) {
  const sinceStartMs = useClockTick() - startedAt
  const step = steps[Math.min(steps.length - 1, Math.max(0, Math.floor(sinceStartMs / STAGE_MS)))]
  return (
    <span key={step} className="button-step" aria-hidden="true">
      {step}
    </span>
  )
}

/** Shown under the button while a plan is being worked out, with the highway unless the page already
 * shows one (`scene` false). Only the app's status region speaks
 * to screen readers (one steady message). */
export function ProgressNotice({ startedAt, slow, scene = true }: { startedAt: number; slow: boolean; scene?: boolean }) {
  const elapsed = Math.max(0, Math.floor((useClockTick() - startedAt) / 1000))
  return (
    <div className="loading" aria-hidden="true">
      {scene && <Highway weather />}
      <p className="loading-text">
        <span>{slow ? SLOW_TEXT : 'This usually takes 8 to 20 seconds.'}</span>
        <span className="loading-elapsed">{elapsed} s</span>
      </p>
    </div>
  )
}

/** A request that failed, with the server's own words; a rate limit adds a countdown. */
export function FailureNotice({ message, retryAt }: { message: string; retryAt: number | null }) {
  // On a phone the button can be at the bottom of the screen, and this under it.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest', behavior: wantsCalmMotion() ? 'auto' : 'smooth' })
  }, [message, retryAt])
  return (
    <div className="request-error" ref={box}>
      <p role="alert">
        <WarningCircleIcon size={20} weight="fill" aria-hidden />
        {retryAt === null ? message : message.replace(/\s*Please try again in [^.]*\.$/, '')}
      </p>
      {retryAt !== null && <RetryTimer retryAt={retryAt} />}
    </div>
  )
}

function RetryTimer({ retryAt }: { retryAt: number }) {
  const left = Math.max(0, Math.ceil((retryAt - useClockTick()) / 1000))
  return <p className="retry">{left > 0 ? `Try again in ${left} s` : RETRY_READY_TEXT}</p>
}

/** The current time, updated every quarter second while mounted (so 2-second steps land on time). */
function useClockTick(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])
  return now
}
