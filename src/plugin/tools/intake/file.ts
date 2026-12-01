/** The file a reading is made from: loaded from a path, sized, and told apart by its kind (csv, xlsx, json, a folder of notes). Split from tools/intake.ts (M67 U9, DUP-27). */

import { readFile, readdir, stat } from 'node:fs/promises'
import { readTableOf } from '@/data/intake/sheetReading.ts'
import {
  isNoteFileName,
  itemSections,
  itemsFileName,
  itemsHash,
  itemsTable,
  fileLinkCount,
  isHiddenFileName,
  noteIndex,
  noteItems,
  notesDigestText,
  notesTable,
  parseNote,
  type ItemsFrom,
  type Note,
  type ParsedNote,
} from '@/domain/format/notes.ts'
import { isJsonFileName, jsonRowsTables } from '@/domain/format/jsonRows.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { SEEDED_UNITS } from '@/domain/format/unit.ts'
import {
  isSupportedFileName,
  SUPPORTED_EXTENSIONS,
} from '@/data/importer/sheetTable.ts'
import { type DateOrder, type ReadTable } from '@/domain/format/reading.ts'
import { openDocument } from '../../document.ts'
import { count } from '../../format.ts'
import { ToolInputError, booleanProp, optionalString, stringProp, type Args } from '../tool.ts'
import { readFileOffered, readSheetOffered, sha256Hex } from '../../files.ts'
import { errorText } from '@/core/errorText.ts'

/** Rows that would not type, listed one by one before the list becomes noise. */
export const PROBLEM_ROWS = 20

/** Rows printed in full as they would be stored. Enough to catch a wrong column. */
export const STORED_ROWS = 3

/** Where a long text is cut in a dry run's rows, and in the mapping's first values (M38 U1). */
export const LONG_TEXT = 200
export const SAMPLE_TEXT = 60

export const DATE_ORDERS: readonly DateOrder[] = ['dmy', 'mdy', 'ymd']

export const FILE_PROP = stringProp(
  `Absolute path to the file to read: one of ${SUPPORTED_EXTENSIONS.join(', ')}, a .json file of rows ` +
    '(an array of objects, or an object holding one), a Markdown note (.md), or **a folder of notes** — ' +
    'every .md file in it is one row, and a hidden one (a name starting with a dot) none.',
)

export const RECURSIVE_PROP = booleanProp(
  'A folder of notes: its subfolders’ notes too (not a hidden one), with a `folder` column, the path under it.',
)

// --- the file ---------------------------------------------------------------

export interface Loaded {
  readonly fileName: string
  readonly hash: string
  readonly sheetName: string
  readonly sheets: readonly string[]
  readonly table: ReadTable
  /** A folder of notes (M34 U7): each note, parsed — one row each. */
  readonly notes?: readonly ParsedNote[]
  /** What the folder held that is not a note, and was not read. */
  readonly skipped?: readonly string[]
  /** The body links that named a file that is not a note — an image — left out and counted (M48 U2). */
  readonly fileLinks?: number
  /**
   * The notes' list items or table rows, read as a table of their own (M38
   * U4): which, under which heading, and the folder the notes' own rows are
   * read from — what each item's `note` names.
   */
  readonly items?: { readonly from: ItemsFrom; readonly under: string | undefined; readonly source: string; readonly units: readonly string[] }
}

/** Notes one call reads, across every folder of it. A vault, not an archive. */
const NOTES_MAX = 5000

/**
 * A Markdown note, or a folder of them, as one table (M34 U7) — `notesTable`
 * over every `.md` file directly in the folder. A folder inside it is a folder
 * of its own, read by naming it — or, with `recursive` (M48 U2), read with it:
 * every note under it, each named by its path and carrying its folder, a
 * hidden folder never entered. Anything else is named as skipped, so every
 * file in the folder is accounted for.
 */
