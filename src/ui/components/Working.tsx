import { useId, type CSSProperties } from 'react'

import { CORE, FACETS, GLINTS } from '@/ui/gem.ts'

/**
 * The one progress indicator, and the one animation allowed to loop: the mark's
 * facets assembling and coming apart while work runs — 14px in a button, 16–24
 * in a row, 56 leading a screen. It never counts; a count stays in words beside
 * it. Under reduced motion the facets only light in turn (`tokens.css` exempts
 * it). Omit `label` when a sentence beside it says the work; `still` is at rest.
 */
export function Working({
  size = 16,
  label,
  still = false,
  className,
}: {
  readonly size?: number
  readonly label?: string | undefined
  readonly still?: boolean
  readonly className?: string
}) {
  const id = `fc-gem-${useId().replace(/:/g, '')}`
  const named = label !== undefined
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`fc-gem ${still ? '' : 'fc-gem-spin'} ${className ?? ''}`}
      {...(named ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      data-working={still ? undefined : ''}
    >
      <defs>
        <linearGradient id={id} x1="25.448" y1="18.4592" x2="38.9888" y2="45.5408" gradientUnits="userSpaceOnUse">
          <stop stopColor="#E8FCF2" />
          <stop offset="1" stopColor="#34D399" />
        </linearGradient>
      </defs>
      {FACETS.map((facet, index) => (
        <path
          key={facet.d}
          className="fc-facet"
          d={facet.d}
          fill={facet.fill}
          style={place(index, facet.dx, facet.dy)}
        />
      ))}
      <g className="fc-facet" style={place(FACETS.length, 0, 0)}>
        <path d={CORE} fill={`url(#${id})`} />
        {GLINTS.map(([d, opacity]) => (
          <path key={d} d={d} fill="white" fillOpacity={opacity} />
        ))}
      </g>
    </svg>
  )
}

function place(index: number, dx: number, dy: number): CSSProperties {
  return { '--i': index, '--dx': `${String(dx)}px`, '--dy': `${String(dy)}px` } as CSSProperties
}
