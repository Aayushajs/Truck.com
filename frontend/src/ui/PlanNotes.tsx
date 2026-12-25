import { InfoIcon } from '@phosphor-icons/react'

/** Notes about the route search and the forecast, in the server's words. */
export function PlanNotes({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <section className="block notes" aria-labelledby="notes-heading">
      <h2 id="notes-heading">About this plan</h2>
      <ul role="list">
        {warnings.map(text => (
          <li key={text}>
            <InfoIcon size={18} weight="bold" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </section>
  )
}