async function loadNotes(path: string, folder: boolean, recursive = false): Promise<Loaded> {
  const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
  const notes: Note[] = []
  const skipped: string[] = []
  const walk = async (under: string): Promise<void> => {
    const entries = await readdir(under === '' ? path : `${path}/${under}`, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const at = under === '' ? entry.name : `${under}/${entry.name}`
      if (entry.isFile() && isNoteFileName(entry.name)) {
        if (notes.length >= NOTES_MAX) {
          throw new ToolInputError(`${name} holds more than the ${count(NOTES_MAX)} notes this reads in one call.`)
        }
        notes.push({ file: at, text: await readFile(`${path}/${at}`, 'utf8') })
      } else if (recursive && entry.isDirectory() && !isHiddenFileName(entry.name)) {
        await walk(at)
      } else {
        skipped.push(entry.isDirectory() ? `${at}/` : at)
      }
    }
  }
  try {
    if (folder) {
      await walk('')
    } else {
      notes.push({ file: name, text: await readFile(path, 'utf8') })
    }
  } catch (error) {
    if (error instanceof ToolInputError) throw error
    throw new ToolInputError(`Cannot read ${path}: ${errorText(error)}`)
  }
  if (notes.length === 0) {
    throw new ToolInputError(
      `${name} holds no .md note${skipped.length === 0 ? '' : ` — only ${skipped.slice(0, 10).join(', ')}`}. ` +
        (recursive ? '' : 'A folder inside it is read by naming that folder, or with `recursive: true`.'),
    )
  }
  if (notes.length > NOTES_MAX) {
    throw new ToolInputError(`${name} holds ${count(notes.length)} notes, more than the ${count(NOTES_MAX)} this reads in one call.`)
  }
  const parsed = notes.map(parseNote)
  return {
    fileName: folder ? `${name}/` : name,
    hash: sha256Hex(notesDigestText(notes)),
    sheetName: '',
    sheets: [],
    table: notesTable(parsed),
    notes: parsed,
    skipped,
    fileLinks: fileLinkCount(parsed),
  }
}

/**
 * A .json file of rows (M48 U2): an array of objects, or an object holding one
 * — read as a `.csv` is, its keys the header and an array under a key a sheet
 * named by it. Hashed over its bytes, as every file is.
 */
async function loadJsonRows(file: string, sheetName: string | undefined): Promise<Loaded> {
  const { bytes, fileName, hash } = await readFileOffered(file)
  const read = jsonRowsTables(new TextDecoder().decode(bytes))
  if (!read.ok) throw new ToolInputError(`${fileName} is not a file of rows: ${read.reason}.`)
  const sheets = read.tables.map((each) => each.name).filter((each) => each !== '')
  const chosen = sheetName === undefined ? read.tables[0] : read.tables.find((each) => each.name === sheetName)
  if (chosen === undefined) {
    throw new ToolInputError(
      `No array of rows under "${sheetName ?? ''}" in ${fileName}.` +
        (sheets.length === 0 ? ' It is one array, with no keys to choose from.' : ` It has: ${sheets.join(', ')}.`),
    )
  }
  return { fileName, hash, sheetName: chosen.name, sheets, table: chosen.table }
}

/**
 * Every folder of a call, its links resolved against every note the call reads
 * — so a recipe in one folder names an ingredient in another by its title.
 */
export function withNotesAcross<T extends { readonly loaded: Loaded }>(asked: readonly T[]): readonly T[] {
  // A folder read for its notes and for its items is one folder of notes.
  const seen = new Set<string>()
  const all = asked.flatMap((each) => {
    const source = each.loaded.items?.source ?? each.loaded.fileName
    if (each.loaded.notes === undefined || seen.has(source)) return []
    seen.add(source)
    return each.loaded.notes
  })
  if (all.length === 0) return asked
  const index = noteIndex(all)
  return asked.map((each) => {
    const { notes, items } = each.loaded
    if (notes === undefined) return each
    const table = items === undefined ? notesTable(notes, index) : itemsTable(notes, items, index)
    return { ...each, loaded: { ...each.loaded, table, fileLinks: fileLinkCount(notes, index) } }
  })
}

