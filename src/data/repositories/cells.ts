/**
 * A repository's cells: a stored value read defensively — JSON text in a
 * column, or a number that should be whole — and the few helpers every
 * repository decoding its rows wrote out again (M67 U8, DUP-11).
 *
 * The document is a real SQLite database a person can edit in any tool, so a
 * value may be anything. Every reader here answers with the empty shape — no
 * object, no number — rather than throwing: a template, a mapping or a
 * setting that no longer decodes falls back to its default, and the parse error
 * itself says nothing a person could act on.
 */

import type { Money } from '@/core/money.ts'
import type { StoredValue } from '@/domain/format/row.ts'

/** JSON text holding an object, as that object; an array, `null` or text that does not parse is `undefined`. */
export function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** A whole number, or `undefined` for anything that is not one. */
export function integerOf(value: unknown): number | undefined {
  const parsed = Number(value)
  return Number.isInteger(parsed) ? parsed : undefined
}

/** A cell as text, `undefined` for SQL `NULL`. */
export function textOf(value: unknown): string | undefined {
  return value == null ? undefined : String(value)
}

/** Each row decoded, the ones that do not decode dropped: a damaged row costs itself, never the list. */
export function decodeEach<T>(rows: readonly Record<string, unknown>[], decode: (row: Record<string, unknown>) => T | undefined): readonly T[] {
  const decoded: T[] = []
  for (const row of rows) {
    const one = decode(row)
    if (one !== undefined) decoded.push(one)
  }
  return decoded
}

/** An amount as its two cells, `<column>_minor` and `<column>_currency`, both `NULL` for none. */
export function moneyCells(column: string, amount: Money | undefined): Record<string, StoredValue> {
  return {
    [`${column}_minor`]: amount === undefined ? null : amount.minor,
    [`${column}_currency`]: amount === undefined ? null : amount.currency,
  }
}
