/**
 * **The rows changed since a point** (M66 U4, D-663): `formats since:`.
 *
 * To write a commit message or close a sitting, a session relied on its own
 * memory of what it had touched; a format said *when* it last changed (D-462)
 * but not which rows. This answers, per format, the rows added, the rows changed
 * — each column that changed, as a short before and after — and the rows
 * removed, between the document now and an earlier version of it:
 *
 * - `since: commit` — the last git commit, when the document sits in a
 *   repository (`git.ts`, a local process, D-124);
 * - `since: <path>` — any `.emd` the call names, such as one of the earlier
 *   copies Emerald keeps.
 *
 * **An argument of `formats`, not a tool of its own**, because the surface is the
 * bill (D-092): `formats` already says when each format last changed, and this
 * is the same question asked of the rows.
 *
 * **Rows are matched by a unique column**, the naming one first, since a text
 * document renews its ids on every read. A format with none is matched by whole
 * rows: a changed row is then one removed and one added, and the answer says so.
 * Values are compared as they print — a link by the name of the row it names —
 * so two encodings of one document compare equal.
 *
 * **The answer scales with the changes, not the rows**: an unchanged format is
 * one count at the end, and each list is cut short past `SHOWN_ROWS`.
 */

import type { Database } from 'sql.js'

import { listFormats } from '@/data/repositories/formatRepository.ts'
import { linkLabels, listRows } from '@/data/repositories/formatRowRepository.ts'
import { labelColumn, type ColumnDeclaration, type FormatDeclaration } from '@/domain/format/declaration.ts'
import type { StoredRow } from '@/domain/format/row.ts'

import { openDocument, openDocumentBytes, refusalText, type Document } from '../document.ts'
import { paragraphs, plural } from '../format.ts'
import { lastCommit, type GitRunner } from '../git.ts'
import { documentStore, localFileStore } from '../store.ts'
import { cellText } from './formats/read.ts'
import { differingPassage } from './partEdit.ts'
import { Format } from '@/domain/format/format.ts'

/** Rows listed per kind of change in one format, before the rest is counted. */
const SHOWN_ROWS = 25

/** A value longer than this, or on more than one line, is shown by the passage that changed. */
const SHORT = 60

/** The earlier version, opened, and how the answer names it. */
interface Earlier {
  readonly document: Document
  readonly said: string
}

/** What `formats` answers when given `since`. */
export async function changesSince(
  now: Document,
  since: string,
  wanted: string | undefined,
  run?: GitRunner,
): Promise<string> {
  const earlier = await openEarlier(now.path, since, run)
  if (typeof earlier === 'string') return earlier
  try {
    return compared(now, earlier, wanted)
  } finally {
    earlier.document.db.close()
  }
}

async function openEarlier(path: string, since: string, run: GitRunner | undefined): Promise<Earlier | string> {
  if (since.trim().toLowerCase() === 'commit') {
    if (documentStore() !== localFileStore) {
      return `${path} is not a file on this machine, so it has no git commit to compare with. ${otherWay(path)}`
    }
    const found = await lastCommit(path, run)
    switch (found.kind) {
      case 'NO_GIT':
        return `git is not installed here, so ${path} has no last commit to compare with. ${otherWay(path)}`
      case 'NO_REPOSITORY':
        return `${path} is not in a git repository, so it has no last commit to compare with. ${otherWay(path)}`
      case 'NO_COMMIT':
        return `${path} is in a git repository with no commit yet, so there is nothing to compare with. ${otherWay(path)}`
      case 'NOT_COMMITTED':
        return `${path} is not in its repository’s last commit (${found.commit}) — it was never committed. ${otherWay(path)}`
      case 'FAILED':
        return `git could not read ${path}’s last commit: ${found.message} ${otherWay(path)}`
      case 'COMMITTED': {
        const said = `the last commit, ${found.commit} (${found.day})`
        const opened = await openDocumentBytes(`${path} at ${found.commit}`, found.bytes)
        if (!opened.ok) return `${path} as ${said} could not be read.\n\n${refusalText(`${path} at ${found.commit}`, opened.error)}`
        return { document: opened.value, said }
      }
    }
  }
  const opened = await openDocument(since)
  if (!opened.ok) return `The earlier version could not be read.\n\n${refusalText(since, opened.error)}`
  return { document: opened.value, said: since }
}

