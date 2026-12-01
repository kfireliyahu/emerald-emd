/**
 * **A filter that matches nothing names the near values** (M66 U3, D-662).
 *
 * `format_rows unit match:{ref:"U1"}` answered *No unit rows match* while
 * `M32 U1` was a row, and the session concluded the row was missing. When one
 * column of an exact `match` (or an edit's `where`) alone excludes every row,
 * the answer names up to five values that column holds which are *near* the
 * one asked — the same after spacing and punctuation (`D-657` for `D657`),
 * ending with it, or holding it as a whole word (`M32 U1` for `U1`) — and the
 * call that finds them. Never an edit distance: `U10` is not near `U1`, and a
 * guess that names an unrelated row is worse than the plain miss.
 *
 * Only text, enum and link columns, held to one value: a list, a `not`, a
 * range or a date window says something else, and a column the match needs
 * together with another (each finds rows, the two do not) is not one to guess
 * about.
 */

import type { Database } from 'sql.js'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { matchCells } from '@/data/repositories/formatFilterRepository.ts'
import { countRows } from '@/data/repositories/formatRowRepository.ts'
import { columnValues } from '@/data/repositories/formatValuesRepository.ts'

/** The most near values one column names. */
export const NEAR_MOST = 5

const NEAR_TYPES: ReadonlySet<string> = new Set(['text', 'enum', 'link'])

export interface NearColumn {
  readonly column: string
  readonly asked: string
  /** What each is called (a link: the linked row's name) and what a call writes for it. */
  readonly values: readonly { readonly label: string; readonly value: string }[]
  /** Near values past the first five. */
  readonly more: number
}

/**
 * Each column of `raw` that alone excludes every row, with the values it holds
 * near the one asked — only the columns that have some.
 */
export function nearValues(
  db: Database,
  declaration: FormatDeclaration,
  raw: Readonly<Record<string, unknown>>,
  declarations: readonly FormatDeclaration[],
): readonly NearColumn[] {
  const found: NearColumn[] = []
  for (const [name, asked] of Object.entries(raw)) {
    if (typeof asked !== 'string' || asked.trim() === '') continue
    const column = declaration.columns.find((each) => each.name === name)
    if (column === undefined || !NEAR_TYPES.has(column.type)) continue
    const alone = matchCells(db, declaration, { [name]: asked }, declarations)
    if (!alone.ok || countRows(db, declaration, { match: alone.value }) > 0) continue
    const held = columnValues(db, declaration, name, {}, declarations)
    if (!held.ok || held.value.kind !== 'VALUES') continue
    const near = held.value.values
      .filter((each) => each.count > 0)
      .map((each, at) => ({ each, at, rank: nearness(each.label, asked) }))
      .filter((one): one is typeof one & { rank: number } => one.rank !== undefined)
      .sort((a, b) => a.rank - b.rank || a.at - b.at)
    if (near.length === 0) continue
    found.push({
      column: name,
      asked: asked.trim(),
      values: near.slice(0, NEAR_MOST).map(({ each }) => ({ label: each.label, value: each.value })),
      more: Math.max(0, near.length - NEAR_MOST),
    })
  }
  return found
}

/** The squashed form: no case, no spacing, no punctuation or symbols. */
function squashed(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

const WORDY = /[\p{L}\p{N}]/u

/**
 * How near `held` is to `asked`, nearest first — 0 the same squashed, 1 ending
 * with it, 2 holding it — or nothing. Ending and holding are at a word's edge:
 * the asked value is never part of a longer word or number.
 */
export function nearness(held: string, asked: string): number | undefined {
  const a = asked.trim().toLowerCase()
  const h = held.trim().toLowerCase()
  if (a === '' || h === a) return undefined
  const s = squashed(a)
  if (s !== '' && squashed(h) === s) return 0
  const edge = (at: number): boolean => {
    const before = at === 0 || !WORDY.test(h[at - 1] ?? '') || !WORDY.test(a[0] ?? '')
    const end = at + a.length
    const after = end === h.length || !WORDY.test(h[end] ?? '') || !WORDY.test(a[a.length - 1] ?? '')
    return before && after
  }
  if (h.endsWith(a) && edge(h.length - a.length)) return 1
  for (let at = h.indexOf(a); at !== -1; at = h.indexOf(a, at + 1)) {
    if (edge(at)) return 2
  }
  return undefined
}

/** A filter object as a call writes it: `{ref: "M32 U1"}`. */
function written(object: Readonly<Record<string, unknown>>): string {
  return `{${Object.entries(object)
    .map(([name, value]) => `${name}: ${JSON.stringify(value)}`)
    .join(', ')}}`
}

function named(near: NearColumn): string {
  const labels = near.values.map((each) => each.label)
  const listed =
    near.more > 0
      ? `${labels.join(', ')} and ${String(near.more)} more`
      : labels.length === 1
        ? labels[0] ?? ''
        : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1] ?? ''}`
  return `${near.column} holds no ${near.asked}, but holds ${listed}`
}

/** For `format_rows`: each column's near values and the `match` that finds them. */
export function nearMatchText(near: readonly NearColumn[]): string {
  return near
    .map((each) => {
      const values = each.values.map((one) => one.value)
      const call = written({ [each.column]: values.length === 1 ? values[0] : values })
      return `${named(each)}: \`match:${call}\` finds ${values.length === 1 ? 'it' : 'them'}.`
    })
    .join(' ')
}

/** For an edit's `where`: each column's near values and the `where` that names the first. */
export function nearWhereText(near: readonly NearColumn[], where: Readonly<Record<string, unknown>>): string {
  return near
    .map((each) => {
      const call = written({ ...where, [each.column]: each.values[0]?.value })
      return `${named(each)}: \`where:${call}\` names ${each.values.length === 1 && each.more === 0 ? 'it' : 'the first'}.`
    })
    .join(' ')
}
