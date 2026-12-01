/**
 * **History moves to a committed archive document that `start_here` never reads**
 * (M67 U2, D-664).
 *
 * `docs/memory.emd` had grown to 3 MB, and more than a third of it was the
 * record of finished work that no session starts from: the brief and report of
 * every unit under a closed milestone, the body of every inbox row already
 * applied, the settled review entries of closed milestones and the done
 * findings of a closed clean-up pass. This moves that text into a second
 * document beside it, `docs/memory-archive.emd`, stored as text and committed,
 * which declares the same formats — so a session asks it the same question by
 * the same ref (`format_rows unit match:{ref:"M54 U3"}` on the archive's path).
 *
 * What moves, and what stays so that no link in the live document breaks:
 *
 * - **A built or dropped unit under a closed milestone keeps its row** — ref, state, landed,
 *   decision, commit, files, paths, everything a link or a check reads — and
 *   loses its `brief` and `report`. The archive holds a row for it with the
 *   same ref, its milestone, scope, title, state, landed and commit, and the
 *   two texts. A unit still planned under a closed milestone (refiled, not
 *   yet taken) keeps its brief: somebody may build from it.
 * - **A settled review entry (accepted, fault or dropped) on a closed milestone
 *   and a done finding of one move whole**: nothing links to either.
 * - **An applied inbox row keeps its row and loses its `body`**; the archive's
 *   row has its subject, sender, date, refs, state, what it became, and the body.
 * - **Decision, rule, term and open question rows never move** (MEM-5).
 *
 * The archive holds every milestone row its units point at, and every link it
 * keeps resolves inside it; a link to something it does not hold is left out,
 * since the live row still has it. Run again it moves nothing twice: what was
 * moved is no longer in the live document, and an archive row is refreshed
 * from the live one without losing the text it already holds.
 *
 * It works on the parsed text and writes both documents through the engine —
 * `applyDocument` into a fresh document, then `exportEncoded` — so what it
 * writes is exactly what the next save would write, and opens.
 */
import { err, ok, type Result } from '@/core/result.ts'
import {
  readDocument,
  splitParts,
  type ParsedDocument,
  type ParsedFormat,
  type ParsedRow,
} from '@/domain/format/document.ts'
import type { StoredValue } from '@/domain/format/row.ts'
import { createDatabase, SCHEMA_VERSION } from '../../db/database.ts'
import { applyDocument } from '../../repositories/formatDocumentRepository.ts'
import { exportEncoded } from '../../storage/encoding.ts'
import { Format } from '@/domain/format/format.ts'

/** How many of each kind of thing one run moved. */
export interface HistoryMoved {
  /** Units whose brief or report went to the archive. */
  readonly units: number
  readonly reviewEntries: number
  readonly findings: number
  /** Applied inbox rows whose body went to the archive. */
  readonly inboxBodies: number
}

export interface ArchivedHistory {
  readonly main: string
  readonly archive: string
  readonly moved: HistoryMoved
}

/** What an archive's unit row keeps: enough to read it on its own, and the two texts. */
const UNIT_COLUMNS = ['ref', 'scope', 'title', 'landed', 'state', 'commit', 'brief', 'report'] as const
/** The texts that leave the live unit row. */
const UNIT_TEXTS = ['brief', 'report'] as const
/** What an archive's inbox row keeps. */
const INBOX_COLUMNS = ['subject', 'from', 'sent_on', 'refs', 'state', 'became', 'body'] as const
/** A unit whose brief nobody will build from again. A planned one under a closed milestone keeps it. */
const FINISHED = new Set(['built', 'dropped'])
/** A review entry that is no longer anybody's to judge. */
const SETTLED_REVIEW = new Set(['accepted', 'fault', 'dropped'])

/** The column each moved format names its rows by — the label its links use. */
const LABEL: Readonly<Record<string, string>> = {
  unit: 'ref',
  milestone: 'ref',
  finding: 'ref',
  inbox: 'subject',
  review_entry: 'do',
}

/** Parse a text document, refusing one this build would have to migrate. */
export function parseDocumentText(text: string): Result<ParsedDocument, string> {
  const header = /^<!-- emerald document, schema (\d+) -->/.exec(text)
  if (header === null) return err('Not a document stored as text — save it as text first (D-246).')
  if (Number(header[1]) !== SCHEMA_VERSION) {
    return err(
      `The document is at schema ${header[1]} and this build at ${String(SCHEMA_VERSION)} — ` +
        'open it in the app once and save it, then run this again.',
    )
  }
  const parts = splitParts(text)
  if (!parts.ok) return parts
  return readDocument(parts.value)
}