/** The other way to name an earlier version, and where this document's copies are. */
function otherWay(path: string): string {
  const folder = documentStore().copies?.folder(path)
  return (
    'Name an earlier copy instead: `since` with its absolute path' +
    (folder === undefined ? '' : ` — Emerald keeps this document’s in ${folder}, and \`keep_copy\` makes one now`) +
    '.'
  )
}

interface ColumnChange {
  readonly column: string
  readonly was: string
  readonly is: string
}

interface FormatChanges {
  readonly name: string
  readonly line: string
  readonly added: number
  readonly changed: number
  readonly removed: number
}

function compared(now: Document, earlier: Earlier, wanted: string | undefined): string {
  const nowFormats = listFormats(now.db)
  const thenFormats = listFormats(earlier.document.db)
  const named = (declaration: Format): boolean =>
    wanted === undefined || declaration.name.toLowerCase() === wanted.toLowerCase()
  const nows = nowFormats.filter(named)
  const thens = thenFormats.filter(named)
  if (wanted !== undefined && nows.length === 0 && thens.length === 0) {
    return `${now.path} declares no format called ${wanted}, and neither did ${earlier.said}.`
  }

  const blocks: FormatChanges[] = []
  let unchanged = 0
  for (const declaration of nows) {
    const before = thens.find((one) => one.name === declaration.name)
    const block =
      before === undefined
        ? newFormat(now.db, declaration.declaration, nowFormats)
        : formatChanges(now.db, declaration.declaration, nowFormats, earlier.document.db, before.declaration, thenFormats)
    if (block === undefined) unchanged += 1
    else blocks.push(block)
  }
  for (const before of thens) {
    if (nows.some((one) => one.name === before.name)) continue
    const rows = listRows(earlier.document.db, before.declaration).length
    blocks.push({
      name: before.name,
      line: `**${before.name}** is no longer declared; it held ${plural(rows, 'row')} then.`,
      added: 0,
      changed: 0,
      removed: rows,
    })
  }

  const sum = (key: 'added' | 'changed' | 'removed'): number => blocks.reduce((total, one) => total + one[key], 0)
  const scope = wanted === undefined ? '' : ` in ${wanted}`
  if (blocks.length === 0) {
    return `Nothing changed${scope} since ${earlier.said}: every row of ${plural(unchanged, 'format')} is as it was.`
  }
  return paragraphs(
    `Since ${earlier.said}${scope}: ${plural(sum('added'), 'row')} added, ${sum('changed')} changed and ` +
      `${sum('removed')} removed, in ${plural(blocks.length, 'format')}.`,
    ...blocks.map((one) => one.line),
    unchanged === 0 ? undefined : `${plural(unchanged, 'other format')} unchanged.`,
  )
}

function newFormat(
  db: Database,
  declaration: FormatDeclaration,
  formats: readonly Format[],
): FormatChanges | undefined {
  const rows = listRows(db, declaration)
  const labels = linkLabels(db, rows, declaration, formats.map((each) => each.declaration))
  const naming = labelColumn(declaration)
  return {
    name: declaration.name,
    line: paragraphs(
      `**${declaration.name}** is newly declared, with ${plural(rows.length, 'row')}.`,
      listed('Added', rows.map((row) => `${nameOf(row, naming, labels)} (${row.id})`)),
    ),
    added: rows.length,
    changed: 0,
    removed: 0,
  }
}

