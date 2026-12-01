/**
 * The same source, read again (D-408): it updates the rows the last read wrote, adds what is new, names what is gone.
 * - A line's key: a note's file name; a note item's note and place (`Pancakes.md, item 3`);
 *   else the value of a unique column the reading fills (D-226, D-255); else none, and it only adds.
 * - Same, changed (written over), or edited here — a person changed it since, so it is left and named.
 * - A unique column matches every row of the format, whoever wrote it; only this source's rows can be gone,
 *   and gone is named, never removed unasked. No unique column, no guessed match (D-224).
 */

import {
  isLinkType,
  isListType,
  labelColumn,
  moneyColumnNames,
  quantityColumnNames,
  storedColumnsOf,
  type ColumnDeclaration,
  type FormatDeclaration,
} from './declaration.ts'
import type { ReadResult, ReadTable, Reading } from './reading.ts'
import { companionKeyOf, type StoredRow, type StoredValue } from './row.ts'
import { fingerprint64 } from '@/core/hash.ts'
import { listed } from '@/core/text.ts'
import { Format } from './format.ts'

/** How a read's lines are told apart from one read to the next. */
export type SourceKey =
  | { readonly kind: 'NAMED'; readonly items?: boolean | undefined }
  | { readonly kind: 'COLUMN'; readonly column: string }
  | { readonly kind: 'NONE' }

/** The types a key column may be — a value written the same way twice. */
const KEYABLE: ReadonlySet<string> = new Set(['text', 'integer', 'date', 'decimal', 'month'])

/** What keys this read's lines: the file's own row names, a unique column, or nothing. */
export function sourceKeyOf(format: Format, reading: Reading, table: ReadTable): SourceKey {
  // A note's item is named by its note and its place in it.
  if (table.rowNames !== undefined) return table.keyedBy === undefined ? { kind: 'NAMED' } : { kind: 'NAMED', items: true }
  const mapped = new Set(reading.columns.map((each) => each.key))
  const candidates = format.columns.filter(
    (column) => column.unique && mapped.has(column.name) && KEYABLE.has(column.type),
  )
  const naming = labelColumn(format.declaration)
  const column = candidates.find((each) => each.name === naming?.name) ?? candidates[0]
  return column === undefined ? { kind: 'NONE' } : { kind: 'COLUMN', column: column.name }
}

/** How the lines are keyed, in the words a person reads it in. */
export function keySentence(key: SourceKey): string {
  switch (key.kind) {
    case 'NAMED':
      return key.items === true ? 'by its note and its place in it' : 'by its file name'
    case 'COLUMN':
      return `by ${key.column}, which is unique`
    case 'NONE':
      return 'by nothing — the format has no unique column the reading fills'
  }
}

/**
 * Why a read is not keyed, in one sentence: reading the file again —
 * or next month's — adds every line again, and nothing else is matched on.
 */
export function unkeyedSentence(format: Format, reading: Reading): string {
  const unique = format.columns.filter((column) => column.unique && KEYABLE.has(column.type))
  const again = 'so reading this file again, or a later export of it, adds every line again rather than updating rows'
  const mapped = new Set(reading.columns.map((each) => each.key))
  const unfilled = unique.filter((column) => !mapped.has(column.name)).map((column) => column.name)
  if (unfilled.length === 0) return `${format.declaration.title} has no unique column to find a row by, ${again}.`
  const named = listed(unfilled)
  return `${named} ${unfilled.length === 1 ? 'is' : 'are'} unique but this reading does not fill ${unfilled.length === 1 ? 'it' : 'them'}, ${again}.`
}

/**
 * Each line's key, at its place in `read.rows` — a line that did not type keeps
 * its key too, so the row it would have updated is not called gone.
 */
export function lineKeys(key: SourceKey, table: ReadTable, read: ReadResult): readonly (string | undefined)[] {
  return read.rows.map((row) => {
    if (key.kind === 'NAMED') return table.rowNames?.[row.line]
    if (key.kind === 'NONE') return undefined
    return keyText(row.cells?.[key.column] ?? row.offered[key.column])
  })
}

