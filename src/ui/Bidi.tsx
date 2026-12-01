import type { ReactNode } from 'react'

/**
 * Isolates a bidirectional string from the text around it. A Hebrew name in an
 * LTR layout (or English, a figure or a date in the Hebrew mirror) usually holds
 * digits or Latin — `שופרסל דיל 344` — and without isolation the bidi algorithm
 * reorders across the boundary, so the number jumps to the wrong end. Never
 * render a merchant name, or any cell from a statement file, without this.
 */
export function Bidi({
  children,
  className,
}: {
  children: ReactNode
  className?: string | undefined
}) {
  return (
    <span dir="auto" className={className === undefined ? 'bidi' : `bidi ${className}`}>
      {children}
    </span>
  )
}
