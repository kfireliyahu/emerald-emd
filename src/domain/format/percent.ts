/**
 * A `percent` column's figure: `12.5%` at the edge, a whole number underneath (D-333).
 * - Stored as millionths of the whole (`12.5%` is `125000`): exact, and usable as-is in SQLite's integers (D-257).
 * - One constant, four places of a percent, for every column; more places is a refusal, never a rounding.
 * - A cell is read as typed (D-344): `87`, `87%` and `0.87` are all 87%; a bare figure strictly between -1 and 1 is a fraction, so `1` is 1%.
 * - A bound in a declaration is the percent figure, always: `maximum: 1` is 1%.
 * Imports nothing but `decimal.ts`, so every layer can agree on it.
 */

import { err, type Result } from '@/core/result.ts'
import { formatDecimal, parseDecimal } from './decimal.ts'

/** How many digits after a percent's point it keeps. */
export const PERCENT_PLACES = 4

/**
 * What the stored integer is divided by to be the fraction: a percent is kept
 * in millionths of the whole. `PERCENT_PLACES` of a percent is two more places
 * of the fraction.
 */
export const PERCENT_DENOMINATOR = 1_000_000

/**
 * The stored integer for a percent written as `12.5`, `"12.5"` or `"12.5%"`.
 *
 * The refusals are `parseDecimal`'s, worded for a percent.
 */
export function parsePercent(offered: string | number): Result<number, string> {
  const text = typeof offered === 'number' ? offered : offered.trim().replace(/\s*%$/, '')
  const scaled = parseDecimal(text, PERCENT_PLACES)
  if (scaled.ok) return scaled
  return err(
    scaled.error.replace(
      `this column keeps ${PERCENT_PLACES}`,
      `a percent keeps ${PERCENT_PLACES}`,
    ).replace(`a column of ${PERCENT_PLACES} places`, 'a percent'),
  )
}

/**
 * A cell's percent as a person types it — the one reading the sheet, the entry
 * page and a conversation share (D-344).
 * - `87%`, `0.5%` — a sign makes it the percent, whatever the figure.
 * - `0.87`, `.5`, `-0.2` — a bare figure strictly between -1 and 1, not zero, is the
 *   fraction; six places of it is four of the percent, so a seventh is refused.
 * - `87`, `1`, `0`, `150` — any other bare figure is the percent: `1` is 1%.
 */
export function readPercent(offered: string | number): Result<number, string> {
  if (typeof offered === 'string' && /%\s*$/.test(offered)) return parsePercent(offered)
  const bare = typeof offered === 'number' ? String(offered) : offered.trim()
  if (!FRACTION.test(bare)) return parsePercent(offered)
  const scaled = parseDecimal(bare, PERCENT_PLACES + 2)
  if (scaled.ok) return scaled
  return err(
    `${bare} is read as a fraction of the whole, and a percent keeps ${PERCENT_PLACES} places — ` +
      `${PERCENT_PLACES + 2} of the fraction. It is refused rather than rounded; write it with its % sign if it is already the percent.`,
  )
}

/** A bare figure strictly between -1 and 1 and not zero: `0.87`, `.5`, `-0.2`. */
const FRACTION = /^[+-]?0*\.\d*[1-9]\d*$/

/**
 * The stored integer as a person reads it: `125000` is `12.5%`, `170000` is
 * `17%`. Trailing zeros go — a percent keeps four places so that it *can*, not
 * so that every VAT rate prints as `17.0000%`.
 */
export function formatStoredPercent(stored: number): string {
  return `${percentFigure(stored)}%`
}

/** The figure without its sign: `125000` is `12.5`. What an input holds. */
export function percentFigure(stored: number): string {
  const figure = formatDecimal(stored, PERCENT_PLACES)
  return figure.replace(/\.?0+$/, '')
}

/** The fraction as a number — `125000` is `0.125` — for arithmetic that is not exact. */
export function percentValue(stored: number): number {
  return stored / PERCENT_DENOMINATOR
}

/**
 * `x ÷ d` to a whole number, halves away from zero — `2.5` is `3`, `-2.5` is `-3` —
 * the rule money from a rate is rounded by (D-333): symmetric, so a refund rounds
 * like the charge it reverses.
 */
export function roundHalfAway(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  const rounded = (2n * n + d) / (2n * d)
  return negative ? -rounded : rounded
}
