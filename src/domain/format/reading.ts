/**
 * A reading: a document's columns pointed at a format's keys (D-226).
 * - The person maps the columns; the code only guesses, and shows the guess (D-013).
 * - A reading says which cell is which key; `coerceRow` alone says whether it is a value (D-138).
 * - A `link` is filled from a cell only by an exact name the target declares unique (D-255,
 *   D-256, D-261); matching is the repository's (`resolveReadLinks`).
 * - No SQLite and no parser here: a cell arrives typed as the file typed it (`ReadCell`).
 */

import { cleanText, normalizeHeader, parseFigureText } from '@/core/text.ts'
import {
  inferNumericDateOrder,
  parseNumericDate,
  toISODate,
  tryLocalDate,
  type NumericDateOrder,
} from '@/core/time.ts'

import { CURRENCIES } from './currency.ts'
import {
  companionKeyOf,
  coerceRow,
  currencyKeyOf,
  offeredKeysOf,
  type StoredRow,
  type StoredValue,
} from './row.ts'
import { isLinkType, labelColumn, namingScope, type ColumnDeclaration, type FormatDeclaration } from './declaration.ts'
import { timeOfDayFraction } from './span.ts'
import { SEEDED_UNITS, type UnitTable } from './unit.ts'
import { Format } from './format.ts'

/* ------------------------------------------------------------- what a cell is */

/**
 * One cell of a document, as the file itself typed it — not flattened to text, or a
 * date serial like `44087` would have to be guessed back from a number.
 * `text` is on every kind so a problem can quote the cell as the person's file shows it.
 */
export type ReadCell =
  | { readonly kind: 'empty'; readonly text: string }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'number'; readonly text: string; readonly value: number }
  | { readonly kind: 'boolean'; readonly text: string; readonly value: boolean }
  | {
      readonly kind: 'date'
      readonly text: string
      readonly year: number
      readonly month: number
      readonly day: number
    }

/** A document as a rectangle of cells. Blank rows are kept: row `i` here is row `i + 1` of the file. */
export interface ReadTable {
  readonly rows: readonly (readonly ReadCell[])[]
  readonly columnCount: number
  /**
   * Per column, what joins a list the file itself held as a list (a note's `tags: [a, b]`);
   * a mapping onto an `enums` or `links` key splits by it unasked. A spreadsheet has none.
   */
  readonly separators?: readonly (string | undefined)[] | undefined
  /**
   * Per row, what the file calls it where a line number names nothing a person
   * can look for — a note's file name. A refusal names the row by it.
   */
  readonly rowNames?: readonly (string | undefined)[] | undefined
  /**
   * Per column, whether the file wrote it in prose — a note body's links. Such a link is a
   * mention: a member naming no row is left out and reported, never refusing the row.
   */
  readonly prose?: readonly boolean[] | undefined
  /**
   * Per column, the source whose rows its cells name by the key each row was written under
   * (D-408) — a note's items carry their note's file name. Resolved through that source's
   * rows, never by a name.
   */
  readonly keyedBy?: readonly (string | undefined)[] | undefined
  /** Per column, which part of a note's item it holds — guessed by what it is. */
  readonly parts?: readonly (ItemPart | undefined)[] | undefined
}

/** The parts of a note's item the guess maps by what they are, not by their header's words. */
export type ItemPart = 'figure' | 'unit' | 'link' | 'checked' | 'text'

/**
 * What a link to a row this same read writes holds until that row exists: its line.
 * `recordIntake` swaps in the real id in the same transaction, so two notes that link
 * each other are both filled.
 */
export function pendingRowId(line: number): string {
  return `(this read's line ${String(line + 1)})`
}

/**
 * A row's links to rows of its own read, each set to the id `idOf` gives its
 * line — or left standing in when it gives none.
 */
export function withPendingRows(
  declaration: Pick<FormatDeclaration, 'name' | 'columns'>,
  cells: Readonly<Record<string, StoredValue>>,
  idOf: (line: number) => string | undefined,
): Readonly<Record<string, StoredValue>> {
  let out: Record<string, StoredValue> | undefined
  const swap = (value: string): string => {
    const line = pendingRowLine(value)
    return line === undefined ? value : (idOf(line) ?? value)
  }
  for (const column of declaration.columns) {
    if (!isLinkType(column.type) || column.target !== declaration.name) continue
    const value = cells[column.name]
    if (typeof value === 'string') {
      const next = swap(value)
      if (next !== value) (out ??= { ...cells })[column.name] = next
    } else if (Array.isArray(value)) {
      const next = (value as readonly string[]).map(swap)
      if (next.some((each, at) => each !== value[at])) (out ??= { ...cells })[column.name] = next
    }
  }
  return out ?? cells
}