/**
 * A folder's items as a file of their own (M38 U4): the same notes, the items
 * table over them, named and hashed as which items they are. An `under` that
 * names no heading an item sits under is refused, naming the ones that do.
 */
export function asItems(loaded: Loaded, from: ItemsFrom, under: string | undefined, units: readonly string[]): Loaded {
  const notes = loaded.notes
  if (notes === undefined) {
    throw new ToolInputError(`\`items\` reads a note's list items or table rows, and ${loaded.fileName} is not a note or a folder of them.`)
  }
  const what = from === 'list' ? 'list item' : 'table row'
  const count = notes.reduce((sum, note) => sum + noteItems(note.body, from).length, 0)
  if (count === 0) throw new ToolInputError(`${loaded.fileName} holds no ${what} in any note's body.`)
  if (under !== undefined && notes.every((note) => noteItems(note.body, from, under).length === 0)) {
    const sections = itemSections(notes, from)
    throw new ToolInputError(
      `No ${what} of ${loaded.fileName} is under a heading called ${under}. ` +
        (sections.length === 0 ? 'Its items are under no heading at all.' : `Its items are under ${sections.join(', ')}.`),
    )
  }
  const items = { from, under, source: loaded.fileName, units }
  return {
    ...loaded,
    fileName: itemsFileName(loaded.fileName, from, under),
    hash: itemsHash(loaded.hash, from, under),
    table: itemsTable(notes, items),
    items,
  }
}

/** `items` and `under`, from a call's arguments or one file's entry. */
export function itemsFrom(args: Args): { readonly from: ItemsFrom; readonly under: string | undefined } | undefined {
  const raw = args['items']
  if (raw === undefined || raw === null) return undefined
  if (raw !== 'list' && raw !== 'table') {
    throw new ToolInputError('`items` is "list" — a note’s list items — or "table" — the rows of a table in its body.')
  }
  const under = optionalString(args, 'under')
  return { from: raw, under: under === undefined || under.trim() === '' ? undefined : under.trim() }
}

/** The unit symbols the document knows, for an item's `unit` — the seeded ones when it cannot be opened. */
export async function documentUnits(path: string): Promise<readonly string[]> {
  const opened = await openDocument(path)
  if (!opened.ok) return SEEDED_UNITS.map((unit) => unit.symbol)
  try {
    return listUnits(opened.value.db).map((unit) => unit.symbol)
  } finally {
    opened.value.db.close()
  }
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * The file, as a rectangle of typed cells and a hash.
 *
 * **The hash is of the whole file and the table is of one sheet**, which is the
 * same asymmetry the pack has and it is deliberate on both sides: the narrowest
 * sameness this engine asserts is *the same file* (D-226), and a workbook whose
 * two sheets are two statements is still one file. Reading the second sheet of
 * a file whose first is already in therefore offers to supersede — which is
 * wrong, and is a smaller wrong than an engine inventing what makes two rows
 * the same row. It is in `review.md` rather than fixed here.
 */
export async function loadFile(file: string, sheetName: string | undefined, recursive = false): Promise<Loaded> {
  if (isNoteFileName(file)) return loadNotes(file, false)
  if (await isFolder(file)) return loadNotes(file, true, recursive)
  if (isJsonFileName(file)) return loadJsonRows(file, sheetName)
  if (!isSupportedFileName(file)) {
    throw new ToolInputError(
      `Only ${SUPPORTED_EXTENSIONS.join(', ')} and .json files, .md notes and folders of them can be read ` +
        `onto a format; ${file} is not one. A PDF or a photograph is read by you, and written ` +
        'with `record_format_rows`.',
    )
  }

  // The hash is `sha256Hex`, the same digest `hashBytes` computes in the app.
  const { sheet, sheets, fileName, hash } = await readSheetOffered(file, sheetName)
  return {
    fileName,
    hash,
    sheetName: sheet.name,
    sheets,
    table: readTableOf(sheet),
  }
}