function keyText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * Every key a read fills, across all its lines, in one order — less, given
 * `fills`, the keys of columns the reading does not map: a typed row holds a
 * null for every column, and a column no file of this reading has is not one
 * a read again may clear.
 */
export function filledKeys(
  rows: readonly Readonly<Record<string, StoredValue>>[],
  fills?: ReadonlySet<string>,
): readonly string[] {
  return [...new Set(rows.flatMap((cells) => Object.keys(cells)))].filter((key) => fills?.has(key) ?? true).sort()
}

/**
 * The stored keys a reading fills: each column it maps or fixes, as a
 * row holds it — a money column's two, a list by its name — and a currency or
 * unit given alone as only that key.
 */
export function readingFills(format: Format, reading: Reading): ReadonlySet<string> {
  const named = new Set([
    ...reading.columns.map((each) => each.key),
    ...reading.fixed.filter((each) => each.value.trim() !== '').map((each) => each.key),
    ...(reading.header === undefined ? [] : [reading.header.link]),
  ])
  return new Set(
    format.columns.flatMap((column) => {
      if (named.has(column.name)) return isListType(column.type) ? [column.name] : storedColumnsOf(column)
      const companion = companionKeyOf(column)
      if (companion === undefined || !named.has(companion)) return []
      return column.type === 'money' ? [moneyColumnNames(column).currency] : [quantityColumnNames(column).unit]
    }),
  )
}

/**
 * The mark of what a read put in a row — `<hash>:name,kcal`, a hash of its filled cells and
 * the keys covered. Links are left out: a text document mints ids afresh on every open (D-247).
 */
export function writtenMark(
  format: Format,
  cells: Readonly<Record<string, StoredValue>>,
  keys: readonly string[],
): string {
  const links = new Set(format.columns.filter((column) => isLinkType(column.type)).map((column) => column.name))
  const covered = keys.filter((key) => !links.has(key))
  return `${markOf(cells, covered)}:${covered.join(',')}`
}

function markOf(cells: Readonly<Record<string, StoredValue>>, keys: readonly string[]): string {
  return fingerprint64(JSON.stringify(keys.map((key) => [key, cells[key] ?? null])))
}


/** Whether a row still holds what a read put in it — false when a person changed it since. */
export function stillAsWritten(cells: Readonly<Record<string, StoredValue>>, written: string): boolean {
  const at = written.indexOf(':')
  if (at === -1) return true
  const keys = written.slice(at + 1) === '' ? [] : written.slice(at + 1).split(',')
  return markOf(cells, keys) === written.slice(0, at)
}

/** One row a source wrote before, and what keys it. */
export interface SourceRecord {
  readonly rowId: string
  readonly key: string
  /** `writtenMark` when the read wrote the row; absent for a record with none. */
  readonly written: string | undefined
}

/** A row of the source, named for a person. */
interface SourceRow {
  readonly key: string
  readonly rowId: string
  /** The row's name, when its format has a name column and the row fills it. */
  readonly name: string | undefined
}

export interface Rereading {
  /** How lines are keyed. */
  readonly key: SourceKey
  /** Per staged row, the row it is — `undefined` for a line that adds one. */
  readonly matched: readonly (string | undefined)[]
  /** Per staged row, whether its cells are written over the row it is. */
  readonly update: readonly boolean[]
  /** Per staged row, its key. */
  readonly keys: readonly (string | undefined)[]
  readonly changed: readonly (SourceRow & { readonly columns: readonly string[] })[]
  readonly same: number
  /** A person changed the row since the last read; it is left as it is. */
  readonly edited: readonly SourceRow[]
  /** The keys of the lines that add a row (or the line, when it has no key). */
  readonly added: readonly string[]
  /** Rows of the source whose line is gone — named, never removed unasked. */
  readonly gone: readonly SourceRow[]
}

/**
 * Compare a read against what its source wrote before.
 *
 * `keys` is per staged row and `refused` the keys of lines that did not type;
 * `current` is every recorded row as it is now — a record whose row has gone
 * is not in it, and is no row of the source.
 */