function formatChanges(
  nowDb: Database,
  declaration: FormatDeclaration,
  nowFormats: readonly Format[],
  thenDb: Database,
  before: FormatDeclaration,
  thenFormats: readonly Format[],
): FormatChanges | undefined {
  const nowRows = listRows(nowDb, declaration)
  const thenRows = listRows(thenDb, before)
  const nowLabels = linkLabels(nowDb, nowRows, declaration, nowFormats.map((each) => each.declaration))
  const thenLabels = linkLabels(thenDb, thenRows, before, thenFormats.map((each) => each.declaration))
  const shared = declaration.columns.filter((column) => before.columns.some((one) => one.name === column.name))
  const thenColumn = (column: ColumnDeclaration): ColumnDeclaration =>
    Format.of(before).column(column.name) ?? column
  const nowText = (row: StoredRow, column: ColumnDeclaration): string => cellText(column, row, nowLabels)
  const thenText = (row: StoredRow, column: ColumnDeclaration): string => cellText(thenColumn(column), row, thenLabels)

  const key = keyColumn(declaration, before)
  const naming = labelColumn(declaration)
  const added: StoredRow[] = []
  const changed: { row: StoredRow; changes: ColumnChange[] }[] = []
  let removed: StoredRow[] = []

  if (key !== undefined) {
    const byKey = new Map<string, StoredRow>()
    const unkeyedThen: StoredRow[] = []
    for (const row of thenRows) {
      const value = thenText(row, key)
      if (value === '-') unkeyedThen.push(row)
      else byKey.set(value, row)
    }
    const unkeyedNow: StoredRow[] = []
    for (const row of nowRows) {
      const value = nowText(row, key)
      if (value === '-') {
        unkeyedNow.push(row)
        continue
      }
      const was = byKey.get(value)
      if (was === undefined) {
        added.push(row)
        continue
      }
      byKey.delete(value)
      const changes = shared.flatMap((column) => {
        const one = change(column, thenText(was, column), nowText(row, column))
        return one === undefined ? [] : [one]
      })
      if (changes.length > 0) changed.push({ row, changes })
    }
    removed = [...byKey.values()]
    // A row with nothing in the key column is matched whole, as below.
    const whole = matchWhole(unkeyedNow, unkeyedThen, shared, nowText, thenText)
    added.push(...whole.added)
    removed.push(...whole.removed)
  } else {
    const whole = matchWhole(nowRows, thenRows, shared, nowText, thenText)
    added.push(...whole.added)
    removed = whole.removed
  }

  const gained = declaration.columns.filter((column) => !before.columns.some((one) => one.name === column.name))
  const lost = before.columns.filter((column) => !declaration.columns.some((one) => one.name === column.name))
  if (added.length === 0 && changed.length === 0 && removed.length === 0 && gained.length === 0 && lost.length === 0) {
    return undefined
  }

  const thenNaming = labelColumn(before)
  const matchedBy =
    key === undefined
      ? 'no unique column, so rows are matched whole: a changed row shows as one removed and one added'
      : `matched by \`${key.name}\``
  return {
    name: declaration.name,
    line: paragraphs(
      `**${declaration.name}** (${matchedBy}): ${added.length} added, ${changed.length} changed, ${removed.length} removed.`,
      gained.length === 0 && lost.length === 0
        ? undefined
        : [
            gained.length === 0 ? '' : `Columns declared since: ${gained.map((one) => one.name).join(', ')}.`,
            lost.length === 0 ? '' : `Columns no longer declared: ${lost.map((one) => one.name).join(', ')}.`,
          ]
            .filter((one) => one !== '')
            .join(' '),
      listed('Added', added.map((row) => `${nameOf(row, naming, nowLabels)} (${row.id})`)),
      listed(
        'Changed',
        changed.map(
          ({ row, changes }) =>
            `${nameOf(row, naming, nowLabels)} (${row.id}) — ` +
            changes.map((one) => `${one.column}: ${one.was} → ${one.is}`).join('; '),
        ),
      ),
      listed('Removed', removed.map((row) => nameOf(row, thenNaming, thenLabels))),
    ),
    added: added.length,
    changed: changed.length,
    removed: removed.length,
  }
}

