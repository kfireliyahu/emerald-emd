import type { LocalDate } from '@/core/time.ts'

/**
 * Today, as the calendar day it is here. The clock is read in the UI, never in
 * `domain/`, so the date is an argument there and testable. Local parts, not
 * UTC: a `LocalDate` is a calendar fact with no timezone (D-023).
 */
export function today(): LocalDate {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}
