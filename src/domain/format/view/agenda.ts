/** An agenda: rows by day, done or not, and the windows they meet in. Split from format/view.ts by job (M67 U9). */

import type { BoardColumn } from './board.ts'
import { dayCount } from './days.ts'
import { type LineShape, lineShapeOf } from './links.ts'
import { isMemberOf } from './ready.ts'

/**
 * `done handed_in dropped` into its members — or nothing, when it is not one.
 * Only the first word is the keyword, so a member may be called `done` itself
 * (`done done dropped`), and commas between members read as spaces (M42 F11).
 */
export function readAgendaDone(setting: string): readonly string[] | undefined {
  const [word, ...members] = setting.split(/[\s,]+/).filter((each) => each !== '')
  if (word !== 'done' || members.length === 0) return undefined
  return [...new Set(members)]
}

/** What one format puts on the agenda. */
export interface AgendaShape<C> extends LineShape<C> {
  /** The date a row is on the agenda by. */
  readonly date: C
  /** Whether the format's views chose it — not merely its first date — which `start_here` asks only of. */
  readonly chosen: boolean
  /** The column that says a row is finished, and the members that say it — or nothing, and nothing is overdue. */
  readonly done: { readonly column: C; readonly members: readonly string[] } | undefined
}

/**
 * The agenda a format is on, or nothing when it has no date. A `date` on a
 * column that is not one, or a `done` naming members its column has not got,
 * is left out rather than trusted, as the other views leave theirs.
 */
export function agendaOf<C extends BoardColumn>(
  columns: readonly C[],
  settings: ReadonlyMap<string, string>,
): AgendaShape<C> | undefined {
  const dates = columns.filter((column) => column.type === 'date')
  const chosen = dates.find((column) => settings.get(column.name) === 'date')
  const date = chosen ?? dates[0]
  if (date === undefined) return undefined
  let done: { column: C; members: readonly string[] } | undefined
  for (const column of columns) {
    const members = readAgendaDone(settings.get(column.name) ?? '')
    if (members === undefined || done !== undefined) continue
    const kept = members.filter((member) => isMemberOf(column, member))
    if (kept.length > 0) done = { column, members: kept }
  }
  const line = lineShapeOf(columns, settings, [date])
  return { ...line, date, chosen: chosen !== undefined, done }
}

/** One day of the agenda and the rows on it. */
export interface AgendaDay<R> {
  readonly date: string
  readonly rows: readonly R[]
}

/**
 * Rows into days, earliest first; within a day by `tie` — the format's place
 * in the document, then the row's name — so a day reads the same on every
 * render. A row whose date is not a day is left out: it is on no day.
 */
export function agendaDays<R>(
  rows: readonly R[],
  dateOf: (row: R) => string | undefined,
  tie: (a: R, b: R) => number,
): readonly AgendaDay<R>[] {
  const days = new Map<string, R[]>()
  for (const row of rows) {
    const date = dateOf(row)
    if (date === undefined || dayCount(date) === undefined) continue
    const day = days.get(date)
    if (day === undefined) days.set(date, [row])
    else day.push(row)
  }
  return [...days.keys()].sort().map((date) => ({ date, rows: [...(days.get(date) ?? [])].sort(tie) }))
}

/**
 * The window a filter's own and the agenda's meet in — both ends taken, ISO
 * days comparing as text — or nothing when they do not meet at all.
 */
export function meetWindows(
  a: { readonly from?: string | undefined; readonly through?: string | undefined },
  b: { readonly from?: string | undefined; readonly through?: string | undefined },
): { readonly from?: string | undefined; readonly through?: string | undefined } | undefined {
  const from = a.from === undefined ? b.from : b.from === undefined ? a.from : a.from > b.from ? a.from : b.from
  const through =
    a.through === undefined ? b.through : b.through === undefined ? a.through : a.through < b.through ? a.through : b.through
  if (from !== undefined && through !== undefined && from > through) return undefined
  return { from, through }
}
