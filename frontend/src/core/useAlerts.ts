import { useEffect, useState } from 'react'
import { type AlertReport, requestAlerts } from '../services/alerts'
import type { RouteOption } from '../services/contracts'

export const FAILED = 'failed'
export type AlertAnswer = AlertReport | typeof FAILED | null // null: not answered yet

/** The official warnings along a route, asked for again whenever it is another one. */
export function useAlerts(route: RouteOption | null): AlertAnswer {
  const [answered, setAnswered] = useState<{ route: RouteOption; answer: AlertAnswer } | null>(null)
  useEffect(() => {
    if (route === null) return
    const request = new AbortController()
    const settle = (answer: AlertAnswer) => {
      if (!request.signal.aborted) setAnswered({ route, answer })
    }
    requestAlerts(route.checkpoints, request.signal).then(settle, () => settle(FAILED))
    return () => request.abort()
  }, [route])
  return answered !== null && answered.route === route ? answered.answer : null
}
