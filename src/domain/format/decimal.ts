/**
 * A `decimal` column's figure: a whole number underneath, a decimal string at the edge (D-257).
 * - The float never appears: the text is split at its point by string arithmetic and stored as the scaled integer.
 * - More places than the column keeps is a refusal, never a rounding.
 * Imports nothing, so every layer can agree on it.
 */

import { err, ok, type Result } from '@/core/result.ts'

const DECIMAL_PATTERN = /^([+-])?(\d*)(?:\.(\d*))?$/

/**
 * The stored integer for a figure written as text or given as a number. A number is
 * read through its shortest printed form — the digits the sender typed; one that
 * prints with an exponent is refused, since its digits are the float's.
 */
export function parseDecimal(offered: string | number, scale: number): Result<number, string> {
  const text = typeof offered === 'number' ? String(offered) : offered.trim().replace(/,/g, '')
  if (typeof offered === 'number' && !Number.isFinite(offered)) {
    return err(`${String(offered)} is not a figure.`)
  }
  if (/e/i.test(text)) {
    return err(`${text} is written with an exponent; send the figure as its digits, "0.0000001".`)
  }
  const match = DECIMAL_PATTERN.exec(text)
  const whole = match?.[2] ?? ''
  const fraction = (match?.[3] ?? '').replace(/0+$/, '')
  if (match === null || (whole === '' && (match[3] ?? '') === '')) {
    return err(`"${text}" is not a figure.`)
  }
  if (fraction.length > scale) {
    return err(
      `${text} has ${fraction.length} places and this column keeps ${scale}. It is refused rather than rounded — send it to ${scale} places if that is what was meant.`,
    )
  }
  const digits = `${whole === '' ? '0' : whole}${fraction.padEnd(scale, '0')}`
  const magnitude = Number(digits)
  if (!Number.isSafeInteger(magnitude)) {
    return err(`${text} is too large for a column of ${scale} places.`)
  }
  return ok(match[1] === '-' && magnitude !== 0 ? -magnitude : magnitude)
}

/** The stored integer as the figure, at exactly the column's places: `3500000` at 6 is `3.500000`. */
export function formatDecimal(scaled: number, scale: number): string {
  const sign = scaled < 0 ? '-' : ''
  const digits = String(Math.abs(scaled)).padStart(scale + 1, '0')
  return `${sign}${digits.slice(0, digits.length - scale)}.${digits.slice(digits.length - scale)}`
}

/**
 * The figure as the nearest double, for an identity, which compares within a
 * tolerance (D-222). Never stored or written back.
 */
export function decimalValue(scaled: number, scale: number): number {
  return scaled / 10 ** scale
}