export function compareRereading(input: {
  readonly declaration: FormatDeclaration
  readonly key: SourceKey
  readonly staged: readonly StoredRow[]
  readonly keys: readonly (string | undefined)[]
  readonly refused: ReadonlySet<string>
  readonly records: readonly SourceRecord[]
  /**
   * Rows of the format another source or a person wrote, each found by the
   * unique column the read keys on: matched like a record, never gone,
   * since this source never held them.
   */
  readonly elsewhere?: readonly SourceRecord[] | undefined
  readonly current: ReadonlyMap<string, StoredRow>
  /** The keys the reading fills (`readingFills`); every key a line holds when absent. */
  readonly fills?: ReadonlySet<string> | undefined
}): Rereading {
  const { declaration, staged, keys, records, current } = input
  const naming = labelColumn(declaration)
  const nameOf = (row: StoredRow | undefined): string | undefined => {
    const value = naming === undefined ? undefined : row?.cells[naming.name]
    return typeof value === 'string' && value !== '' ? value : undefined
  }
  const byKey = new Map<string, SourceRecord>()
  for (const record of records) {
    if (current.has(record.rowId) && !byKey.has(record.key)) byKey.set(record.key, record)
  }
  // What this source holds is gone when its line is; a row found elsewhere is not.
  const ours = new Map(byKey)
  const held = new Set([...byKey.values()].map((record) => record.rowId))
  for (const record of input.elsewhere ?? []) {
    if (current.has(record.rowId) && !byKey.has(record.key) && !held.has(record.rowId)) {
      byKey.set(record.key, record)
      held.add(record.rowId)
    }
  }
  const filled = filledKeys(
    staged.map((row) => row.cells),
    input.fills,
  )

  const matched: (string | undefined)[] = []
  const update: boolean[] = []
  const changed: (SourceRow & { readonly columns: readonly string[] })[] = []
  const edited: SourceRow[] = []
  const added: string[] = []
  let same = 0
  const seen = new Set<string>()

  for (const [at, row] of staged.entries()) {
    const key = keys[at]
    const record = key === undefined || seen.has(key) ? undefined : byKey.get(key)
    if (key !== undefined) seen.add(key)
    const now = record === undefined ? undefined : current.get(record.rowId)
    if (record === undefined || now === undefined || key === undefined) {
      matched.push(undefined)
      update.push(false)
      added.push(key ?? row.id)
      continue
    }
    matched.push(record.rowId)
    const columns = differing(Format.of(declaration), row.cells, now.cells, filled)
    if (columns.length === 0) {
      update.push(false)
      same += 1
      continue
    }
    const named = { key, rowId: record.rowId, name: nameOf(now) }
    if (record.written !== undefined && !stillAsWritten(now.cells, record.written)) {
      update.push(false)
      edited.push(named)
      continue
    }
    update.push(true)
    changed.push({ ...named, columns })
  }

  const gone = [...ours.values()]
    .filter((record) => !seen.has(record.key) && !input.refused.has(record.key))
    .map((record) => ({ key: record.key, rowId: record.rowId, name: nameOf(current.get(record.rowId)) }))

  return { key: input.key, matched, update, keys, changed, same, edited, added, gone }
}

/** The columns a line would change in a row, by the column's name, in declaration order. */
function differing(
  format: Format,
  line: Readonly<Record<string, StoredValue>>,
  row: Readonly<Record<string, StoredValue>>,
  filled: readonly string[],
): readonly string[] {
  const keys = filled.filter((key) => JSON.stringify(line[key] ?? null) !== JSON.stringify(row[key] ?? null))
  const columns = new Set(keys.map((key) => columnOf(format, key)?.name ?? key))
  return format.columns.map((column) => column.name).filter((name) => columns.has(name))
}

function columnOf(format: Format, key: string): ColumnDeclaration | undefined {
  return format.columns.find((column) => {
    if (column.name === key) return true
    if (column.type === 'money') {
      const names = moneyColumnNames(column)
      return names.minor === key || names.currency === key
    }
    if (column.type === 'quantity') {
      const names = quantityColumnNames(column)
      return names.amount === key || names.unit === key
    }
    return false
  })
}
