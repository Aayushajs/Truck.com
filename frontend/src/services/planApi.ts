import type { InputErrors, InputName, TripPlan, TripQuery } from './contracts'

const INPUT_NAMES: InputName[] = ['origin', 'destination', 'departure', 'load_lb', 'interval_miles']

/** A plan request that failed, with what to tell the user. */
export class TripPlanError extends Error {
  readonly fields: InputErrors
  readonly retryAfterS: number | null

  constructor(message: string, fields: InputErrors = {}, retryAfterS: number | null = null) {
    super(message)
    this.name = 'TripPlanError'
    this.fields = fields
    this.retryAfterS = retryAfterS
  }
}

export const NO_CONNECTION = "The server can't be reached. Check your connection and try again."
export const SERVICE_DOWN = 'The server is unavailable right now. Try again in a minute.'
export const TOOK_TOO_LONG = "The server didn't answer within 90 seconds. Try again."
export const PLAN_WAIT_MS = 90_000

/** POST /api/plan/. Resolves to the plan; rejects with a TripPlanError (with TOOK_TOO_LONG after `timeoutMs`). */
export async function fetchTripPlan(request: TripQuery, timeoutMs = PLAN_WAIT_MS): Promise<TripPlan> {
  const timeout = AbortSignal.timeout(timeoutMs)
  const failed = (): never => {
    throw new TripPlanError(timeout.aborted ? TOOK_TOO_LONG : NO_CONNECTION)
  }

  let response: Response
  try {
    response = await fetch('/api/plan/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
      signal: timeout,
    })
  } catch {
    return failed()
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    if (timeout.aborted) return failed()
    body = null // e.g. an HTML error page from a proxy, or a cut-off response
  }
  if (response.ok && isTripPlan(body)) return body
  throw asTripPlanError(body)
}

/** The API's error body ({error, fields?, retry_after_seconds?}) as a TripPlanError. */
export function asTripPlanError(body: unknown): TripPlanError {
  if (!isRecord(body) || typeof body.error !== 'string') return new TripPlanError(SERVICE_DOWN)
  const fields: InputErrors = {}
  if (isRecord(body.fields)) {
    for (const field of INPUT_NAMES) {
      const messages = body.fields[field]
      if (Array.isArray(messages) && typeof messages[0] === 'string') fields[field] = messages[0]
    }
  }
  const retry = body.retry_after_seconds
  return new TripPlanError(body.error, fields, typeof retry === 'number' && retry > 0 ? retry : null)
}

function isTripPlan(body: unknown): body is TripPlan {
  return isRecord(body) && Array.isArray(body.routes) && body.routes.length > 0 && isRecord(body.heatmap)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
