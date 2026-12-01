/**
 * A reader: a saved mapping of one file layout onto one format — not a format (D-284).
 * - Not a table: the accepted readings (`format_intake`, D-226) grouped by header signature, newest standing.
 * - Fits only when the header matches cell for cell and `readingProblems` passes now (D-138);
 *   a close reader is named, never used.
 * - A moved column is followed by its header name (`headerCells`), since the signature is sorted;
 *   an empty or shared name cannot be followed, and the reader is close.
 */

import {
  findHeaderRow,
  headerProblems,
  readingHeaderCells,
  readingProblems,
  readingSignature,
  signatureOverlap,
  type ReadTable,
  type Reading,
  type ReadingColumn,
  type ReadingHeaderCell,
} from './reading.ts'
import { Format } from './format.ts'

/** One layout of file, and how it is read. */
export interface Reader {
  /** The header it was made for, as `readingSignature` writes one. Its identity. */
  readonly signature: string
  /** The newest accepted reading of a file with that header. */
  readonly reading: Reading
  /** That file's header in its own order (`readingHeaderCells`); absent on an older reading. */
  readonly headerCells?: readonly string[] | undefined
  /** The name a person gave it, when they gave one. */
  readonly name?: string | undefined
  /** The files it has read, newest first, by name. */
  readonly files: readonly string[]
  readonly lastReadAt: number
}

/** A reading a person accepted, as much of it as a reader is made from. */
export interface AcceptedReading {
  readonly signature: string
  readonly reading: Reading
  readonly headerCells?: readonly string[] | undefined
  readonly fileName: string
  readonly readAt: number
}

/** Below this much of a header in common, a reader is not even close. */
const CLOSE = 0.5

type ReaderFit =
  | {
      readonly kind: 'FITS'
      readonly reader: Reader
      /**
       * The reader's reading, at the header row the file actually has — and
       * with every bound column followed to where its name is in this file.
       */
      readonly reading: Reading
      /** Some column this reader reads is somewhere else in this file. */
      readonly moved: boolean
    }
  | {
      /** No reader fits; this one shares most of the header. Named, never used. */
      readonly kind: 'CLOSE'
      readonly reader: Reader
      readonly overlap: number
      readonly why: CloseWhy
    }
  | { readonly kind: 'NONE' }

/**
 * Why a close reader is not a fit, so a surface can say it in a sentence.
 *
 * - `HEADER` — the file's header is not the reader's.
 * - `OUTGROWN` — it is, but the format changed and the reading no longer works.
 * - `MOVED` — it is, reordered, and a moved column has no name to follow.
 * - `UNORDERED` — it is, but the reader was made before the order was kept,
 *   so whether a column moved cannot be told.
 */
export type CloseWhy = 'HEADER' | 'OUTGROWN' | 'MOVED' | 'UNORDERED'

/**
 * The readers a format has, newest first: per signature the newest reading, with every file
 * name it has read.
 */
export function readersOf(
  readings: readonly AcceptedReading[],
  /** The names people gave, by signature. */
  names: ReadonlyMap<string, string> = new Map(),
): readonly Reader[] {
  const sorted = [...readings].sort((a, b) => b.readAt - a.readAt)
  const bySignature = new Map<string, { reader: Reader; files: string[] }>()
  for (const each of sorted) {
    const known = bySignature.get(each.signature)
    if (known === undefined) {
      const files = [each.fileName]
      bySignature.set(each.signature, {
        reader: {
          signature: each.signature,
          reading: each.reading,
          headerCells: each.headerCells,
          name: names.get(each.signature),
          files,
          lastReadAt: each.readAt,
        },
        files,
      })
    } else if (!known.files.includes(each.fileName)) {
      known.files.push(each.fileName)
    }
  }
  return [...bySignature.values()].map((each) => each.reader)
}

/**
 * Try every reader on this table, newest first, so a wrong reader is put right by making
 * another. With no fit, the closest sharing half the header comes back as `CLOSE`.
 */
