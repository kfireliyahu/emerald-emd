/**
 * The roadmap, and what names a row, read from the document (D-302, D-401). Both read links,
 * one hop (D-224): a roadmap folds the rows that name a row; an entry reads what names it.
 * Nothing is kept — every call reads the rows as they stand. The shapes are
 * `domain/format/view/`'s; this file fetches what they say to.
 */

import type { Database } from 'sql.js'

import { labelColumn, type ColumnDeclaration, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { readValue, type StoredRow, type StoredValue } from '@/domain/format/row.ts'
import { idsIn } from '@/domain/format/columnType.ts'
import { clockRange } from '@/domain/format/clock.ts'
import { agendaDays, agendaOf, meetWindows, type AgendaDay, type AgendaShape } from '@/domain/format/view/agenda.ts'
import { foldUnder, inRoadmapOrder, byName, roadmapOf, type Fold, type RoadmapShape } from '@/domain/format/view/roadmap.ts'
import { lineShapeOf, linksNaming, type LineShape } from '@/domain/format/view/links.ts'
import { entryLayout, entryOrder } from '@/domain/format/view/entry.ts'
import { wayOf } from '@/domain/format/view/ways.ts'
import { readyOf, readyRows, stalledRows, closingRows, startOf, startQuestions, type StartShape, type ReadyShape, type StartQuestion } from '@/domain/format/view/ready.ts'
import { listOf } from '@/domain/format/view/list.ts'
import { filterQuery, type FilterRefusal, type RowFilter } from './formatFilterRepository.ts'
import { countRows, linkLabels, listRows, readRow, type RowQuery } from './formatRowRepository.ts'
import { entryHeaders, entryInputs, entryPlaces, viewSettings } from './formatViewRepository.ts'

/** One row as a line: the format it is a row of, the row, and what its line shows. */
export interface ViewLine {
  readonly format: FormatDeclaration
  readonly row: StoredRow
  readonly shape: LineShape<ColumnDeclaration>
}

/** The rows of one fold under one row of a roadmap. */
export interface FoldedLines {
  readonly fold: Fold<FormatDeclaration, ColumnDeclaration>
  readonly lines: readonly ViewLine[]
  /** How many fold there before the fold's filter held any back — `lines.length` when none did. */
  readonly total: number
}

export interface RoadmapData {
  readonly shape: RoadmapShape<FormatDeclaration, ColumnDeclaration>
  /** The format's rows in order, each with every fold's rows that name it. */
  readonly rows: readonly { readonly line: ViewLine; readonly folds: readonly FoldedLines[] }[]
  /** Folded rows naming no row of the roadmap — drawn apart, never dropped. */
  readonly loose: readonly FoldedLines[]
  /** What every link id on the page is called. */
  readonly labels: ReadonlyMap<string, string>
}

/** How many rows of each format a roadmap reads — high, since a capped roadmap would drop units silently. */
const ROADMAP_CAP = 20_000

/** A format's roadmap, or nothing when it cannot have one (`roadmapOf`). */
export function roadmapData(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  filter: RowQuery = {},
  /** What each folded format's rows are held to, by name: a milestone shows only its planned units. */
  folds: ReadonlyMap<string, RowQuery> = new Map(),
): RoadmapData | undefined {
  const settings = (format: string) => viewSettings(db, format, 'roadmap')
  const shape = roadmapOf<ColumnDeclaration, FormatDeclaration>(declaration, declarations, settings)
  if (shape === undefined) return undefined

  const labels = new Map<string, string>()
  const rootRows = listRows(db, declaration, { limit: ROADMAP_CAP })
  // **A filter names the rows drawn, not the ones folded against**:
  // what folds under a row left out is still under a row, so it is not loose.
  const kept = keptIds(db, declaration, filter)
  addLabels(labels, db, rootRows, declaration, declarations)
  const ordered = inRoadmapOrder(rootRows, (row) => numberIn(shape.order, row), (row) => nameOf(shape, row))
  const roots = new Set(ordered.map((row) => row.id))

  const folded = shape.folds.map((fold) => {
    const rows = listRows(db, fold.format, { limit: ROADMAP_CAP })
    addLabels(labels, db, rows, fold.format, declarations)
    const held = keptIds(db, fold.format, folds.get(fold.format.name) ?? {})
    return {
      fold,
      held,
      ...foldUnder(roots, rows, (row) => idsIn(row.cells[fold.through.name]), (row) => nameOf(fold, row)),
    }
  })
  const linesOf = (
    fold: Fold<FormatDeclaration, ColumnDeclaration>,
    held: ReadonlySet<string> | undefined,
    rows: readonly StoredRow[],
  ): FoldedLines => ({
    fold,
    lines: rows.filter((each) => held === undefined || held.has(each.id)).map((each) => ({ format: fold.format, row: each, shape: fold })),
    total: rows.length,
  })

  return {
    shape,
    rows: ordered.filter((row) => kept === undefined || kept.has(row.id)).map((row) => ({
      line: { format: declaration, row, shape },
      folds: folded.map(({ fold, held, under }) => linesOf(fold, held, under.get(row.id) ?? [])),
    })),
    loose: folded
      .filter(({ loose }) => kept === undefined && loose.length > 0)
      .map(({ fold, held, loose }) => linesOf(fold, held, loose))
      .filter((each) => each.lines.length > 0),
    labels,
  }
}

/** The roadmap a format's rows fold under: that format, the link they fold through, and its naming column. */
export interface RoadmapAbove {
  readonly format: FormatDeclaration
  readonly through: ColumnDeclaration
  readonly name: ColumnDeclaration | undefined
}

/**
 * The roadmap a format without one is drawn in: the first whose roadmap folds its rows — a unit
 * in its milestone's lane. Nothing when none does.
 */
export function roadmapAbove(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
): RoadmapAbove | undefined {
  const settings = (format: string) => viewSettings(db, format, 'roadmap')
  for (const each of declarations) {
    if (each.name === declaration.name) continue
    const shape = roadmapOf<ColumnDeclaration, FormatDeclaration>(each, declarations, settings)
    const fold = shape?.folds.find((one) => one.format.name === declaration.name)
    if (shape !== undefined && fold !== undefined) return { format: each, through: fold.through, name: shape.name }
  }
  return undefined
}

/**
 * The rows a filter keeps, by id, or nothing when it asks for nothing — through `listRows`, so a
 * view that reads every row shows what `format_rows` with the same filter returns.
 */
function keptIds(db: Database, declaration: FormatDeclaration, filter: RowQuery): ReadonlySet<string> | undefined {
  const { match, search, formats, windows, ranges, today } = filter
  // A window around today and an amount's range hold rows back too (D-472).
  if ((match?.size ?? 0) === 0 && (search ?? '') === '' && (windows?.size ?? 0) === 0 && (ranges?.size ?? 0) === 0) return undefined
  return new Set(
    listRows(db, declaration, {
      ...(match === undefined ? {} : { match }),
      ...(search === undefined ? {} : { search }),
      ...(formats === undefined ? {} : { formats }),
      ...(windows === undefined ? {} : { windows }),
      ...(ranges === undefined ? {} : { ranges }),
      ...(today === undefined ? {} : { today }),
      limit: ROADMAP_CAP,
    }).map((row) => row.id),
  )
}

/** The rows one link column names, or the rows naming this one through it. */
export interface LinkedLines {
  readonly format: FormatDeclaration
  readonly column: ColumnDeclaration
  readonly lines: readonly ViewLine[]
}

/**
 * What names one row, for its entry (D-401). Every link column in any format naming this one has
 * a group — empty is an answer, missing a question — of lines drawn as `entryLineShape` says.
 * One hop.
 */
export interface EntryLinks {
  readonly namedBy: readonly LinkedLines[]
  /** What every id this row's links hold, and every row named here, is called. */
  readonly labels: ReadonlyMap<string, string>
}

/** What names one row, or nothing when the format has no row with this id. */
export function entryLinks(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  id: string,
): EntryLinks | undefined {
  const row = readRow(db, declaration, id)
  if (row === undefined) return undefined
  const labels = new Map<string, string>()
  addLabels(labels, db, [row], declaration, declarations)

  const namedBy = linksNaming<ColumnDeclaration, FormatDeclaration>(declarations, declaration.name).map(
    ({ format, column }) => {
      const rows = listRows(db, format, { match: new Map([[column.name, row.id]]) })
      addLabels(labels, db, rows, format, declarations)
      const named = labelColumn(format)
      const sorted = [...rows].sort((a, b) =>
        textIn(named, a).localeCompare(textIn(named, b), undefined, { numeric: true }),
      )
      const shape = entryLineShape(db, format)
      return { format, column, lines: sorted.map((each) => ({ format, row: each, shape })) }
    },
  )
  return { namedBy, labels }
}

/**
 * The rows this row's own links name, each as a line its entry draws (state and title, D-402).
 * An id no row answers to is left out and drawn by name alone.
 */
export function entryLinked(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  row: StoredRow,
): ReadonlyMap<string, ViewLine> {
  const lines = new Map<string, ViewLine>()
  for (const column of declaration.columns) {
    if ((column.type !== 'link' && column.type !== 'links') || column.target === undefined) continue
    const format = declarations.find((each) => each.name === column.target)
    if (format === undefined) continue
    const shape = entryLineShape(db, format)
    for (const id of idsIn(row.cells[column.name])) {
      const named = readRow(db, format, id)
      if (named !== undefined) lines.set(id, { format, row: named, shape })
    }
  }
  return lines
}

/**
 * A row as a line on another row's entry: name and state, and the title its own entry draws when
 * that is not its name.
 */
export function entryLineShape(db: Database, format: FormatDeclaration): LineShape<ColumnDeclaration> {
  const base = lineShapeOf(format.columns, new Map())
  const chosen = entryInputs(db, format.name)
  const layout = entryLayout(
    entryOrder(format.columns, entryPlaces(db, format.name)),
    (column) => wayOf(column, chosen.get(column.name)),
    entryHeaders(db, format.name),
  )
  const title = layout.title
  return { ...base, lines: title === undefined || title === base.name ? [] : [title] }
}

/** A held row: its line, and the rows still open that it waits on. */
interface HeldLines {
  readonly line: ViewLine
  readonly by: readonly ViewLine[]
}

export interface ReadyData {
  readonly shape: ReadyShape<ColumnDeclaration>
  /** In a ready member, waiting on nothing still open — what a session can start. */
  readonly ready: readonly ViewLine[]
  /** In a ready member, held up by rows still open. */
  readonly held: readonly HeldLines[]
  /** Being worked and taken longer ago than the view's `stalls`; empty without one, or without a day to count from. */
  readonly stalled: readonly ViewLine[]
  readonly labels: ReadonlyMap<string, string>
}

/**
 * What is ready (D-303), or nothing without a ready view (`readyOf`). Read whole every call, so a
 * unit built a moment ago releases its dependants on the next render.
 */
export function readyData(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  filter: RowQuery = {},
  asOf?: string,
): ReadyData | undefined {
  const shape = readyOf<ColumnDeclaration>(declaration, viewSettings(db, declaration.name, 'ready'))
  if (shape === undefined) return undefined
  // Every row is read to know what holds what; the filter names which are shown.
  const kept = keptIds(db, declaration, filter)
  const shown = (row: StoredRow): boolean => kept === undefined || kept.has(row.id)
  const rows = listRows(db, declaration, { limit: ROADMAP_CAP })
  const labels = new Map<string, string>()
  addLabels(labels, db, rows, declaration, declarations)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const split = readyRows(
    rows,
    shape.members,
    (row) => row.id,
    (row) => textIn(shape.state, row) || undefined,
    (row) => idsIn(row.cells[shape.waits.name]),
    (row) => nameOf(shape, row),
  )
  const lineOf = (row: StoredRow): ViewLine => ({ format: declaration, row, shape })
  const stalls = shape.stalls
  const stalled =
    stalls === undefined || asOf === undefined
      ? []
      : stalledRows(
          rows,
          shape.members,
          stalls.days,
          asOf,
          (row) => textIn(shape.state, row) || undefined,
          (row) => textIn(stalls.column, row) || undefined,
          (row) => nameOf(shape, row),
        )
  return {
    shape,
    ready: split.ready.filter(shown).map(lineOf),
    held: split.held.filter((each) => shown(each.row)).map((each) => ({
      line: lineOf(each.row),
      // A blocker that is not there is drawn by its id: it holds the row up
      // all the same (`readyRows`).
      by: each.by.map((id) => lineOf(byId.get(id) ?? { id, cells: {} })),
    })),
    stalled: stalled.filter(shown).map(lineOf),
    labels,
  }
}

/** A done ready row that rows of another format's start question still point at. */
interface OwedLine {
  readonly line: ViewLine
  /** The row's name, as its line is headed. */
  readonly name: string
  /** How many of those rows. */
  readonly open: number
  /** The name of the row it folds under, or nothing when it folds under none. */
  readonly under: string | undefined
}

/** A row the ready rows fold under that nothing of theirs holds open. */
interface ClosingLine {
  readonly line: ViewLine
  /** How many ready rows fold under it, every one done. */
  readonly rows: number
  /** How many rows of the owing formats still point at those. */
  readonly open: number
}

interface OwedData {
  /** The ready view's done members: what *done* means for the rows owed. */
  readonly done: readonly string[]
  /** The format the ready rows fold under in a roadmap, and its members a list ticks as done. */
  readonly under: { readonly format: FormatDeclaration; readonly done: readonly string[] } | undefined
  readonly closing: readonly ClosingLine[]
  readonly owed: readonly OwedLine[]
  /** What makes a row of an owing format open, as its start view asks it: `review_entry` where `state is open`. */
  readonly by: readonly string[]
}

/**
 * What a ready view's done rows still owe — open rows of another format linking to them — and
 * which roadmap rows may close, every row under them done. Read from views the document
 * already declares: the owed rows are those of a format whose start view asks an `is` question
 * and that link to a done ready row. Nothing without those views.
 */
function owedData(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
): OwedData | undefined {
  const shape = readyOf<ColumnDeclaration>(declaration, viewSettings(db, declaration.name, 'ready'))
  if (shape === undefined) return undefined
  const rows = listRows(db, declaration, { limit: ROADMAP_CAP })
  const stateOf = (row: StoredRow): string | undefined => textIn(shape.state, row) || undefined
  const isDone = (row: StoredRow): boolean => shape.members.done.includes(stateOf(row) ?? '')

  // Who owes: every format but this one whose start view asks `is`, through each link to this one —
  // all the rows it finds, whether or not it shows only the latest of them (D-701).
  const counts = new Map<string, number>()
  const asked: { readonly what: string; readonly ids: ReadonlySet<string> }[] = []
  for (const owing of declarations) {
    if (owing.name === declaration.name) continue
    const links = owing.columns.filter((each) => (each.type === 'link' || each.type === 'links') && each.target === declaration.name)
    const start = startOf(owing.columns, viewSettings(db, owing.name, 'start'))
    if (links.length === 0 || start === undefined || start.is.length === 0) continue
    const ids = new Set<string>()
    for (const row of listRows(db, owing, { match: startMatch(start), limit: ROADMAP_CAP })) {
      for (const link of links) {
        for (const id of idsIn(row.cells[link.name])) {
          counts.set(id, (counts.get(id) ?? 0) + 1)
          ids.add(id)
        }
      }
    }
    asked.push({ what: `${owing.name} where ${start.is.map((each) => `${each.column.name} is ${each.member}`).join(' and ')}`, ids })
  }

  // Where they fold: the first roadmap that folds these rows, and what its list ticks as done.
  const fold = declarations
    .map((each) => ({
      format: each,
      fold: roadmapOf<ColumnDeclaration, FormatDeclaration>(each, declarations, (name) => viewSettings(db, name, 'roadmap'))?.folds.find(
        (folded) => folded.format.name === declaration.name,
      ),
    }))
    .find((each) => each.fold !== undefined)
  const through = fold?.fold?.through
  const parentDone = fold === undefined ? undefined : listOf(fold.format.columns, viewSettings(db, fold.format.name, 'list')).done
  const parents = fold === undefined ? [] : listRows(db, fold.format, { limit: ROADMAP_CAP })
  const parentShape = fold === undefined ? undefined : entryLineShape(db, fold.format)
  const parentName = new Map(
    parents.map((row) => [row.id, parentShape === undefined ? row.id : nameOf(parentShape, row)] as const),
  )
  const underOf = (row: StoredRow): readonly string[] => (through === undefined ? [] : idsIn(row.cells[through.name]))
  const openOn = (each: readonly StoredRow[]): number => each.reduce((sum, row) => sum + (counts.get(row.id) ?? 0), 0)

  const closing =
    fold === undefined || parentDone === undefined || parentShape === undefined
      ? []
      : closingRows(
          [...parents].sort((a, b) => byName(parentName.get(a.id) ?? '', parentName.get(b.id) ?? '')),
          rows,
          shape.members.done,
          (row) => row.id,
          (row) => parentDone.members.includes(textIn(parentDone.column, row)),
          underOf,
          stateOf,
        ).map((each) => ({
          line: { format: fold.format, row: each.parent, shape: parentShape },
          rows: each.rows.length,
          open: openOn(each.rows),
        }))

  const owed = rows
    .filter((row) => isDone(row) && (counts.get(row.id) ?? 0) > 0)
    .sort((a, b) => byName(nameOf(shape, a), nameOf(shape, b)))
    .map((row) => ({
      line: { format: declaration, row, shape },
      name: nameOf(shape, row),
      open: counts.get(row.id) ?? 0,
      under: underOf(row).map((id) => parentName.get(id)).find((name) => name !== undefined),
    }))

  return {
    done: shape.members.done,
    under: fold === undefined || parentDone === undefined ? undefined : { format: fold.format, done: parentDone.members },
    closing,
    owed,
    // Only the formats that point at a row shown: an inbox with nothing new on a unit owes nothing.
    by: asked.filter((each) => owed.some((line) => each.ids.has(line.line.row.id))).map((each) => each.what),
  }
}

/**
 * The views a format's sheet tabs offer, and `show_format` may open on: the sheet, a board with
 * an enum, a roadmap when `roadmapOf` finds one, a ready list when declared.
 */
export function formatViews(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
): readonly ('sheet' | 'board' | 'list' | 'roadmap' | 'ready')[] {
  const settings = (format: string) => viewSettings(db, format, 'roadmap')
  return [
    'sheet',
    ...(declaration.columns.some((each) => each.type === 'enum') ? (['board'] as const) : []),
    // Every format has a list (D-519).
    'list' as const,
    ...(roadmapOf<ColumnDeclaration, FormatDeclaration>(declaration, declarations, settings) === undefined ? [] : (['roadmap'] as const)),
    ...(readyOf<ColumnDeclaration>(declaration, viewSettings(db, declaration.name, 'ready')) === undefined ? [] : (['ready'] as const)),
  ]
}

/**
 * What `start_here` draws: every format with a ready view and every roadmap its rows fold
 * under — chosen by the document's views, never by a pack's screen. Empty when neither exists.
 */
interface StartPicture {
  /** The formats whose roadmap is drawn, in the document's order. */
  readonly roadmaps: readonly string[]
  /** The formats whose ready list is drawn. */
  readonly ready: readonly string[]
}

export function startPicture(db: Database, declarations: readonly FormatDeclaration[]): StartPicture {
  const ready = declarations
    .filter((each) => readyOf<ColumnDeclaration>(each, viewSettings(db, each.name, 'ready')) !== undefined)
    .map((each) => each.name)
  const settings = (format: string) => viewSettings(db, format, 'roadmap')
  const roadmaps = declarations
    .filter((each) =>
      (roadmapOf<ColumnDeclaration, FormatDeclaration>(each, declarations, settings)?.folds ?? []).some((fold) =>
        ready.includes(fold.format.name),
      ),
    )
    .map((each) => each.name)
  return { roadmaps, ready }
}

/** One start-here answer: the question, the rows that answer it, and how many there are in all. */
export interface StartAnswer {
  readonly question: StartQuestion
  readonly declaration: FormatDeclaration
  readonly lines: readonly ViewLine[]
  /** Every row the question finds, before a `latest` count or the cap. */
  readonly total: number
  /** A ready view's held rows; empty for a start view. */
  readonly held: readonly HeldLines[]
  /** A ready view's stalled rows, and the date they are counted from; empty for a start view. */
  readonly stalled: readonly ViewLine[]
  readonly stalls: { readonly column: ColumnDeclaration; readonly days: number } | undefined
  /** A ready view's done rows still owed, and the rows they fold under that may close; nothing for a start view. */
  readonly owed: OwedData | undefined
  /** A ready view's rows under a row its `folds` names, one count per row and left out of `lines` and `held` (D-700). */
  readonly counted: readonly CountedLine[]
  /** The columns the question already says the value of — not printed again on every line. */
  readonly asked: readonly ColumnDeclaration[]
  readonly labels: ReadonlyMap<string, string>
}

/** The ready and held rows under one row a ready view `folds`, counted rather than listed. */
export interface CountedLine {
  /** The row they fold under, by its name. */
  readonly name: string
  readonly ready: number
  readonly held: number
  /** The `format_rows` call that lists them. */
  readonly call: string
}

/**
 * What a parked row holds, counted (D-700): the ready and held lines under a row whose state is
 * one of `folds`' members — a unit under a `planned` milestone — taken out and counted per row.
 */
function foldedAway(
  db: Database,
  declaration: FormatDeclaration,
  ready: ReadyData,
  declarations: readonly FormatDeclaration[],
): { readonly lines: readonly ViewLine[]; readonly held: readonly HeldLines[]; readonly counted: readonly CountedLine[] } {
  const folds = ready.shape.folds
  const parent = folds === undefined ? undefined : declarations.find((each) => each.name === folds.column.target)
  const state = parent?.columns.find((column) => column.type === 'enum' && folds?.members.some((member) => column.values?.includes(member)))
  if (folds === undefined || parent === undefined || state === undefined) return { lines: ready.ready, held: ready.held, counted: [] }
  const parentShape = lineShapeOf(parent.columns, new Map())
  const parked = new Map(
    listRows(db, parent, { match: new Map([[state.name, { values: [...folds.members] }]]), limit: ROADMAP_CAP }).map((row) => [
      row.id,
      nameOf(parentShape, row),
    ]),
  )
  const under = (line: ViewLine): string | undefined => idsIn(line.row.cells[folds.column.name]).find((id) => parked.has(id))
  const counts = new Map<string, { ready: number; held: number }>()
  const count = (id: string, key: 'ready' | 'held'): void => {
    const each = counts.get(id) ?? { ready: 0, held: 0 }
    counts.set(id, { ...each, [key]: each[key] + 1 })
  }
  const lines = ready.ready.filter((line) => {
    const id = under(line)
    if (id !== undefined) count(id, 'ready')
    return id === undefined
  })
  const held = ready.held.filter((each) => {
    const id = under(each.line)
    if (id !== undefined) count(id, 'held')
    return id === undefined
  })
  const members = ready.shape.members.ready
  const asked = `${ready.shape.state.name}:${members.length === 1 ? (members[0] ?? '') : `[${members.join(', ')}]`}`
  const counted = [...counts]
    .map(([id, each]) => {
      const name = parked.get(id) ?? id
      return { name, ...each, call: `format_rows ${declaration.name} match:{${folds.column.name}:${name}, ${asked}}` }
    })
    .sort((a, b) => byName(a.name, b.name))
  return { lines, held, counted }
}

/** How many rows a start view without `latest` answers with: read at every session's start, so short, saying what it left out. */
export const START_CAP = 25

/**
 * Every start-here answer the document declares (D-303): each ready view, then each start view
 * in `startQuestions`' order. Empty when it declares neither.
 */
export function startHere(db: Database, declarations: readonly FormatDeclaration[], asOf?: string): readonly StartAnswer[] {
  const questions = startQuestions<ColumnDeclaration, FormatDeclaration>(
    declarations,
    (format) => viewSettings(db, format, 'ready'),
    (format) => viewSettings(db, format, 'start'),
  )
  return questions.flatMap((question): StartAnswer[] => {
    const declaration = declarations.find((each) => each.name === question.format)
    if (declaration === undefined) return []
    if (question.kind === 'ready') {
      const ready = readyData(db, declaration, declarations, {}, asOf)
      if (ready === undefined) return []
      const { lines, held, counted } = foldedAway(db, declaration, ready, declarations)
      return [
        {
          question,
          declaration,
          lines,
          total: lines.length,
          held,
          counted,
          stalled: ready.stalled,
          stalls: ready.shape.stalls,
          owed: owedData(db, declaration, declarations),
          asked: [ready.shape.state],
          labels: ready.labels,
        },
      ]
    }
    const shape = startOf(declaration.columns, viewSettings(db, declaration.name, 'start'))
    if (shape === undefined) return []
    const found = listRows(db, declaration, { match: startMatch(shape), limit: ROADMAP_CAP })
    const latest = shape.latest
    const sorted =
      latest === undefined
        ? [...found].sort((a, b) => byName(nameOf(shape, a), nameOf(shape, b)))
        : [...found].sort((a, b) => {
            const x = orderedValue(latest.column, a)
            const y = orderedValue(latest.column, b)
            if (x !== y) {
              if (x === undefined) return 1
              if (y === undefined) return -1
              return x < y ? 1 : -1
            }
            return byName(nameOf(shape, b), nameOf(shape, a))
          })
    const shown = sorted.slice(0, latest?.count ?? START_CAP)
    const labels = new Map<string, string>()
    addLabels(labels, db, shown, declaration, declarations)
    return [
      {
        question,
        declaration,
        lines: shown.map((row) => ({ format: declaration, row, shape })),
        total: found.length,
        held: [],
        stalled: [],
        stalls: undefined,
        owed: undefined,
        counted: [],
        asked: shape.is.map((each) => each.column),
        labels,
      },
    ]
  })
}

/**
 * How many rows a format's start view finds — the count a screen shows for the question
 * `start_here` answers, so they agree. Nothing without a start view: not a zero.
 */
export function startCount(db: Database, declaration: FormatDeclaration): number | undefined {
  const shape = startOf(declaration.columns, viewSettings(db, declaration.name, 'start'))
  if (shape === undefined) return undefined
  return countRows(db, declaration, { match: startMatch(shape) })
}

/** A start view's `is` settings as a match: an enum's member, or a boolean as it is stored. */
function startMatch(shape: StartShape<ColumnDeclaration>): ReadonlyMap<string, StoredValue> {
  return new Map(
    shape.is.map((each) => [
      each.column.name,
      each.column.type === 'boolean' ? (each.member === 'true' ? 1 : 0) : each.member,
    ] as const),
  )
}

/** A date, a month or a number, as something that sorts — an ISO date sorts as text. */
function orderedValue(column: ColumnDeclaration, row: StoredRow): string | number | undefined {
  const value = readValue(column, row)
  return typeof value === 'string' || typeof value === 'number' ? value : undefined
}

function addLabels(
  into: Map<string, string>,
  db: Database,
  rows: readonly StoredRow[],
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
): void {
  for (const [id, label] of linkLabels(db, rows, declaration, declarations)) into.set(id, label)
  // A row's own name, so a line can be named by the same map as a link to it.
  const named = labelColumn(declaration)
  for (const row of rows) {
    const text = textIn(named, row)
    if (text !== '') into.set(row.id, text)
  }
}

function numberIn(column: ColumnDeclaration, row: StoredRow): number | undefined {
  const value = readValue(column, row)
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nameOf(shape: LineShape<ColumnDeclaration>, row: StoredRow): string {
  return textIn(shape.name, row) || row.id
}

function textIn(column: ColumnDeclaration | undefined, row: StoredRow): string {
  if (column === undefined) return ''
  const value = readValue(column, row)
  return typeof value === 'string' ? value : ''
}

/**
 * The agenda (D-473): every dated format's rows on one list of days from today, and above today
 * the rows a format says it still owes. Filtered by `filterQuery`, format by format, so it agrees
 * with `format_rows`. Here `date` names each format's own agenda date; any other column holds
 * only formats that have it. The clock is the caller's (D-472).
 */
export const AGENDA_DATE = 'date'

/** How many rows of one format the agenda reads ahead — a long list, and it says how many it left. */
const AGENDA_CAP = 500

/** One row on the agenda: its line, the day it is on, and whether that day is behind it. */
export interface AgendaLine extends ViewLine {
  readonly date: string
  readonly overdue: boolean
}

/** A format the agenda reads, by which date, and how many of its rows it left past the cap. */
interface AgendaFormat {
  readonly declaration: FormatDeclaration
  readonly shape: AgendaShape<ColumnDeclaration>
  readonly more: number
}

export interface AgendaData {
  /** The day it was asked on, `YYYY-MM-DD`. */
  readonly today: string
  /** Every format on it, in the document's order. */
  readonly formats: readonly AgendaFormat[]
  /** Rows before today not finished, earliest first — only of formats that say what finished is. */
  readonly overdue: readonly AgendaLine[]
  /** Today and every day after it that has a row. */
  readonly days: readonly AgendaDay<AgendaLine>[]
  /** The formats a filter left off, each with why. */
  readonly left: readonly { readonly format: FormatDeclaration; readonly reason: string }[]
  readonly labels: ReadonlyMap<string, string>
}

/** Every format a document puts on its agenda, each with the shape it is read by. */
function agendaFormats(
  db: Database,
  declarations: readonly FormatDeclaration[],
): readonly { readonly declaration: FormatDeclaration; readonly shape: AgendaShape<ColumnDeclaration> }[] {
  return declarations.flatMap((declaration) => {
    const shape = agendaOf(declaration.columns, viewSettings(db, declaration.name, 'agenda'))
    return shape === undefined ? [] : [{ declaration, shape }]
  })
}

/**
 * The agenda as it stands on `today` (`YYYY-MM-DD`, the runtime's), read whole each call.
 * `only` keeps formats whose agenda date was chosen, since a default date may be a past event.
 */
export function agendaData(
  db: Database,
  declarations: readonly FormatDeclaration[],
  today: string,
  filter: RowFilter = {},
  only?: 'chosen',
): AgendaData {
  const yesterday = clockRange({ kind: 'BEFORE' }, today)?.through
  const labels = new Map<string, string>()
  const formats: AgendaFormat[] = []
  const left: { format: FormatDeclaration; reason: string }[] = []
  const ahead: AgendaLine[] = []
  const overdue: AgendaLine[] = []
  const order = new Map(declarations.map((each, index) => [each.name, index]))
  for (const { declaration, shape } of agendaFormats(db, declarations)) {
    if (only === 'chosen' && !shape.chosen) continue
    const date = shape.date.name
    const match = Object.fromEntries(
      Object.entries(filter.match ?? {}).map(([name, value]) => [name === AGENDA_DATE ? date : name, value] as const),
    )
    const read = filterQuery(db, declaration, { ...filter, match }, declarations, today)
    if (!read.ok) {
      left.push({ format: declaration, reason: leftReason(declaration, read.error) })
      continue
    }
    const query = read.value
    const asked = query.windows?.get(date) ?? {}
    const windows = (range: { from?: string | undefined; through?: string | undefined }): RowQuery | undefined => {
      const met = meetWindows(asked, range)
      return met === undefined ? undefined : { ...query, windows: new Map([...(query.windows ?? []), [date, met]]), order: date }
    }
    const lineOf = (row: StoredRow, late: boolean): AgendaLine => ({
      format: declaration,
      row,
      shape,
      date: textIn(shape.date, row),
      overdue: late,
    })
    const later = windows({ from: today })
    let more = 0
    if (later !== undefined) {
      const rows = listRows(db, declaration, { ...later, limit: AGENDA_CAP })
      more = Math.max(0, countRows(db, declaration, later) - rows.length)
      addLabels(labels, db, rows, declaration, declarations)
      ahead.push(...rows.map((row) => lineOf(row, false)))
    }
    const done = shape.done
    const earlier = done === undefined || yesterday === undefined ? undefined : windows({ through: yesterday })
    if (done !== undefined && earlier !== undefined) {
      const rows = listRows(db, declaration, { ...earlier, limit: ROADMAP_CAP }).filter((row) => !isDone(done, row))
      addLabels(labels, db, rows, declaration, declarations)
      overdue.push(...rows.map((row) => lineOf(row, true)))
    }
    formats.push({ declaration, shape, more })
  }
  const tie = (a: AgendaLine, b: AgendaLine): number =>
    (order.get(a.format.name) ?? 0) - (order.get(b.format.name) ?? 0) || byName(nameOf(a.shape, a.row), nameOf(b.shape, b.row))
  return {
    today,
    formats,
    overdue: [...overdue].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : tie(a, b))),
    days: agendaDays(ahead, (line) => line.date || undefined, tie),
    left,
    labels,
  }
}

/** Whether a row is finished, by the agenda's `done`: an enum's member, or a boolean as it is stored. */
function isDone(done: NonNullable<AgendaShape<ColumnDeclaration>['done']>, row: StoredRow): boolean {
  const cell = row.cells[done.column.name]
  if (done.column.type === 'boolean') return cell !== null && cell !== undefined && done.members.includes(cell === 1 ? 'true' : 'false')
  return typeof cell === 'string' && done.members.includes(cell)
}

/** Why a filter left a format off the agenda, in a line. */
function leftReason(declaration: FormatDeclaration, refusal: FilterRefusal): string {
  return refusal.kind === 'NO_COLUMN' ? `${declaration.name} has no column ${refusal.name}.` : refusal.reason
}
