/** The reading: a file's rows mapped onto a format's columns, coerced, and what each row was refused with. Split from tools/intake.ts (M67 U9, DUP-27). */

import { formatsReadFrom, listReaders } from '@/data/repositories/formatIntakeRepository.ts'
import { formatsNamed, indexOf } from '@/data/repositories/formatJoinRepository.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { fitReader, type CloseWhy, type Reader } from '@/domain/format/reader.ts'
import { guessReading, proseLinkNames, type DateOrder, type ReadTable, type Reading, type ReadingHeader } from '@/domain/format/reading.ts'
import { offeredKeysOf } from '@/domain/format/row.ts'
import { type Document } from '../../document.ts'
import { ToolInputError, optionalNumber, optionalString, type Args } from '../tool.ts'
import { DATE_ORDERS, type Loaded } from './file.ts'
import { Format } from '@/domain/format/format.ts'

// --- the reading ------------------------------------------------------------

/** How the mapping in front of the caller was arrived at. Said in every answer. */
type Source = 'given' | 'remembered' | 'guessed'

export interface Resolved {
  readonly reading: Reading
  readonly source: Source
  /** The reader a remembered reading came from, so the answer can name its file. */
  readonly from: Reader | undefined
  /** A column that reader reads is elsewhere in this file, and was followed by name (M26 F1). */
  readonly moved: boolean
  /** The reader that nearly fitted and was not used, and why (M26 F1). */
  readonly close: { readonly reader: Reader; readonly why: CloseWhy } | undefined
}

/**
 * The `columns` argument: column number → key of the format.
 *
 * Checked against `offeredKeysOf`, which is the same list `record_format_rows`
 * offers and the same list the grid's select is built from — one vocabulary,
 * so a key that works in a conversation works in a file (D-226).
 *
 * **`null` maps a column to nothing** (M38 U1): the guess bound a column the
 * person does not want read, and refusing `null` sent a model back with all
 * forty keys to drop one. A key is `null` only for its column.
 */
function columnsFrom(
  args: Args,
  declaration: FormatDeclaration,
): readonly { index: number; key: string | null }[] | undefined {
  const raw = args['columns']
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError('`columns` must be an object of column number → key, or → null to read nothing from it.')
  }

  const known = offeredKeysOf(Format.of(declaration))
  const bound: { index: number; key: string | null }[] = []
  for (const [at, value] of Object.entries(raw as Record<string, unknown>)) {
    const index = Number(at)
    if (!Number.isInteger(index) || index < 0) {
      throw new ToolInputError(`\`columns\` keys are column numbers; "${at}" is not one.`)
    }
    if (value === null) {
      bound.push({ index, key: null })
      continue
    }
    if (typeof value !== 'string' || !known.includes(value)) {
      throw new ToolInputError(
        `\`columns["${at}"]\` must be one of ${known.join(', ')}, or null to read nothing from it; got "${String(value)}".`,
      )
    }
    bound.push({ index, key: value })
  }
  return bound.sort((a, b) => a.index - b.index)
}

/**
 * The caller's `columns` over the mapping it was shown (M38 U1): a column it
 * names takes that key — off whichever column held it before — a column it
 * maps to `null` reads nothing, and a column it does not name keeps what the
 * dry run showed. A list the file wrote as a list is split as the file joined
 * it, as the guess does.
 */
function overMapping(
  shown: Reading['columns'],
  given: readonly { index: number; key: string | null }[],
  declaration: FormatDeclaration,
  table: ReadTable,
): Reading['columns'] {
  const named = new Set(given.map((each) => each.index))
  const keys = new Set(given.flatMap((each) => (each.key === null ? [] : [each.key])))
  const kept = shown.filter((each) => !named.has(each.index) && !keys.has(each.key))
  const added = given.flatMap((each) => {
    if (each.key === null) return []
    const separator = table.separators?.[each.index]
    const type = Format.of(declaration).column(each.key)?.type
    return [
      separator !== undefined && (type === 'enums' || type === 'links')
        ? { index: each.index, key: each.key, separator }
        : { index: each.index, key: each.key },
    ]
  })
  return [...kept, ...added].sort((a, b) => a.index - b.index)
}

/**
 * The `separators` argument: key → what splits one cell of its column into
 * members (M34 U5, D-398). Only an `enums` key is split, and only by what the
 * caller states; `readingProblems` refuses one on any other key.
 */
