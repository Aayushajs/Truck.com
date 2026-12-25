import { LEVEL_LABELS } from '../core/display'
import { limitsFor, loadEffect } from '../core/limits'
import { RiskDot } from './glyphs'

/** Where each risk level starts, for this load. */
export function RiskLimits({ load }: { load: number | null }) {
  return (
    <section className="block" aria-labelledby="limits-heading">
      <h2 id="limits-heading">Risk levels</h2>
      <p className="caption">
        A checkpoint takes the worst of its wind, rain and snow. {loadEffect(load)}
      </p>
      <table className="limits">
        <thead>
          <tr>
            <th scope="col">Risk</th>
            <th scope="col">
              Wind <span className="unit">mph</span>
            </th>
            <th scope="col">
              Rain <span className="unit">in/hr</span>
            </th>
            <th scope="col">
              Snow <span className="unit">in/hr</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {limitsFor(load).map(({ level, wind, rain, snow }) => (
            <tr key={level}>
              <th scope="row">
                <RiskDot level={level} />
                {LEVEL_LABELS[level]}
              </th>
              <td className={wind === null ? 'is-quiet' : undefined}>{wind ?? 'not used'}</td>
              <td>{rain}</td>
              <td>{snow}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
