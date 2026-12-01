import type { LocalDate } from '@/core/time.ts'

/**
 * Today, as the calendar day it is here — local parts, not UTC (D-023).
 *
 * A deliberate twin of `src/ui/today.ts`: the clock is read at the edge, never
 * in `domain/`. Importing the UI's copy would make the plugin depend on React,
 * and moving it into `core/` would put an impure function where `domain/` reaches it.
 */
export function today(): LocalDate {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}
