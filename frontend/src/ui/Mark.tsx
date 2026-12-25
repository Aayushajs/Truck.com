/** The app's mark, as in the browser tab (index.html): a road running to the horizon under the sun, on sign green. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <clipPath id="mark-edge">
        <rect width="32" height="32" rx="7" />
      </clipPath>
      <g clipPath="url(#mark-edge)">
      <rect width="32" height="32" fill="#007f59" />
      <circle cx="23" cy="9" r="4.5" fill="#ffc933" />
      <path d="M14.6 15h2.8L25 32H7z" fill="#1f2a31" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M16 17.5v2.2M16 22v3M16 27.5v4" stroke="#ffc933" strokeWidth="1.6" />
      </g>
    </svg>
  )
}