/** A parsed document written through the engine, as its next save would write it. */
export async function renderDocument(parsed: ParsedDocument): Promise<Result<string, string>> {
  const db = await createDatabase(SCHEMA_VERSION)
  try {
    const applied = applyDocument(db, parsed, Date.now())
    if (!applied.ok) return applied
    const bytes = await exportEncoded(db, 'text')
    if (!bytes.ok) return bytes
    return ok(new TextDecoder().decode(bytes.value))
  } finally {
    db.close()
  }
}

function filled(value: StoredValue | undefined): boolean {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

function labelOf(format: string, row: ParsedRow): string {
  return String(row.cells[LABEL[format] ?? 'ref'] ?? '')
}

function linkOf(row: ParsedRow, column: string): string | undefined {
  const value = row.links[column]
  return typeof value === 'string' ? value : undefined
}

function pick(row: ParsedRow, columns: readonly string[], links: Readonly<Record<string, string | readonly string[]>> = {}): ParsedRow {
  const cells: Record<string, StoredValue> = {}
  for (const column of columns) {
    const value = row.cells[column]
    if (filled(value)) cells[column] = value as StoredValue
  }
  return { cells, links }
}

function without(row: ParsedRow, columns: readonly string[]): ParsedRow {
  const cells: Record<string, StoredValue> = { ...row.cells }
  for (const column of columns) delete cells[column]
  return { cells, links: row.links }
}

/** Only the cells and links a declaration still has: the archive follows the live declarations. */
function fitted(format: ParsedFormat, row: ParsedRow): ParsedRow {
  const names = new Set(format.declaration.columns.map((column) => column.name))
  return {
    cells: Object.fromEntries(Object.entries(row.cells).filter(([name]) => names.has(name))),
    links: Object.fromEntries(Object.entries(row.links).filter(([name]) => names.has(name))),
  }
}

function rowsOf(document: ParsedDocument | undefined, name: string): readonly ParsedRow[] {
  return document?.formats.find((format) => format.declaration.name === name)?.rows ?? []
}

/**
 * Move the history out of `mainText` into `archiveText` (or a new archive),
 * and say what moved. `today` is the day the moved formats are marked changed.
 */
export async function archiveHistory(
  mainText: string,
  archiveText: string | undefined,
  today: string,
): Promise<Result<ArchivedHistory, string>> {
  const main = parseDocumentText(mainText)
  if (!main.ok) return err(`docs/memory.emd: ${main.error}`)
  let old: ParsedDocument | undefined
  if (archiveText !== undefined) {
    const parsed = parseDocumentText(archiveText)
    if (!parsed.ok) return err(`docs/memory-archive.emd: ${parsed.error}`)
    old = parsed.value
  }
  const live = main.value

  const milestones = rowsOf(live, 'milestone')
  const closed = new Set(milestones.filter((row) => row.cells['state'] === 'closed').map((row) => labelOf('milestone', row)))
  const units = rowsOf(live, 'unit')
  const milestoneOfUnit = new Map(units.map((row) => [labelOf('unit', row), linkOf(row, 'milestone')]))
  const onClosed = (unit: string | undefined): boolean =>
    unit !== undefined && closed.has(milestoneOfUnit.get(unit) ?? '')

  // ── units: the live row loses its texts; the archive's row has them ──
  const archivedUnits = new Map(rowsOf(old, 'unit').map((row) => [labelOf('unit', row), row]))
  let movedUnits = 0
  const liveUnits = units.map((row) => {
    const milestone = linkOf(row, 'milestone')
    if (milestone === undefined || !closed.has(milestone) || !FINISHED.has(String(row.cells['state']))) return row
    const ref = labelOf('unit', row)
    const before = archivedUnits.get(ref)
    const next = pick(row, UNIT_COLUMNS, { milestone })
    const cells: Record<string, StoredValue> = { ...next.cells }
    for (const column of UNIT_TEXTS) {
      if (!filled(cells[column]) && before !== undefined && filled(before.cells[column])) {
        cells[column] = before.cells[column] as StoredValue
      }
    }
    archivedUnits.set(ref, { cells, links: next.links })
    if (UNIT_TEXTS.some((column) => filled(row.cells[column]))) movedUnits += 1
    return without(row, UNIT_TEXTS)
  })

  // ── review entries and findings: settled ones on a closed milestone move whole ──
  const reviews = rowsOf(live, 'review_entry')
  const movingReview = (row: ParsedRow): boolean =>
    SETTLED_REVIEW.has(String(row.cells['state'])) && onClosed(linkOf(row, 'unit'))
  const findings = rowsOf(live, 'finding')
  const movingFinding = (row: ParsedRow): boolean => row.cells['state'] === 'done' && onClosed(linkOf(row, 'found_by'))

  // ── inbox: an applied row loses its body ──
  const inbox = rowsOf(live, 'inbox')
  const movingBody = (row: ParsedRow): boolean => row.cells['state'] === 'applied' && filled(row.cells['body'])
  const archivedInbox = [
    ...rowsOf(old, 'inbox'),
    ...inbox.filter(movingBody).map((row) => pick(row, INBOX_COLUMNS)),
  ]

  const archivedReviews = [...rowsOf(old, 'review_entry'), ...reviews.filter(movingReview)]
  const archivedFindings = [...rowsOf(old, 'finding'), ...findings.filter(movingFinding)]

  // Every unit a moved row names is in the archive, and every milestone its units name.
  const liveUnitByRef = new Map(units.map((row) => [labelOf('unit', row), row]))
  for (const row of [...archivedReviews.map((each) => linkOf(each, 'unit')), ...archivedFindings.map((each) => linkOf(each, 'found_by'))]) {
    if (row === undefined || archivedUnits.has(row)) continue
    const source = liveUnitByRef.get(row)
    if (source === undefined) return err(`A moved row names the unit ${row}, which neither document holds.`)
    const milestone = linkOf(source, 'milestone')
    archivedUnits.set(row, pick(source, UNIT_COLUMNS.filter((column) => !UNIT_TEXTS.includes(column as never)), milestone === undefined ? {} : { milestone }))
  }
  const liveMilestoneByRef = new Map(milestones.map((row) => [labelOf('milestone', row), row]))
  const archivedMilestones = new Map(rowsOf(old, 'milestone').map((row) => [labelOf('milestone', row), row]))
  for (const row of archivedUnits.values()) {
    const milestone = linkOf(row, 'milestone')
    if (milestone === undefined) continue
    const source = liveMilestoneByRef.get(milestone)
    if (source !== undefined) archivedMilestones.set(milestone, source)
    else if (!archivedMilestones.has(milestone)) return err(`An archived unit names the milestone ${milestone}, which neither document holds.`)
  }

  const moved: HistoryMoved = {
    units: movedUnits,
    reviewEntries: reviews.filter(movingReview).length,
    findings: findings.filter(movingFinding).length,
    inboxBodies: inbox.filter(movingBody).length,
  }
  const touched = new Set<string>()
  if (moved.units > 0) touched.add('unit')
  if (moved.reviewEntries > 0) touched.add('review_entry')
  if (moved.findings > 0) touched.add('finding')
  if (moved.inboxBodies > 0) touched.add('inbox')

  const liveRows: Readonly<Record<string, readonly ParsedRow[]>> = {
    unit: liveUnits,
    review_entry: reviews.filter((row) => !movingReview(row)),
    finding: findings.filter((row) => !movingFinding(row)),
    inbox: inbox.map((row) => (movingBody(row) ? without(row, ['body']) : row)),
  }
  const archiveRows: Readonly<Record<string, readonly ParsedRow[]>> = {
    unit: [...archivedUnits.values()],
    milestone: [...archivedMilestones.values()],
    review_entry: archivedReviews,
    finding: archivedFindings,
    inbox: archivedInbox,
  }

  const changed = new Map(live.changed)
  for (const name of touched) changed.set(name, today)
  const nextMain: ParsedDocument = {
    ...live,
    changed,
    formats: live.formats.map((format) => {
      const rows = liveRows[format.declaration.name]
      return rows === undefined ? format : { declaration: format.declaration, rows }
    }),
  }

  // A new archive starts from the live document's marks; either way what moved is marked today.
  const archiveChanged = new Map(old?.changed ?? live.changed)
  for (const name of touched) archiveChanged.set(name, today)
  const nextArchive: ParsedDocument = {
    ...live,
    seeds: [],
    readings: [],
    readerNames: [],
    changed: archiveChanged,
    formats: live.formats.map((format) => ({
      declaration: format.declaration,
      rows: (archiveRows[format.declaration.name] ?? []).map((row) => keepResolving(format, fitted(format, row), archiveRows)),
    })),
  }

  const mainOut = await renderDocument(nextMain)
  if (!mainOut.ok) return err(`docs/memory.emd: ${mainOut.error}`)
  const archiveOut = await renderDocument(nextArchive)
  if (!archiveOut.ok) return err(`docs/memory-archive.emd: ${archiveOut.error}`)
  return ok({ main: mainOut.value, archive: archiveOut.value, moved })
}

/**
 * A link the archive cannot resolve is left out — the live row still has it. A
 * `links` list keeps the names the archive holds.
 */
function keepResolving(format: ParsedFormat, row: ParsedRow, rows: Readonly<Record<string, readonly ParsedRow[]>>): ParsedRow {
  const links: Record<string, string | readonly string[]> = {}
  for (const [column, value] of Object.entries(row.links)) {
    const target = Format.of(format.declaration).column(column)?.target
    if (target === undefined) continue
    const held = new Set((rows[target] ?? []).map((each) => labelOf(target, each)))
    if (typeof value === 'string') {
      if (held.has(value)) links[column] = value
    } else {
      const kept = value.filter((name) => held.has(name))
      if (kept.length > 0) links[column] = kept
    }
  }
  return { cells: row.cells, links }
}
