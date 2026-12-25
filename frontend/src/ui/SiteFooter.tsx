import { Mark } from './Mark'

const SOURCES = [
  ['Weather', 'Open-Meteo', 'https://open-meteo.com/'],
  ['Routes', 'TomTom', 'https://www.tomtom.com/'],
  ['Warnings', 'National Weather Service', 'https://www.weather.gov/'],
  ['Land', 'Sentinel-2 cloudless by EOX', 'https://s2maps.eu/'],
  ['Roads', 'OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
] as const

/** The start page's foot: what the app is, where to begin, and whose data it shows. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-road" aria-hidden="true" />
      <div className="footer-inner">
        <div className="footer-brand">
          <p className="footer-name">
            <Mark size={36} />
            Weather-Aware Truck Routing
          </p>
          <p>Rated for the hour the truck reaches each stretch of road, not the hour it leaves.</p>
          <a className="footer-cta" href="#trip-form">
            Plan a trip
          </a>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <div>
            <h2>Plan</h2>
            <ul role="list">
              <li><a href="#trip-form">Trip form</a></li>
              <li><a href="#limits-heading">Risk levels</a></li>
            </ul>
          </div>
          <div>
            <h2>Data</h2>
            <ul role="list">
              {SOURCES.map(([what, who, href]) => (
                <li key={what}>
                  <span>{what}</span> <a href={href} target="_blank" rel="noopener">{who}</a>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </div>
      <p className="footer-base">Forecasts change. Check again before you leave.</p>
    </footer>
  )
}
