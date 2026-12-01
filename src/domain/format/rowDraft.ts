/**
 * A row of a declared format while it is being typed (D-227).
 * - Every field is the text it was typed as (`-` on the way to `-3`), as in `draft.ts`.
 * - The form checks nothing: `coerceRow` alone turns text into cells, as for a tool (D-217).
 * - A form writes every column it shows, on an edit as on an add — never `coerceEdit` (D-138).
 */

import { toDecimalString } from '@/core/money.ts'

import {
  isListType,
  type ColumnDeclaration,
} from './declaration.ts'
import {
  companionKeyOf,
  isList,
  offeredKeysOf,
  readValue,
  type StoredRow,
} from './row.ts'
import { dayOfWord } from './completion.ts'
import { stringListOf } from './stringList.ts'
import { Format } from './format.ts'

/** One row being typed: an offered key (`price`, `price_currency`) to the text in its field. */
export type RowDraft = Readonly<Record<string, string>>

/**
 * An empty row, with the previous row's currency and unit carried over — and nothing else:
 * a figure copied from the last row would be a value nobody entered (D-137).
 */
export function blankDraft(
  format: Format,
  previous?: StoredRow | undefined,
  currency?: string | undefined,
): RowDraft {
  const draft: Record<string, string> = {}
  for (const key of offeredKeysOf(format)) draft[key] = ''

  for (const column of format.columns) {
    const companion = companionKeyOf(column)
    if (companion === undefined) continue
    const carried = previous?.cells[companion]
    if (typeof carried === 'string' && carried !== '') draft[companion] = carried
    // Else the document's currency (D-344) — written only beside a figure (`offeredOf`).
    else if (column.type === 'money' && currency !== undefined && currency !== '') draft[companion] = currency
  }
  return draft
}

/**
 * A stored row, as the text a form shows for it. Money comes back in major units (`12.90`)
 * from its minor-unit cell, exactly — no float either way.
 */
export function draftOfRow(format: Format, row: StoredRow): RowDraft {
  const draft: Record<string, string> = {}
  for (const column of format.columns) {
    const value = readValue(column, row)
    draft[column.name] = fieldText(column, value)
    const companion = companionKeyOf(column)
    if (companion === undefined) continue
    const beside = row.cells[companion]
    draft[companion] = typeof beside === 'string' ? beside : ''
  }
  return draft
}

/** The text a field shows for a value the table already holds. */
function fieldText(column: ColumnDeclaration, value: ReturnType<typeof readValue>): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value
  // A list's ids, as the JSON list a form keeps them in (D-300).
  if (isList(value)) return draftOfMembers(value)
  if ('minor' in value) return toDecimalString(value)
  // A quantity's figure and its unit are two fields, and this is the figure.
  if ('amount' in value) return String(value.amount)
  // Unreachable while the union above is exhaustive; a new value shape shows as an empty field.
  void column
  return ''
}

/**
 * The draft as something to hand to `coerceRow`. A companion is offered only beside a
 * figure, or a carried `ILS` would make an optional money column refuse a row with no price.
 * Otherwise nothing is trimmed or guessed, but a date typed as a one-day word, given `today`.
 */
export function offeredOf(
  format: Format,
  draft: RowDraft,
  today?: string,
): Readonly<Record<string, string | readonly string[]>> {
  const offered: Record<string, string | readonly string[]> = {}
  for (const column of format.columns) {
    const typed = draft[column.name] ?? ''
    // A date typed as a word (`tomorrow`) is offered as the day it names (D-545).
    const value = column.type === 'date' && today !== undefined ? (dayOfWord(typed, today) ?? typed) : typed
    // A list is offered as one (D-300): the members a form picked, or
    // the one name typed or pasted into it, which resolves like any other.
    offered[column.name] = isListType(column.type) ? (membersOfDraft(value) ?? value) : value
    const companion = companionKeyOf(column)
    if (companion === undefined) continue
    offered[companion] = value.trim() === '' ? '' : (draft[companion] ?? '')
  }
  return offered
}

/**
 * A line a read refused, as the fields of a row to put right by hand (D-540): exactly what
 * the file said, and a key the format has no field for left out.
 */
export function draftOfOffered(
  format: Format,
  offered: Readonly<Record<string, unknown>>,
): RowDraft {
  const keys = new Set(offeredKeysOf(format))
  const draft: Record<string, string> = {}
  for (const [key, value] of Object.entries(offered)) {
    if (!keys.has(key)) continue
    const text =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : Array.isArray(value)
            ? value.length === 1 ? String(value[0]) : draftOfMembers(value.map(String))
            : undefined
    if (text !== undefined && text.trim() !== '') draft[key] = text
  }
  return draft
}

/** One field changed, leaving the rest of the row exactly as it was. */
export function withField(draft: RowDraft, key: string, text: string): RowDraft {
  return { ...draft, [key]: text }
}

/**
 * Whether anything has been typed — what *Add* is disabled on. Ask it of `offeredOf`'s answer,
 * so a carried currency alone is still empty; `coerceRow` would take a blank row of a format with no required column.
 */
export function isEmpty(draft: Readonly<Record<string, string | readonly string[]>>): boolean {
  return Object.values(draft).every((text) => (typeof text === 'string' ? text.trim() === '' : text.length === 0))
}

/**
 * A `links` field's text — the JSON list of the ids it holds, `""` for none (D-300).
 * A list rather than names joined by a comma, because a name
 * may hold one; the field draws the members by name.
 */
export function draftOfMembers(ids: readonly string[]): string {
  return ids.length === 0 ? '' : JSON.stringify(ids)
}

/** The ids a `links` field holds, or nothing when its text is not a list. */
export function membersOfDraft(text: string): readonly string[] | undefined {
  return text.trim() === '' ? [] : stringListOf(text)
}
