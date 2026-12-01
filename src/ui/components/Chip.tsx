import type { ReactNode } from 'react'

/**
 * Metadata beside a name: text with a small dot, no pill and no border — a
 * filled badge competes with its row. Colour is for a problem, the one thing on
 * a screen wearing red.
 */
export function Chip({ children, problem = false }: { children: ReactNode; problem?: boolean }) {
  return (
    <span
      className={`flex items-center gap-1.5 text-caption ${
        problem ? 'text-negative' : 'text-ink-secondary'
      }`}
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${problem ? 'bg-negative' : 'bg-ink-tertiary'}`}
      />
      {children}
    </span>
  )
}
