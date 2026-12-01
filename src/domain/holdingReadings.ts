/**
 * A dated reading of what a holding is worth (D-358) — transcribed, never fetched (D-308).
 * Growth is the reading less what went in, derived and keyed by the reading, so it can go down.
 *
 * Each check is `PROVED`, `FAILED` with both figures, or `UNCHECKED` with why (D-149); none is
 * a source of a figure.
 */

import type { CurrencyCode, Money } from '@/core/money.ts'
import type { WantedDeposit } from './goalDeposits.ts'
import type { Unchecked } from './unchecked.ts'

/** The key a reading's growth deposit carries: one deposit per reading. */
function readingGrowthKey(readingId: string): string {
  return `reading:${readingId}`
}

export const READING_GROWTH_PREFIX = 'reading:'

interface ReadingPoint {
  readonly id: string
  /** ISO date. */
  readonly asOf: string
  readonly value: Money
}

/** A deposit the goal already holds in the holding, growth from readings left out. */
interface PutInPoint {
  /** ISO date. */
  readonly date: string
  readonly minor: number
  readonly currency: CurrencyCode
}

/**
 * Growth is a reading less what went in by its day, cumulatively, so together the deposits
 * leave the goal on the latest reading exactly. A reading in another currency is passed over
 * (D-003); a zero step is no deposit, since a deposit is never zero.
 */
export function readingGrowth(
  readings: readonly ReadingPoint[],
  putIn: readonly PutInPoint[],
  currency: CurrencyCode,
): readonly WantedDeposit[] {
  const ordered = readings
    .filter((reading) => reading.value.currency === currency)
    .slice()
    .sort((a, b) => a.asOf.localeCompare(b.asOf))
  const wanted: WantedDeposit[] = []
  let before = 0
  for (const reading of ordered) {
    const went = putIn
      .filter((one) => one.currency === currency && one.date <= reading.asOf)
      .reduce((sum, one) => sum + one.minor, 0)
    const gained = reading.value.minor - went
    const step = gained - before
    before = gained
    if (step === 0) continue
    wanted.push({ key: readingGrowthKey(reading.id), date: reading.asOf, minor: step, currency })
  }
  return wanted
}

/** A check of a reading against something else the document knows. */
export type ReadingCheck<T> =
  | { readonly kind: 'PROVED' }
  | { readonly kind: 'FAILED'; readonly ours: T; readonly printed: T }
  | { readonly kind: 'UNCHECKED'; readonly why: Unchecked }

/** The holding's rows, in millionths, against the quantity a reading printed. Exact. */
export function quantityCheck(
  rows: { readonly quantityMicro: number } | { readonly why: Unchecked },
  printedMicro: number | undefined,
): ReadingCheck<number> {
  if (printedMicro === undefined) return { kind: 'UNCHECKED', why: { code: 'NO_QUANTITY_PRINTED' } }
  if ('why' in rows) return { kind: 'UNCHECKED', why: rows.why }
  return rows.quantityMicro === printedMicro
    ? { kind: 'PROVED' }
    : { kind: 'FAILED', ours: rows.quantityMicro, printed: printedMicro }
}

/**
 * An account's cash line against what its rows add up to by the reading's day. Exact: both are
 * what the broker printed.
 */
export function cashCheck(running: Money | undefined, value: Money): ReadingCheck<Money> {
  if (running === undefined) return { kind: 'UNCHECKED', why: { code: 'NO_ACCOUNT_ROWS' } }
  if (running.currency !== value.currency) {
    return { kind: 'UNCHECKED', why: { code: 'CURRENCY_MISMATCH', printed: value.currency, rows: running.currency } }
  }
  return running.minor === value.minor ? { kind: 'PROVED' } : { kind: 'FAILED', ours: running, printed: value }
}

// --- What a holding is worth -----------------------------------------

/**
 * What a holding with a reading is worth now, and what of it is growth —
 * `holdingWorths` in `holdingReadingRepository` works it out from the figures
 * the pack declares (D-381).
 */
export interface HoldingWorth {
  readonly holdingId: string
  /** The day of the reading it stands on. ISO. */
  readonly asOf: string
  /** What the reading printed. */
  readonly reading: Money
  /** The reading, and what moved in or out after its day. */
  readonly worth: Money
  /** What went in: its rows and what a person put in by hand. Absent for an account's own cash, which has no cost. */
  readonly putIn: Money | undefined
  /** `worth − putIn`. Absent for cash. */
  readonly growth: Money | undefined
}
