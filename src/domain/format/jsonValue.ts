/**
 * **A value as an export writes it** (M67 U10): JSON whose numbers keep the
 * digits they are written with and whose objects keep their keys' order. Below
 * the column types (`columnType.ts`), which say what each type's cell goes out
 * as, and the export (`export.ts`), which writes the rows.
 */

import { minorUnitDigits } from '@/core/money.ts'

import { formatDecimal } from './decimal.ts'
import { PERCENT_DENOMINATOR } from './percent.ts'

/** A JSON number, as the digits it is written with. */
export interface JsonNumber {
  readonly kind: 'number'
  readonly digits: string
}

/** A JSON object whose keys keep the order they were put in. */
export interface JsonObject {
  readonly kind: 'object'
  readonly entries: readonly (readonly [string, JsonValue])[]
}

export type JsonValue = null | boolean | string | JsonNumber | JsonObject | readonly JsonValue[]

/** The places of a percent's fraction: four of the percent, two more of the whole. */
export const FRACTION_PLACES = Math.log10(PERCENT_DENOMINATOR)

export function numberOf(digits: string): JsonNumber {
  return { kind: 'number', digits }
}

/** `3.500000` → `3.5`, `2.000` → `2`, `-0.0` → `0`: the digits, without the places nobody wrote. */
export function trimmedFigure(figure: string): string {
  if (!figure.includes('.')) return figure
  const trimmed = figure.replace(/0+$/, '').replace(/\.$/, '')
  return trimmed === '-0' ? '0' : trimmed
}

/** A stored integer at `scale` places, as a JSON number written from its digits. */
export function scaledNumber(stored: number, scale: number): JsonNumber {
  return numberOf(scale === 0 ? String(stored) : trimmedFigure(formatDecimal(stored, scale)))
}

/** A number the database holds as a float or an integer — `real`, `integer` — as JavaScript prints it. */
export function plainNumber(value: number): JsonNumber {
  return numberOf(Number.isFinite(value) ? String(value) : '0')
}

/** Minor units as the amount's text at the currency's places: `1290` ILS is `"12.90"`. */
export function decimalText(minor: number, currency: string): string {
  const places = minorUnitDigits(currency)
  return places === 0 ? String(minor) : formatDecimal(minor, places)
}