/**
 * The column rows are matched by: the naming column when it is unique, else the
 * first unique column both versions declare — or none.
 */
function keyColumn(declaration: FormatDeclaration, before: FormatDeclaration): ColumnDeclaration | undefined {
  const declaredThen = (column: ColumnDeclaration): boolean =>
    before.columns.some((one) => one.name === column.name && one.unique)
  const naming = labelColumn(declaration)
  if (naming?.unique === true && declaredThen(naming)) return naming
  return declaration.columns.find((column) => column.unique && declaredThen(column))
}

/** Rows matched by every shared column at once: what is left over each side was added or removed. */
function matchWhole(
  nowRows: readonly StoredRow[],
  thenRows: readonly StoredRow[],
  shared: readonly ColumnDeclaration[],
  nowText: (row: StoredRow, column: ColumnDeclaration) => string,
  thenText: (row: StoredRow, column: ColumnDeclaration) => string,
): { added: StoredRow[]; removed: StoredRow[] } {
  const waiting = new Map<string, StoredRow[]>()
  for (const row of thenRows) {
    const whole = shared.map((column) => thenText(row, column)).join('\u0000')
    waiting.set(whole, [...(waiting.get(whole) ?? []), row])
  }
  const added: StoredRow[] = []
  for (const row of nowRows) {
    const whole = shared.map((column) => nowText(row, column)).join('\u0000')
    const same = waiting.get(whole)
    if (same === undefined || same.length === 0) added.push(row)
    else same.shift()
  }
  return { added, removed: [...waiting.values()].flat() }
}

/** One column's change, short: whole when short, a list as what it gained and lost, else the passage. */
function change(column: ColumnDeclaration, was: string, is: string): ColumnChange | undefined {
  if (was === is) return undefined
  if (column.type === 'links' || column.type === 'enums') {
    const then = was === '-' ? [] : was.split(', ')
    const now = is === '-' ? [] : is.split(', ')
    const gained = now.filter((one) => !then.includes(one))
    const lost = then.filter((one) => !now.includes(one))
    return {
      column: column.name,
      was: `${String(then.length)} listed`,
      is: [
        ...(gained.length > 0 ? [`added ${gained.join(', ')}`] : []),
        ...(lost.length > 0 ? [`removed ${lost.join(', ')}`] : []),
      ].join('; ') || now.join(', '),
    }
  }
  const short = (value: string): boolean => value.length <= SHORT && !value.includes('\n')
  if (was === '-' || is === '-' || (short(was) && short(is))) {
    return { column: column.name, was: empty(was, short), is: empty(is, short) }
  }
  const passage = differingPassage(was, is)
  return { column: column.name, ...passage }
}

function empty(value: string, short: (value: string) => boolean): string {
  if (value === '-') return '(empty)'
  return short(value) ? value : differingPassage('', value).is
}

/** What a row is called: its naming column, else its id. */
function nameOf(row: StoredRow, naming: ColumnDeclaration | undefined, labels: ReadonlyMap<string, string>): string {
  if (naming === undefined) return row.id
  const text = cellText(naming, row, labels)
  return text === '-' ? row.id : text
}

/** A list of rows under a heading, cut short past `SHOWN_ROWS`. */
function listed(heading: string, lines: readonly string[]): string | undefined {
  if (lines.length === 0) return undefined
  const shown = lines.slice(0, SHOWN_ROWS).map((line) => `- ${line}`)
  const rest = lines.length - shown.length
  return [`${heading}:`, ...shown, ...(rest > 0 ? [`- and ${String(rest)} more`] : [])].join('\n')
}