export function fitReader(
  format: Format,
  readers: readonly Reader[],
  table: ReadTable,
  formats?: ReadonlyMap<string, Format>,
): ReaderFit {
  const guessed = findHeaderRow(table)
  let closest: { reader: Reader; overlap: number; why: CloseWhy } | undefined

  for (const reader of readers) {
    const rows = [...new Set([reader.reading.headerRow, guessed])]
    for (const headerRow of rows) {
      const overlap = signatureOverlap(readingSignature(table, headerRow), reader.signature)
      let why: CloseWhy = 'HEADER'
      if (overlap === 1) {
        const placed = placeColumns(reader, table, headerRow)
        if (placed.kind === 'PLACED') {
          if (problemsOf(format, placed.reading, table, formats) === 0) {
            return { kind: 'FITS', reader, reading: placed.reading, moved: placed.moved }
          }
          // The header matches but the format changed under the reading: close, not a fit.
          why = 'OUTGROWN'
        } else {
          why = placed.kind
        }
      }
      const nearness = overlap === 1 ? 0.99 : overlap
      if (nearness >= CLOSE && (closest === undefined || nearness > closest.overlap)) {
        closest = { reader, overlap: nearness, why }
      }
    }
  }

  return closest === undefined ? { kind: 'NONE' } : { kind: 'CLOSE', ...closest }
}

type Placed =
  | { readonly kind: 'PLACED'; readonly reading: Reading; readonly moved: boolean }
  | { readonly kind: 'MOVED' }
  | { readonly kind: 'UNORDERED' }

/**
 * The reader's reading, every position followed to where its column's header is in this
 * file — only by a name exactly one column holds on each side, else `MOVED`, never a guess.
 */
function placeColumns(reader: Reader, table: ReadTable, headerRow: number): Placed {
  const before = reader.headerCells
  if (before === undefined) return { kind: 'UNORDERED' }
  const now = readingHeaderCells(table, headerRow)

  let moved = false
  let lost = false
  const follow = (index: number): number => {
    const name = before[index] ?? ''
    if ((now[index] ?? '') === name) return index
    const there = indexesOf(now, name)
    if (name === '' || indexesOf(before, name).length !== 1 || there.length !== 1) {
      lost = true
      return index
    }
    moved = true
    return there[0] ?? index
  }

  const columns: ReadingColumn[] = reader.reading.columns.map((each) => ({
    ...each,
    index: follow(each.index),
  }))
  const header = reader.reading.header
  const cells: ReadingHeaderCell[] | undefined = header?.cells.map((each) => ({
    ...each,
    index: follow(each.index),
  }))
  if (lost) return { kind: 'MOVED' }

  return {
    kind: 'PLACED',
    moved,
    reading: {
      ...reader.reading,
      headerRow,
      columns,
      ...(header === undefined || cells === undefined ? {} : { header: { ...header, cells } }),
    },
  }
}

function indexesOf(cells: readonly string[], name: string): readonly number[] {
  return cells.flatMap((each, index) => (each === name ? [index] : []))
}

function problemsOf(
  format: Format,
  reading: Reading,
  table: ReadTable,
  formats: ReadonlyMap<string, Format> | undefined,
): number {
  const header = reading.header
  return (
    readingProblems(format, reading, table, formats).length +
    (header === undefined
      ? 0
      : headerProblems(format, header, formats?.get(header.format)?.declaration, table, formats).length)
  )
}

/** Why a reader that nearly fitted was not used, in a sentence. */
export function closeSentence(why: CloseWhy): string {
  switch (why) {
    case 'HEADER':
      return 'its header is not this file’s.'
    case 'OUTGROWN':
      return 'the format has changed since it was made, and its reading no longer works.'
    case 'MOVED':
      return 'this file has its columns in another order, and a column it reads has no header cell of its own to follow.'
    case 'UNORDERED':
      return 'it was made before Emerald kept the order of a file’s columns, so it cannot tell whether they moved. A reader made from this file replaces it.'
  }
}

/** A reader's name: the one a person gave it, else the file it last read, which they recognise. */
export function readerName(reader: Reader): string {
  return reader.name ?? reader.files[0] ?? 'a file'
}

/**
 * A short, stable handle for a reader, from its signature — what a
 * conversation names one by, since a name is neither required nor unique.
 * FNV-1a, because it only has to tell a format's few readers apart.
 */
export function readerId(reader: Pick<Reader, 'signature'>): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < reader.signature.length; index += 1) {
    hash ^= reader.signature.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
