import { LinkIcon, PrinterIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { TripPlan } from '../services/contracts'
import { tripLink } from '../core/tripLink'

type Copy = 'idle' | 'copied' | 'failed'

/** Take the trip along: a sheet to print or save as PDF, and a link that opens the form filled in. */
export function TripActions({ plan }: { plan: TripPlan }) {
  const [copy, setCopy] = useState<Copy>('idle')
  const link = tripLink(plan, window.location.href)
  useEffect(() => {
    if (copy !== 'copied') return
    const timer = window.setTimeout(() => setCopy('idle'), 2_500)
    return () => window.clearTimeout(timer)
  }, [copy])
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopy('copied')
    } catch {
      setCopy('failed') // no clipboard on this page: show the link to copy by hand
    }
  }
  return (
    <div className="trip-actions">
      <button type="button" className="button-secondary" onClick={() => window.print()}>
        <PrinterIcon size={18} weight="bold" aria-hidden />
        Print trip sheet
      </button>
      <button type="button" className="button-secondary" onClick={copyLink}>
        <LinkIcon size={18} weight="bold" aria-hidden />
        {copy === 'copied' ? 'Link copied' : 'Copy trip link'}
      </button>
      <span className="visually-hidden" role="status">
        {copy === 'copied' ? 'Link copied' : ''}
      </span>
      {copy === 'failed' && <input className="input" readOnly aria-label="Trip link" value={link} onFocus={event => event.currentTarget.select()} />}
    </div>
  )
}