function separatorsFrom(args: Args, declaration: FormatDeclaration): ReadonlyMap<string, string> | undefined {
  const raw = args['separators']
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError('`separators` must be an object of key → what splits its cells, like { "tags": "," }.')
  }
  const lists = declaration.columns.filter((one) => one.type === 'enums').map((one) => one.name)
  const held = new Map<string, string>()
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!lists.includes(key)) {
      throw new ToolInputError(
        lists.length === 0
          ? `\`separators\` names ${key}, and ${declaration.name} has no column holding several of a list.`
          : `\`separators\` names ${key}, which is not one of ${lists.join(', ')} — the columns holding several of a list.`,
      )
    }
    if (typeof value !== 'string' || value === '') {
      throw new ToolInputError(`\`separators["${key}"]\` must be the text that splits a cell, like ",".`)
    }
    held.set(key, value)
  }
  return held
}

/** The `fixed` argument: a key whose value is the same on every row of this file. */
function fixedFrom(args: Args, declaration: FormatDeclaration): readonly { key: string; value: string }[] | undefined {
  const raw = args['fixed']
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError('`fixed` must be an object of key → value.')
  }

  const known = offeredKeysOf(Format.of(declaration))
  const held: { key: string; value: string }[] = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.includes(key)) {
      throw new ToolInputError(`\`fixed\` names ${key}, which is not one of ${known.join(', ')}.`)
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new ToolInputError(`\`fixed["${key}"]\` must be a string or a number.`)
    }
    held.push({ key, value: String(value) })
  }
  return held
}

/**
 * The `header` argument: the one row of another format this file also writes
 * (M24 U10, D-262). **Cells are positions** — `[row, column]`, a row below zero
 * counting from the file's end — because a model says where the printed total
 * is and code reads it (D-137). The keys are checked by `headerProblems`, which
 * says what is wrong in a sentence rather than here in a throw.
 */
function headerFrom(args: Args): ReadingHeader | undefined {
  const raw = args['header']
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError('`header` must be an object: { format, link, cells, fixed }.')
  }
  const given = raw as Record<string, unknown>
  const format = given['format']
  const link = given['link']
  if (typeof format !== 'string' || format === '' || typeof link !== 'string' || link === '') {
    throw new ToolInputError(
      '`header` needs `format` — the format the header row is a row of — and `link`, the ' +
        'column of the format being read that points at it.',
    )
  }

  const cells: { key: string; row: number; index: number }[] = []
  const rawCells = given['cells'] ?? {}
  if (typeof rawCells !== 'object' || rawCells === null || Array.isArray(rawCells)) {
    throw new ToolInputError('`header.cells` must be an object of key → [row, column].')
  }
  for (const [key, at] of Object.entries(rawCells as Record<string, unknown>)) {
    if (
      !Array.isArray(at) ||
      at.length !== 2 ||
      !at.every((each) => typeof each === 'number' && Number.isInteger(each))
    ) {
      throw new ToolInputError(
        `\`header.cells["${key}"]\` must be [row, column], counting from 0; a row below 0 counts ` +
          'from the last row of the file that holds anything, so -1 is the last.',
      )
    }
    cells.push({ key, row: Number(at[0]), index: Number(at[1]) })
  }

  const fixed: { key: string; value: string }[] = []
  const rawFixed = given['fixed'] ?? {}
  if (typeof rawFixed !== 'object' || rawFixed === null || Array.isArray(rawFixed)) {
    throw new ToolInputError('`header.fixed` must be an object of key → value.')
  }
  for (const [key, value] of Object.entries(rawFixed as Record<string, unknown>)) {
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new ToolInputError(`\`header.fixed["${key}"]\` must be a string or a number.`)
    }
    fixed.push({ key, value: String(value) })
  }

  return { format, link, cells, fixed }
}

function dateOrderFrom(args: Args): DateOrder | undefined {
  const stated = optionalString(args, 'date_order')
  if (stated === undefined) return undefined
  if (!DATE_ORDERS.includes(stated as DateOrder)) {
    throw new ToolInputError(`\`date_order\` must be one of ${DATE_ORDERS.join(', ')}; got "${stated}".`)
  }
  return stated as DateOrder
}

