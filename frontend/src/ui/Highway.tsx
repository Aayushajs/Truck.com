import { PauseIcon, PlayIcon } from '@phosphor-icons/react'
import { memo, useState } from 'react'

/** One strip of scenery as an SVG tile that repeats sideways without a seam. */
const tile = (width: number, height: number, shapes: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${shapes}</svg>`)}")`

const shape = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`

/** A peak from its top: the lit side, the shaded side and a cap of snow on both. */
function peak(x: number, top: number, half: number, ground: number): string {
  const slope = (ground - top) / half
  const cap = Math.min(16, half / 3)
  const y = top + cap * slope
  return (
    shape(`M${x} ${top} L${x - half} ${ground} H${x + half * 0.15} L${x + half * 0.05} ${top + (ground - top) * 0.45}Z`, '#5d7f97') +
    shape(`M${x} ${top} L${x + half} ${ground} H${x + half * 0.15} L${x + half * 0.05} ${top + (ground - top) * 0.45}Z`, '#36566f') +
    shape(`M${x} ${top} L${x - cap} ${y} L${x - cap * 0.4} ${y - 4} L${x} ${y + 5} L${x + 1} ${top + 8}Z`, '#ffe9d6') +
    shape(`M${x} ${top} L${x + cap} ${y} L${x + cap * 0.5} ${y - 5} L${x} ${y + 5}Z`, '#b9c9d6')
  )
}

function pine(x: number, ground: number, height: number, fill: string): string {
  const tier = (top: number, half: number, bottom: number) => `M${x} ${top} L${x + half} ${bottom} H${x - half}Z`
  const top = ground - height
  return shape([tier(top, 6, top + height * 0.4), tier(top + height * 0.22, 9, top + height * 0.68), tier(top + height * 0.45, 12, ground)].join(' '), fill)
}

const FAR = tile(600, 120, shape('M0 70 L50 40 L96 66 L150 30 L214 72 L270 44 L330 74 L392 34 L450 68 L520 42 L600 70 V120 H0Z', '#7f8fa5'))
const RANGE = tile(700, 140, peak(90, 44, 110, 140) + peak(330, 50, 120, 140) + peak(560, 58, 110, 140) + peak(210, 14, 130, 140) + peak(455, 28, 125, 140) + shape('M0 122 Q90 104 175 120 T350 118 T525 122 T700 122 V140 H0Z', '#2b4a5c'))
const HILLS = tile(600, 90, shape('M0 52 C70 14 130 20 200 46 S330 74 410 38 S540 28 600 52 V90 H0Z', '#17394a'))
const PINES = tile(
  640, 80,
  [14, 52, 78, 150, 236, 262, 322, 398, 430, 512, 586].map((x, i) => pine(x, 80, 30 + ((i * 11) % 20), '#0f2d3b')).join('') +
    [30, 110, 176, 200, 290, 352, 372, 470, 548, 612].map((x, i) => pine(x, 80, 40 + ((i * 17) % 36), '#0a2230')).join(''),
)
const RAIL = tile(120, 30, '<rect y="6" width="120" height="6" fill="#b4c3cc"/><rect y="11" width="120" height="2" fill="#6d8290"/><rect x="40" y="5" width="5" height="25" fill="#8398a5"/>')

// Clouds for the sky: soft heaps along one strip, high above the peaks.
const cloud = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="10" rx="46" ry="12"/><circle cx="-18" cy="2" r="16"/><circle cx="6" cy="-6" r="22"/><circle cx="28" cy="4" r="14"/></g>`
const CLOUDS = tile(900, 120, `<g fill="#c3ccd4">${cloud(90, 60, 1)}${cloud(330, 40, 0.7)}${cloud(560, 70, 1.25)}${cloud(790, 48, 0.85)}</g>`)

/** The landing scene's sky, one after another: dawn, day, rain, snow, dusk (the scene's own colours) and night. */
const SKIES = ['dawn', 'day', 'storm', 'snow', 'night']

const SCENERY = { far: FAR, range: RANGE, hills: HILLS, pines: PINES, rail: RAIL }
const WHEELS = [24, 44, 124, 144, 194]

/** A truck on a mountain highway. On the start page the day goes by: the sun rises, rain, snow, the sun sets
 * and night falls (styles/highway.css). `weather`: it drives faster at dusk, through rain and then snow, while
 * the app checks the forecast. Each strip of scenery is one picture that only slides, so the browser moves it
 * without redrawing it. Decorative: nothing here is data. */
export const Highway = memo(function Highway({ weather = false }: { weather?: boolean }) {
  const [paused, setPaused] = useState(false)
  return (
    <div className={`highway${weather ? ' is-working' : ''}${paused && !weather ? ' is-paused' : ''}`}>
      <div aria-hidden="true">
        {!weather && SKIES.map(sky => <span key={sky} className={`highway-sky sky-${sky}`} />)}
        <span className="highway-sun" />
        {!weather && <span className="highway-clouds" style={{ backgroundImage: CLOUDS }} />}
        {Object.entries(SCENERY).map(([name, image]) => (
          <span key={name} className={`highway-strip highway-${name}`} style={{ backgroundImage: image }} />
        ))}
        <span className="highway-road" />
        <span className="highway-lane" />
        {!weather && <span className="highway-shade" />}
        <BigRig />
        <span className="highway-rain" />
        <span className="highway-snow" />
        {!weather && <span className="highway-flash" />}
      </div>
      {!weather && (
        <button type="button" className="highway-pause" aria-label={paused ? 'Play the animation' : 'Pause the animation'} onClick={() => setPaused(!paused)}>
          {paused ? <PlayIcon size={16} weight="fill" aria-hidden /> : <PauseIcon size={16} weight="fill" aria-hidden />}
        </button>
      )}
    </div>
  )
})

/** A sleeper tractor and its trailer, seen from the side. */
export function BigRig() {
  return (
    <svg className="rig" viewBox="0 0 250 78" overflow="visible">
      <defs>
        <linearGradient id="rig-beam">
          <stop stopColor="#fff1b8" stopOpacity="0.6" />
          <stop offset="1" stopColor="#fff1b8" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M212 45 L292 38 V76 H262 L212 51Z" fill="url(#rig-beam)" />
      <ellipse cx="108" cy="74" rx="106" ry="3.5" fill="#000" opacity="0.4" />
      <g className="rig-body">
        <rect x="4" y="52" width="196" height="6" fill="#20282b" />
        {/* trailer */}
        <rect x="2" y="4" width="132" height="48" rx="2" fill="#f5f7f5" />
        <rect x="2" y="40" width="132" height="12" fill="#cfd8d6" />
        <rect x="2" y="30" width="132" height="6" fill="#007a55" />
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={14 + i * 12} y="5" width="1" height="46" fill="#aebab7" />
        ))}
        <rect x="13" y="9" width="110" height="18" rx="1" fill="#f5f7f5" />
        <text x="68" y="22.6" className="rig-name" textAnchor="middle">
          velcart.com
        </text>
        <rect x="2" y="46" width="3" height="5" fill="#e5352f" />
        <rect x="58" y="52" width="48" height="11" fill="#b9c4c2" />
        {/* tractor */}
        <rect x="139" y="8" width="3" height="44" fill="#c9d3d3" />
        <path d="M144 14 Q146 5 158 4 L172 4 Q178 5 181 12 L187 29 L208 33 Q213 34 213 40 V56 H144Z" fill="#00805a" />
        <path d="M144 42 H213 V56 H144Z" fill="#005e43" />
        <path d="M169 11 H174 Q177 11 178.5 15 L183 28 H169Z" fill="#bfe3ee" />
        <path d="M169 28 L176 11 H178 L172 28Z" fill="#fff" opacity="0.5" />
        <path d="M166 9 V52 M185 31 V52" stroke="#004331" strokeWidth="1" fill="none" />
        <rect x="170" y="33" width="6" height="1.8" rx="0.9" fill="#dfe8e6" />
        <rect x="149" y="13" width="11" height="9" rx="1.5" fill="#bfe3ee" />
        <rect x="150" y="50" width="26" height="10" rx="4" fill="#d6dedd" />
        <rect x="208" y="43" width="5" height="6" rx="1.5" fill="#fff1b8" />
        <rect x="205" y="53" width="10" height="6" rx="2" fill="#d6dedd" />
        <path d="M181 57 Q183 46 194 46 T207 57Z" fill="#004331" />
      </g>
      {WHEELS.map(x => (
        <g key={x} className="rig-wheel" style={{ transformOrigin: `${x}px 64px` }}>
          <circle cx={x} cy="64" r="10" fill="#0c0f11" />
          <circle cx={x} cy="64" r="5.5" fill="#d6dedd" />
          {[0, 72, 144, 216, 288].map(turn => (
            <circle key={turn} cx={x} cy="60.5" r="1.1" fill="#3c474b" transform={`rotate(${turn} ${x} 64)`} />
          ))}
          <circle cx={x} cy="64" r="1.5" fill="#3c474b" />
        </g>
      ))}
    </svg>
  )
}