/** The line a `pendingRowId` stands for, or `undefined` for any other value. */
function pendingRowLine(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^\(this read's line (\d+)\)$/.exec(value)
  return match === null ? undefined : Number(match[1]) - 1
}

/** How a row of a table is named to a person: its own name, else its line. */
export function rowLabel(table: ReadTable | undefined, line: number): string {
  return table?.rowNames?.[line] ?? `line ${String(line + 1)}`
}

/**
 * Which way round a written date is — core's, not the pack's, since the engine imports no
 * pack. `ymd` is needed: reading `2026-09-18` as day-first fails from the 13th of the month.
 */
export type DateOrder = NumericDateOrder

/* --------------------------------------------------------- what a reading is */

/**
 * One sheet column, bound to one key of `offeredKeysOf` — a column's name or a companion
 * (`amount_currency`). Binding keys, not columns, lets a currency come from a column or be
 * fixed for the file with no special case.
 */
export interface ReadingColumn {
  /** The index of the column in the file. */
  readonly index: number
  readonly key: string
  /**
   * What splits a cell into members for an `enums` or `links` key (D-398) — `,` for
   * `vegan, quick`. Stated by the mapping, never guessed: absent, a cell is one member.
   */
  readonly separator?: string | undefined
}

/** A key whose value is the same for every row of this file, chosen once by a person. */
interface ReadingFixed {
  readonly key: string
  readonly value: string
}

/** How one kind of document is read onto one format — stored, and offered back for a file whose header matches. */
export interface Reading {
  /** The format this reads onto, by name. */
  readonly format: string
  /** Index of the header row in the table. Rows under it are data. */
  readonly headerRow: number
  readonly dateOrder: DateOrder
  readonly columns: readonly ReadingColumn[]
  /** Keys no column supplies: a currency for the whole file, a unit, a parent row. */
  readonly fixed: readonly ReadingFixed[]
  /**
   * The one row of a second format this file also writes, and every line links to (D-262) —
   * a statement's printed total, its period, its card. Absent: lines only.
   */
  readonly header?: ReadingHeader | undefined
}

/**
 * One key of the header row, filled by one cell: a position, never a value (D-137).
 * `row` below zero counts from the last row that holds anything — a printed total's row
 * moves with every statement, its distance from the end does not.
 */
export interface ReadingHeaderCell {
  readonly key: string
  readonly row: number
  readonly index: number
}

/** The header row a reading writes: which format, which link of the lines, and where its values are. */
export interface ReadingHeader {
  /** The format the header row is a row of — `statement`. */
  readonly format: string
  /** The lines' `link` column that points at it — `statement`. Filled by the reading, never by the file. */
  readonly link: string
  readonly cells: readonly ReadingHeaderCell[]
  /** Keys whose value is the same for the whole file: the card, a currency. */
  readonly fixed: readonly ReadingFixed[]
}

/** What a line's link to its header holds until `recordIntake` writes the header and sets its id. */
export const PENDING_HEADER = "(this file's header row)"

/* ------------------------------------------------------------ the signature */

/**
 * What makes two files the same kind: their header cells, normalized and sorted — sorted so
 * a moved column still matches, and text rather than a hash so overlap can be measured (D-139).
 */
export function readingSignature(table: ReadTable, headerRow: number): string {
  const row = table.rows[headerRow] ?? []
  return row
    .map((cell) => normalizeHeader(cell.text))
    .filter((text) => text !== '')
    .sort()
    .join('|')
}

/**
 * The header in the file's order, normalized as the signature is (`''` for an empty cell) —
 * so a moved column can be followed by name rather than read wrongly by position.
 */
export function readingHeaderCells(table: ReadTable, headerRow: number): readonly string[] {
  const row = table.rows[headerRow] ?? []
  return Array.from({ length: Math.max(table.columnCount, row.length) }, (_, index) =>
    normalizeHeader(row[index]?.text ?? ''),
  )
}

/** How much two signatures share, intersection over union (`1` the same); the caller decides what is close. */
export function signatureOverlap(a: string, b: string): number {
  const left = new Set(a.split('|').filter((each) => each !== ''))
  const right = new Set(b.split('|').filter((each) => each !== ''))
  if (left.size === 0 && right.size === 0) return 1
  let shared = 0
  for (const each of left) if (right.has(each)) shared += 1
  return shared / (left.size + right.size - shared)
}

/* --------------------------------------------------- refusing before it runs */

/**
 * What is wrong with a reading, said before it runs — once, on the mapping, rather than as
 * four hundred identical row problems. Each names its key so the surface can put it beside
 * the select that caused it (D-219).
 */
export interface ReadingProblem {
  /** The key this is about, or `undefined` when it is about the reading as a whole. */
  readonly key: string | undefined
  readonly message: string
}

export function readingProblems(
  format: Format,
  reading: Reading,
  table: ReadTable | undefined,
  /** The document's formats by name, for judging a link bound to a column; without them no column fills a link. */
  formats?: ReadonlyMap<string, Format>,
): readonly ReadingProblem[] {
  const problems: ReadingProblem[] = []

  if (reading.format !== format.name) {
    problems.push({
      key: undefined,
      message: `This reading is for ${reading.format}, and the format is ${format.name}.`,
    })
    return problems
  }

  const known = new Set(offeredKeysOf(format))
  const bound = new Map<string, number>()

  for (const each of reading.columns) {
    if (!known.has(each.key)) {
      problems.push({
        key: each.key,
        message: `${format.name} has no ${each.key}. Its keys are ${[...known].join(', ')}.`,
      })
      continue
    }
    bound.set(each.key, (bound.get(each.key) ?? 0) + 1)
    // A separator splits a cell into members, which only several of a list has.
    if (each.separator !== undefined) {
      const column = format.column(each.key)
      if (each.separator === '') {
        problems.push({ key: each.key, message: `${each.key} is split by a separator with nothing in it. Name one, like a comma.` })
      } else if (column?.type !== 'enums' && column?.type !== 'links') {
        problems.push({
          key: each.key,
          message: `${each.key} is split by "${each.separator}", and only a column holding several of a list is split.`,
        })
      }
    }
  }

  for (const each of reading.fixed) {
    if (!known.has(each.key)) {
      problems.push({
        key: each.key,
        message: `${format.name} has no ${each.key}. Its keys are ${[...known].join(', ')}.`,
      })
      continue
    }
    if (cleanText(each.value) === '') continue
    bound.set(each.key, (bound.get(each.key) ?? 0) + 1)
  }

  // The header's link is the reading's to fill: a column or a fixed
  // value for it as well would be two answers to which row a line belongs to.
  const headerLink = reading.header?.link
  if (headerLink !== undefined && known.has(headerLink)) {
    bound.set(headerLink, (bound.get(headerLink) ?? 0) + 1)
  }

  for (const [key, count] of bound) {
    if (count > 1) {
      problems.push({
        key,
        message:
          key === headerLink
            ? `${key} is the link to this file's header row, so the reading fills it — not a column and not a fixed value.`
            : `${key} is filled ${count} times over. A key takes one column or one fixed value, not both.`,
      })
    }
  }

  for (const column of format.columns) {
    const companion = companionKeyOf(column)
    const hasValue = bound.has(column.name)

    if (column.required && !hasValue) {
      problems.push({
        key: column.name,
        message: `${column.name} is required, so a column of the file has to fill it.`,
      })
    }

    if (companion !== undefined && hasValue && !bound.has(companion)) {
      problems.push({
        key: companion,
        message: companionDemand(column, companion),
      })
    }

    if (companion !== undefined && !hasValue && bound.has(companion)) {
      problems.push({
        key: companion,
        message: `${companion} is filled and ${column.name} is not, so there is nothing for it to be about.`,
      })
    }

    // A link is read from a cell only by a unique name, or a cell could name two rows
    // (D-261). A column keyed by a source is the exception: it names one row by the file
    // it was written from, so it fills one `link`, unique name or not.
    const keyed = reading.columns.some(
      (each) => each.key === column.name && table?.keyedBy?.[each.index] !== undefined,
    )
    if (keyed && isLinkType(column.type)) {
      if (column.type !== 'link' || column.target === undefined || formats?.get(column.target) === undefined) {
        problems.push({
          key: column.name,
          message: `${column.name} is filled from the note each item sits in, which is one row — so only a link to the notes' format can take it.`,
        })
      }
    } else if (!keyed && isLinkType(column.type) && reading.columns.some((each) => each.key === column.name)) {
      const problem = linkColumnProblem(column, formats, parentsOf(format, bound))
      if (problem !== undefined) problems.push({ key: column.name, message: problem })
    }
  }

  if (bound.size === 0) {
    problems.push({ key: undefined, message: 'Nothing is mapped yet.' })
  }

  if (table !== undefined) {
    if (reading.headerRow < 0 || reading.headerRow >= table.rows.length) {
      problems.push({ key: undefined, message: 'The header row is not a row of this file.' })
    }
    for (const each of reading.columns) {
      if (each.index < 0 || each.index >= table.columnCount) {
        problems.push({
          key: each.key,
          message: `${each.key} is mapped to a column this file does not have.`,
        })
      }
    }
  }

  return problems
}

function linkColumnProblem(
  column: ColumnDeclaration,
  formats: ReadonlyMap<string, Format> | undefined,
  /** Formats this reading names a parent row of; a target named within its parent need not be unique. */
  parents: ReadonlySet<string> = new Set(),
): string | undefined {
  const target = column.target ?? 'another format'
  const instead = `Or pick one ${target} for the whole file.`
  const declared = column.target === undefined ? undefined : formats?.get(column.target)
  if (declared === undefined) {
    return `${column.name} points at a row of ${target}, and a column of a file cannot fill it here. ${instead}`
  }
  const naming = labelColumn(declared)
  if (naming === undefined) {
    return (
      `${column.name} points at a row of ${target}, which has no text column to call a row by, ` +
      `so no cell of a file can name one. ${instead}`
    )
  }
  if (naming.unique !== true) {
    const scope = namingScope(declared.declaration)
    if (scope !== undefined && parents.has(scope.target)) return undefined
    const within =
      scope === undefined
        ? ''
        : ` Or fill this file's ${scope.target} — ${target} is one row per ${scope.name}, ${naming.name}, so a ${naming.name} is read within it.`
    return (
      `${column.name} points at a row of ${target}, and a column of a file may fill it only by ` +
      `${target}'s ${naming.name} — which is not unique, so a cell could name two rows. ` +
      `Declare ${naming.name} unique first.${within} ${instead}`
    )
  }
  return undefined
}

/**
 * The formats a reading's `link` columns point at — those it fills, when
 * `bound` says which, or every one, for a guess that cannot know yet.
 */
function parentsOf(format: Format, bound?: ReadonlyMap<string, number>): ReadonlySet<string> {
  return new Set(
    format.columns.flatMap((column) =>
      column.type === 'link' && column.target !== undefined && (bound === undefined || bound.has(column.name))
        ? [column.target]
        : [],
    ),
  )
}

function companionDemand(column: ColumnDeclaration, companion: string): string {
  if (column.type === 'money') {
    return (
      `${column.name} is money, so every row needs ${companion}: a column of the file, ` +
      'or one currency for the whole file if it only holds one.'
    )
  }
  return (
    `${column.name} is a quantity, so every row needs ${companion}: a column of the file, ` +
    'or one unit for the whole file if every row is in the same one.'
  )
}

/* --------------------------------------------------------- the header row */

/**
 * What is wrong with a reading's header, said before it runs (D-262): `readingProblems`'
 * rules for the one row, plus the lines' link has to point at the header's format.
 * `headerDeclaration` is `undefined` when the document declares no such format.
 */
export function headerProblems(
  format: Format,
  header: ReadingHeader,
  headerDeclaration: FormatDeclaration | undefined,
  table: ReadTable | undefined,
  formats?: ReadonlyMap<string, Format>,
): readonly ReadingProblem[] {
  const problems: ReadingProblem[] = []
  const at = (message: string, key?: string): void => {
    problems.push({ key: key ?? header.link, message })
  }

  if (headerDeclaration === undefined) {
    at(`This document declares no format called ${header.format} for the header row to be a row of.`)
    return problems
  }
  if (header.format === format.name) {
    at('The header row has to be a row of another format: a line is not its own statement.')
    return problems
  }

  const link = format.column(header.link)
  if (link === undefined || link.type !== 'link' || link.target !== header.format) {
    at(
      `${format.name} has no link called ${header.link} pointing at ${header.format}, so its ` +
        'lines could not belong to the header row. Add one first (`connect_formats`).',
    )
  }

  const known = new Set(offeredKeysOf(Format.of(headerDeclaration)))
  const bound = new Map<string, number>()
  const bind = (key: string): void => {
    if (!known.has(key)) {
      at(`${header.format} has no ${key}. Its keys are ${[...known].join(', ')}.`, key)
      return
    }
    bound.set(key, (bound.get(key) ?? 0) + 1)
  }
  for (const each of header.cells) bind(each.key)
  for (const each of header.fixed) if (cleanText(each.value) !== '') bind(each.key)

  for (const [key, count] of bound) {
    if (count > 1) at(`${key} is filled ${count} times over in the header. One cell or one value.`, key)
  }

  for (const column of headerDeclaration.columns) {
    const companion = companionKeyOf(column)
    const hasValue = bound.has(column.name)
    if (column.required && !hasValue) {
      at(
        `${header.format}'s ${column.name} is required, so a cell of the file or a fixed value has to fill it.`,
        column.name,
      )
    }
    if (companion !== undefined && hasValue && !bound.has(companion)) {
      at(companionDemand(column, companion), companion)
    }
    if (column.type === 'link' && header.cells.some((each) => each.key === column.name)) {
      const problem = linkColumnProblem(column, formats)
      if (problem !== undefined) at(problem, column.name)
    }
  }

  if (table !== undefined) {
    for (const each of header.cells) {
      const row = positionRow(table, each.row)
      if (row === undefined || each.index < 0 || each.index >= table.columnCount) {
        at(
          `${each.key} is read from row ${each.row}, column ${each.index}, which is not a cell of this file.`,
          each.key,
        )
      }
    }
  }

  return problems
}

/**
 * A position's row in this file, or `undefined`. Below zero counts back from the last row
 * that holds anything, since a spreadsheet trails blank rows.
 */
export function positionRow(table: ReadTable, row: number): number | undefined {
  if (!Number.isInteger(row)) return undefined
  if (row >= 0) return row < table.rows.length ? row : undefined
  let last = table.rows.length - 1
  while (last >= 0 && (table.rows[last] ?? []).every((cell) => cell.kind === 'empty')) last -= 1
  const found = last + 1 + row
  return found >= 0 && found <= last ? found : undefined
}

/** The header row, read — the one row a reading writes into its header format. */
export interface ReadHeader {
  readonly offered: Readonly<Record<string, unknown>>
  readonly cells: Readonly<Record<string, StoredValue>> | undefined
  readonly problem: string | undefined
}

/**
 * Read the header row off the file, through the same `valueOf` and `coerceRow` a line takes.
 * A header that does not type refuses the whole file: its lines would belong to nothing.
 */
export function readHeader(
  format: Format,
  header: ReadingHeader,
  table: ReadTable,
  order: DateOrder,
  units: UnitTable = SEEDED_UNITS,
): ReadHeader {
  const offered: Record<string, unknown> = {}
  for (const each of header.fixed) {
    const value = cleanText(each.value)
    if (value !== '') offered[each.key] = value
  }

  for (const each of header.cells) {
    const row = positionRow(table, each.row)
    if (row === undefined) continue
    const cell = table.rows[row]?.[each.index]
    if (cell === undefined || cell.kind === 'empty') continue
    const column = format.columns.find(
      (one) => one.name === each.key || companionKeyOf(one) === each.key,
    )
    offered[each.key] = column === undefined ? cell.text : valueOf(cell, each.key, column, order)
  }

  const coerced = coerceRow(format, offered, units)
  return {
    offered,
    cells: coerced.ok ? coerced.value : undefined,
    problem: coerced.ok ? undefined : `The header row: ${coerced.error}`,
  }
}

/* ------------------------------------------------------------- reading rows */

/** One row of the file, read. */
export interface ReadRow {
  /** The row's index in the file, so a problem names a line a person can go and look at. */
  readonly line: number
  /** What the reading offered, in `coerceRow`'s vocabulary. */
  readonly offered: Readonly<Record<string, unknown>>
  /** The cells, when this row typed. */
  readonly cells: Readonly<Record<string, StoredValue>> | undefined
  /** Why it did not, when it did not. */
  readonly problem: string | undefined
  /** Links a prose column named that no row answers to — left out of `cells`, the row still read. */
  readonly unlinked?: readonly UnlinkedName[] | undefined
}

/** One link written in prose that names no row, and was left out. */
export interface UnlinkedName {
  /** The links column it would have filled. */
  readonly key: string
  /** The name as the file wrote it. */
  readonly name: string
  readonly reason: string
}

export interface ReadResult {
  readonly rows: readonly ReadRow[]
  /** Rows under the header that were blank in every mapped column, and are not rows at all. */
  readonly blank: number
}

/**
 * Run a reading over a file. Every row is kept, a failed one with its problem and no cells
 * (D-149); a row blank in every mapped column is counted as blank, not as a failure.
 */
export function readRows(
  format: Format,
  reading: Reading,
  table: ReadTable,
  units: UnitTable = SEEDED_UNITS,
): ReadResult {
  const rows: ReadRow[] = []
  let blank = 0

  const fixed: Record<string, unknown> = {}
  for (const each of reading.fixed) {
    const value = cleanText(each.value)
    if (value !== '') fixed[each.key] = value
  }
  if (reading.header !== undefined) fixed[reading.header.link] = PENDING_HEADER
  // A row a header cell is read from (a printed total) is not a line that failed to type.
  const headerRows = new Set<number>()
  for (const each of reading.header?.cells ?? []) {
    const row = positionRow(table, each.row)
    if (row !== undefined) headerRows.add(row)
  }

  const keyTypes = new Map<string, ColumnDeclaration>()
  for (const column of format.columns) {
    keyTypes.set(column.name, column)
    const companion = companionKeyOf(column)
    if (companion !== undefined) keyTypes.set(companion, column)
  }

  for (let line = reading.headerRow + 1; line < table.rows.length; line += 1) {
    if (headerRows.has(line)) continue
    const row = table.rows[line] ?? []
    const offered: Record<string, unknown> = { ...fixed }
    let anything = false

    for (const each of reading.columns) {
      const cell = row[each.index]
      if (cell === undefined || cell.kind === 'empty') continue
      anything = true
      const column = keyTypes.get(each.key)
      offered[each.key] =
        column === undefined ? cell.text : valueOf(cell, each.key, column, reading.dateOrder, each.separator)
    }

    if (!anything) {
      blank += 1
      continue
    }

    // A currency or unit fixed for the file is what its amounts are in, so a row with no
    // amount takes none — else every amountless line is refused for a lone currency.
    for (const each of reading.fixed) {
      const column = keyTypes.get(each.key)
      if (column === undefined || companionKeyOf(column) !== each.key) continue
      if (offered[column.name] === undefined) delete offered[each.key]
    }

    const coerced = coerceRow(format, offered, units)
    rows.push({
      line,
      offered,
      cells: coerced.ok ? coerced.value : undefined,
      problem: coerced.ok ? undefined : coerced.error,
    })
  }

  return { rows, blank }
}

/**
 * The rows that typed, as rows the declaration's identities can be tallied over before any
 * is written. The id is the file's line — a stable key, since the real id is drawn at commit.
 */
export function stagedRows(read: ReadResult): readonly StoredRow[] {
  return read.rows.flatMap((row) =>
    row.cells === undefined ? [] : [{ id: `line ${row.line + 1}`, cells: row.cells }],
  )
}

/**
 * One cell, as the value `coerceRow` is owed for that key. Only the file's conversions
 * happen here; whether the result is allowed is `coerceValue`'s alone (D-138).
 */
function valueOf(
  cell: ReadCell,
  key: string,
  column: ColumnDeclaration,
  order: DateOrder,
  separator?: string | undefined,
): unknown {
  // A companion key — a currency code, a unit symbol — is text whatever the
  // cell's kind, and `coerceValue` is what judges it.
  if (key !== column.name) return cell.text.trim()
  // Split by the mapping's separator (D-398); nothing between two is no member, so
  // `vegan,,quick` is two.
  if (column.type === 'enums' || column.type === 'links') {
    const text = cell.text.trim()
    if (separator === undefined || separator === '') return [text]
    return text
      .split(separator)
      .map((each) => each.trim())
      .filter((each) => each !== '')
  }
  // A link is a name whatever the file typed it as: the text keeps `0417`'s leading zero.
  if (column.type === 'link') return cell.text.trim()

  switch (cell.kind) {
    case 'number':
      if (column.type === 'decimal') {
        // A spreadsheet's number is a double; fifteen significant digits keep every digit a
        // person typed and drop the float noise. Excess places are still refused, not rounded.
        return String(Number(cell.value.toPrecision(15)))
      }
      if (column.type === 'time') {
        // A spreadsheet keeps 09:30 as 0.395833…, a fraction of a day (D-335).
        return timeOfDayFraction(cell.value) ?? cell.text.trim()
      }
      if (column.type === 'percent') {
        // A spreadsheet keeps `12.5%` as 0.125; what it shows is what was typed (D-333, D-344).
        if (cell.text.trim().endsWith('%')) return cell.text.trim()
        return String(Number(cell.value.toPrecision(15)))
      }
      return column.type === 'text' || column.type === 'date' ? cell.text : cell.value
    case 'boolean':
      return column.type === 'text' ? cell.text : cell.value
    case 'date':
      if (column.type === 'month' && cell.day === 1) {
        // A spreadsheet's month is a date on the first; any other day is left for
        // `coerceValue` to refuse rather than cut to its month.
        return `${String(cell.year).padStart(4, '0')}-${String(cell.month).padStart(2, '0')}`
      }
      return column.type === 'date'
        ? (isoOf(cell.year, cell.month, cell.day) ?? cell.text)
        : cell.text
    case 'text':
      return fromText(cell.text, column, order)
    default:
      return undefined
  }
}

function fromText(text: string, column: ColumnDeclaration, order: DateOrder): unknown {
  switch (column.type) {
    case 'integer':
    case 'real':
    case 'money':
    case 'quantity':
      return parseFigure(text) ?? text
    case 'date':
      return parseDateText(text, order) ?? text
    default:
      return text.trim()
  }
}

function isoOf(year: number, month: number, day: number): string | undefined {
  const date = tryLocalDate(year, month, day)
  return date === undefined ? undefined : toISODate(date)
}

/** A figure as a document writes one, signs stripped; `undefined` when it does not parse, so `coerceValue` refuses the text. */
export function parseFigure(text: string): number | undefined {
  return parseFigureText(text, FIGURE_NOISE)
}

/** What a figure may carry beside its digits: a currency symbol, or a percent sign. */
const FIGURE_NOISE = /[₪$€£%]/g

/** A written date in the reading's order; a space separates parts and `26` is 2026, as real statements print. */
function parseDateText(text: string, order: DateOrder): string | undefined {
  const date = parseNumericDate(cleanText(text), order)
  return date === undefined ? undefined : toISODate(date)
}

/**
 * Which way round this file writes its dates, from the dates themselves. With no day over
 * twelve it is a default, which the mapper shows as a select rather than a fact.
 */
export function inferDateOrder(texts: readonly string[]): DateOrder {
  return inferNumericDateOrder(texts.map(cleanText))
}

/* ------------------------------------------------------------- the guessing */

/** How far down a header may be; real statements put theirs on row 4. */
const HEADER_SEARCH_DEPTH = 20

/**
 * Guess which row is the header and which column is which key (D-013). A header like no key
 * is left unmapped, never matched to the least-bad key: a wrong mapping that parses imports
 * cleanly and is wrong in every figure (D-114).
 */
export function guessReading(
  format: Format,
  table: ReadTable,
  formats?: ReadonlyMap<string, Format>,
  /** The formats the table's prose links name rows of (from `proseLinkNames`); absent when the caller could not look. */
  into?: ReadonlySet<string>,
  /** The format a keyed column's rows are rows of — a folder's notes, when its items are read beside them. */
  parent?: string,
  /** The one currency each money column's rows already hold, by currency key — for a file whose cells carry no sign. */
  held?: ReadonlyMap<string, string>,
): Reading {
  const headerRow = findHeaderRow(table)
  const header = table.rows[headerRow] ?? []

  const taken = new Set<string>()
  const columns: ReadingColumn[] = []
  // A currency key takes only a column of codes: `Charge amount` shares a word with
  // `amount_currency`, and figures read as a code refused every line of a card statement.
  const currencyKeys = format.columns.flatMap((column) => (column.type === 'money' ? [currencyKeyOf(column)] : []))

  for (const [index, cell] of header.entries()) {
    // Prose columns, item parts and keyed columns are guessed below by what they hold,
    // not by their header's words (`body links` is not the `body` column).
    if (table.prose?.[index] === true) continue
    if (table.parts?.[index] !== undefined || table.keyedBy?.[index] !== undefined) continue
    const closed = currencyKeys.length === 0 || isCodeColumn(table, headerRow, index) ? taken : new Set([...taken, ...currencyKeys])
    const key = matchKey(format, cell.text, closed, formats)
    if (key === undefined) continue
    taken.add(key)
    const separator = table.separators?.[index]
    const type = format.column(key)?.type
    columns.push(
      separator !== undefined && (type === 'enums' || type === 'links') ? { index, key, separator } : { index, key },
    )
  }

  // A body's links go onto the one `links` column pointing where they resolve — exactly
  // one, or none, since two would be a guess between them.
  for (const [index] of header.entries()) {
    if (table.prose?.[index] !== true) continue
    const fits = format.columns.filter(
      (column) =>
        column.type === 'links' &&
        !taken.has(column.name) &&
        formats !== undefined &&
        linkColumnProblem(column, formats, parentsOf(format)) === undefined &&
        (into === undefined || (column.target !== undefined && into.has(column.target))),
    )
    const only = fits.length === 1 ? fits[0] : undefined
    if (only === undefined) continue
    taken.add(only.name)
    const separator = table.separators?.[index]
    columns.push(separator === undefined ? { index, key: only.name } : { index, key: only.name, separator })
  }
  columns.push(...itemGuess(format, table, header.length, taken, formats, parent))
  columns.sort((a, b) => a.index - b.index)

  const dateColumns = columns.filter(
    (each) =>
      format.column(each.key)?.type === 'date',
  )
  const samples: string[] = []
  for (let line = headerRow + 1; line < table.rows.length && samples.length < 40; line += 1) {
    for (const each of dateColumns) {
      const cell = table.rows[line]?.[each.index]
      if (cell !== undefined && cell.kind === 'text') samples.push(cell.text)
    }
  }

  return withInferredCurrency(
    format,
    table,
    { format: format.name, headerRow, dateOrder: inferDateOrder(samples), columns, fixed: [] },
    held,
  )
}

/**
 * For each money column filled with no currency, the currency its cells' sign names
 * (`₪ 421.05` is ILS), else the one its rows already hold — fixed for the file, shown to
 * confirm. A sign two currencies share (`¥`, `kr`) names neither.
 */
export function withInferredCurrency(
  format: Format,
  table: ReadTable,
  reading: Reading,
  held?: ReadonlyMap<string, string>,
): Reading {
  const bound = new Set(reading.columns.map((each) => each.key))
  const fixed = new Set(reading.fixed.map((each) => each.key))
  const added = format.columns.flatMap((column) => {
    if (column.type !== 'money') return []
    const key = currencyKeyOf(column)
    if (!bound.has(column.name) || bound.has(key) || fixed.has(key)) return []
    const index = reading.columns.find((each) => each.key === column.name)?.index
    const code = (index === undefined ? undefined : signedCurrency(table, reading.headerRow, index)) ?? held?.get(key)
    return code === undefined ? [] : [{ key, value: code }]
  })
  return added.length === 0 ? reading : { ...reading, fixed: [...reading.fixed, ...added] }
}

/** The cells under the header of one column, as text: at most forty, none empty. */
function columnSamples(table: ReadTable, headerRow: number, index: number): readonly string[] {
  const samples: string[] = []
  for (let line = headerRow + 1; line < table.rows.length && samples.length < 40; line += 1) {
    const cell = table.rows[line]?.[index]
    if (cell === undefined || cell.kind === 'empty') continue
    const text = cleanText(cell.text)
    if (text !== '') samples.push(text)
  }
  return samples
}

/** Whether a column holds currency codes — three letters in every cell — and so may fill a currency. */
function isCodeColumn(table: ReadTable, headerRow: number, index: number): boolean {
  const samples = columnSamples(table, headerRow, index)
  return samples.length > 0 && samples.every((text) => /^[A-Za-z]{3}$/.test(text))
}

/** The one currency a column's figures are written with, by their sign or code; undefined when they disagree or say none. */
function signedCurrency(table: ReadTable, headerRow: number, index: number): string | undefined {
  const found = new Set<string>()
  for (const text of columnSamples(table, headerRow, index)) {
    const mark = text.replace(/[\d\s.,()+\-−'’]/g, '')
    if (mark === '') continue
    const named = CURRENCIES.filter((each) => each.sign === mark || each.code === mark.toUpperCase())
    if (named.length !== 1) return undefined
    found.add(named[0]?.code ?? '')
  }
  return found.size === 1 ? [...found][0] : undefined
}

/**
 * A note's item, mapped by what its parts are: its note onto the one `link` to the notes'
 * format, figure and unit onto the one `quantity` (else the one number column), its link
 * onto the one other fillable `link`, a checkbox onto the one `boolean`, its words onto the
 * label column. Each exactly one candidate, or none.
 */
function itemGuess(
  format: Format,
  table: ReadTable,
  width: number,
  taken: Set<string>,
  formats: ReadonlyMap<string, Format> | undefined,
  parent: string | undefined,
): readonly ReadingColumn[] {
  const at = (part: ItemPart): number => (table.parts ?? []).indexOf(part)
  const free = (column: ColumnDeclaration): boolean => !taken.has(column.name)
  const only = <T>(list: readonly T[]): T | undefined => (list.length === 1 ? list[0] : undefined)
  const columns: ReadingColumn[] = []
  const bind = (index: number, key: string | undefined): void => {
    if (index < 0 || index >= width || key === undefined || taken.has(key)) return
    taken.add(key)
    columns.push({ index, key })
  }

  const keyed = (table.keyedBy ?? []).findIndex((each) => each !== undefined)
  if (keyed !== -1 && parent !== undefined) {
    bind(keyed, only(format.columns.filter((column) => column.type === 'link' && column.target === parent && free(column)))?.name)
  }
  if (table.parts === undefined) return columns

  const quantity = only(format.columns.filter((column) => column.type === 'quantity' && free(column)))
  if (quantity !== undefined) {
    bind(at('figure'), quantity.name)
    bind(at('unit'), companionKeyOf(quantity))
  } else {
    const numeric = only(
      format.columns.filter((column) => ['integer', 'decimal', 'real'].includes(column.type) && free(column)),
    )
    bind(at('figure'), numeric?.name)
  }
  bind(
    at('link'),
    only(
      format.columns.filter(
        (column) =>
          column.type === 'link' &&
          column.target !== parent &&
          free(column) &&
          formats !== undefined &&
          linkColumnProblem(column, formats, parentsOf(format)) === undefined,
      ),
    )?.name,
  )
  bind(at('checked'), only(format.columns.filter((column) => column.type === 'boolean' && free(column)))?.name)
  const label = labelColumn(format.declaration)
  if (label !== undefined && label.type === 'text' && free(label)) bind(at('text'), label.name)
  return columns
}

/** Every name a table's prose columns link to, each once — for the caller to resolve into `guessReading`'s `into`. */
export function proseLinkNames(table: ReadTable): readonly string[] {
  const at = (table.prose ?? []).flatMap((prose, index) => (prose ? [index] : []))
  if (at.length === 0) return []
  const names = new Set<string>()
  const headerRow = findHeaderRow(table)
  for (const row of table.rows.slice(headerRow + 1)) {
    for (const index of at) {
      const cell = row[index]
      if (cell === undefined || cell.kind === 'empty') continue
      const separator = table.separators?.[index]
      const members = separator === undefined ? [cell.text] : cell.text.split(separator)
      for (const member of members) if (member.trim() !== '') names.add(member.trim())
    }
  }
  return [...names]
}

/** The row that looks most like column names: several short, distinct text cells, and no numbers or dates. */
export function findHeaderRow(table: ReadTable): number {
  let best = 0
  let bestScore = -1

  const depth = Math.min(table.rows.length, HEADER_SEARCH_DEPTH)
  for (let index = 0; index < depth; index += 1) {
    const score = scoreHeaderRow(table.rows[index] ?? [])
    if (score > bestScore) {
      best = index
      bestScore = score
    }
  }
  return best
}

function scoreHeaderRow(row: readonly ReadCell[]): number {
  const seen = new Set<string>()
  let labels = 0
  let typed = 0
  let repeats = 0

  for (const cell of row) {
    if (cell.kind === 'empty') continue
    if (cell.kind === 'number' || cell.kind === 'date' || cell.kind === 'boolean') {
      typed += 1
      continue
    }
    const text = normalizeHeader(cell.text)
    if (text === '' || text.length > 40) continue
    if (seen.has(text)) repeats += 1
    seen.add(text)
    labels += 1
  }

  return labels - typed * 2 - repeats
}

/**
 * The key a header cell names, or nothing. Three rounds, narrowest first: the key as
 * spelled, its words, then the header's words. A taken key is not offered twice — of two
 * `amount` columns, the person knows which is which.
 */
export function matchKey(
  format: Format,
  header: string,
  taken: ReadonlySet<string>,
  formats?: ReadonlyMap<string, Format>,
): string | undefined {
  const text = normalizeHeader(header)
  if (text === '') return undefined

  const label = labelColumn(format.declaration)
  const candidates: { readonly key: string; readonly words: readonly string[] }[] = []
  const links: { readonly key: string; readonly words: readonly string[] }[] = []
  for (const column of format.columns) {
    // A link is guessed only by a header that names it (D-400), and only where a cell
    // can fill it at all (D-261).
    if (isLinkType(column.type)) {
      if (formats !== undefined && linkColumnProblem(column, formats, parentsOf(format)) === undefined) {
        links.push({ key: column.name, words: wordsOf(column.name, undefined) })
      }
      continue
    }
    // The label column also answers to `name` and `title`, the usual header over a thing's name.
    const words = wordsOf(column.name, column.unit)
    candidates.push({ key: column.name, words: column === label ? [...words, 'name', 'title'] : words })
    const companion = companionKeyOf(column)
    if (companion !== undefined) {
      candidates.push({
        key: companion,
        words: [
          ...wordsOf(companion, undefined),
          ...(column.type === 'money' ? ['currency', 'ccy'] : ['unit', 'units', 'uom']),
        ],
      })
    }
  }

  const free = candidates.filter((each) => !taken.has(each.key))
  const freeLinks = links.filter((each) => !taken.has(each.key))

  for (const each of [...free, ...freeLinks]) {
    if (normalizeHeader(each.key) === text) return each.key
  }
  for (const each of [...free, ...freeLinks]) {
    if (each.words[0] === text || (free.includes(each) && each.words.includes(text))) return each.key
  }

  const words = text.split(' ').filter((word) => word.length > 2)
  if (words.length === 0) return undefined
  for (const each of free) {
    if (words.some((word) => each.words.includes(word))) return each.key
  }
  return undefined
}

/**
 * The words a key answers to: its own, spaced out, and its unit (`energy_kcal` is also
 * `kcal`). The column's note is not searched: a note mentioning *date* would swallow the date column.
 */
function wordsOf(name: string, unit: string | undefined): readonly string[] {
  const spaced = name.replace(/_/g, ' ').toLowerCase()
  const words = [spaced, ...spaced.split(' ')]
  if (unit !== undefined && unit.trim() !== '') words.push(unit.trim().toLowerCase())
  return words
}