/**
 * The reading this call is about — the ladder, as F17 states it and as the
 * screen draws it.
 *
 * Three rungs: what the caller sent, else a reading this document already has
 * for a file with **exactly** this header, else a guess. The middle rung is
 * `fitReader`'s: the same header cell for cell, with a column that moved
 * followed by its name (M26 F1) and a reader that cannot follow one named and
 * not taken.
 */
/** The notes another file of the same call writes onto a format, by title — where a body link may resolve. */
type Alongside = readonly { readonly format: string; readonly names: ReadonlySet<string> }[]

export function resolveReading(
  document: Document,
  declaration: FormatDeclaration,
  loaded: Loaded,
  args: Args,
  formats: ReturnType<typeof indexOf>,
  alongside: Alongside = [],
  parent?: string,
): Resolved {
  // A body's links are guessed onto the `links` column pointing where they
  // resolve (M38 U2): rows the document holds, or notes another file writes.
  const declarationFormat = Format.of(declaration)
  const mentioned = proseLinkNames(loaded.table)
  const into = mentioned.length === 0 ? undefined : formatsNamed(document.db, declaration, mentioned, formats, alongside)
  // A folder's items go back to the format its notes are read onto (M38 U4).
  const guess = guessReading(declarationFormat, loaded.table, formats, into, parent ?? parentInDocument(document, declaration, loaded))
  const headerRow = optionalNumber(args, 'header_row')
  const columns = columnsFrom(args, declaration)
  const fixed = fixedFrom(args, declaration)
  const order = dateOrderFrom(args)
  const header = headerFrom(args)
  const separators = separatorsFrom(args, declaration)

  // Every reader the format has, the one that fits taken — the same
  // `fitReader` the bulk reading screen picks with (M26 U5).
  const fit = fitReader(declarationFormat, listReaders(document.db, declaration.name), loaded.table, formats)
  const exact = fit.kind === 'FITS' ? fit : undefined

  // `columns` is applied over the mapping the caller was shown — the reading
  // this document already has, else the guess — not instead of it (M38 U1).
  const base = exact !== undefined ? exact.reading : guess
  const source: Source = columns !== undefined ? 'given' : exact !== undefined ? 'remembered' : 'guessed'
  // A remembered reading brings its header back with it (U10) — the printed
  // total is where it was, counted from the end — unless the caller sent one.
  const withHeader = header ?? base.header
  const mapped = (columns === undefined ? base.columns : overMapping(base.columns, columns, declaration, loaded.table)).map((each) => {
    const separator = separators?.get(each.key)
    return separator === undefined ? each : { ...each, separator }
  })
  // The guess's currency, read off the cells' sign (M54 F4), gives way to a column the caller maps onto it.
  const kept = base.fixed.filter((each) => !mapped.some((column) => column.key === each.key))

  return {
    reading: {
      format: declaration.name,
      headerRow: headerRow === undefined ? base.headerRow : Math.max(0, Math.floor(headerRow)),
      dateOrder: order ?? base.dateOrder,
      columns: mapped,
      fixed: fixed ?? kept,
      ...(withHeader === undefined ? {} : { header: withHeader }),
    },
    source,
    from: source === 'remembered' ? exact?.reader : undefined,
    moved: source === 'remembered' && exact?.moved === true,
    close: fit.kind === 'CLOSE' ? { reader: fit.reader, why: fit.why } : undefined,
  }
}

/**
 * The format a folder's items go back to when its notes are not read in the
 * same call (M38 U4): the one this format links to that the folder was read
 * onto before.
 */
function parentInDocument(document: Document, declaration: FormatDeclaration, loaded: Loaded): string | undefined {
  const source = loaded.items?.source
  if (source === undefined) return undefined
  const read = new Set(formatsReadFrom(document.db, source))
  const targets = [
    ...new Set(
      declaration.columns.flatMap((column) =>
        column.type === 'link' && column.target !== undefined && read.has(column.target) ? [column.target] : [],
      ),
    ),
  ]
  return targets.length === 1 ? targets[0] : undefined
}

/** A folder of notes' own titles, for a link between two of its notes (M38 U4). */
export function ownNotes(declaration: FormatDeclaration, loaded: Loaded): Alongside {
  return loaded.notes === undefined || loaded.items !== undefined
    ? []
    : [{ format: declaration.name, names: new Set(loaded.notes.map((note) => note.title)) }]
}
