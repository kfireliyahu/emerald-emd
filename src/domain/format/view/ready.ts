/** What is ready, stalled and closing, and start_here's questions — the shapes the development pack's views draw. Split from format/view.ts by job (M67 U9). */

import type { BoardColumn } from './board.ts'
import { isLink, type LineShape, lineShapeOf, type LinkViewColumn, type SettingsOf, type ViewFormat } from './links.ts'
import { byName } from './roadmap.ts'

/**
 * **What is ready** — M27 U5, D-303.
 *
 * The rows of one format that are waiting to be started and wait on nothing
 * still open: a unit `planned` whose `blocks` names only units that are built
 * or dropped. A kind of view like the others, kept per column in
 * `format_view_column`, and three words:
 *
 * - `waits` — on a link (or links) column into the format's own rows: the rows
 *   this one waits on. A format naming none waits through its first such link.
 * - `ready <members> done <members>` — on an enum: the members a row is ready
 *   *from*, and the members that mean a row no longer holds anything up.
 *   Written rather than guessed, because nothing in `planned, built, dropped`
 *   says that `dropped` is finished — and a member added later (`in_progress`)
 *   holds a row up until somebody says it does not, which is the safe way round.
 * - `line` — a column shown on a row's line, as a roadmap's are.
 * - `stalls <days>` — on a date (M51 F4): when a row was taken. A row in a
 *   member that is neither ready nor done — being worked — whose date is more
 *   than that many days ago, or that has none, is listed as stalled: a session
 *   that died leaves its unit `in_progress` for ever, and nothing else says so.
 * - `folds <members>` — on a link to another format, shown on the line as
 *   `line` is (M67 U6, D-700): in `start_here`, the rows under a row of it in
 *   one of those members — a unit under a milestone still `planned` — are
 *   one count line per row rather than listed, ready and held alike. The
 *   milestone being built lists its units; a parked one says how many it holds.
 *
 * **A row named that is not there holds a row up**: a link to a missing row is
 * refused at the write, so one found here is a document somebody edited by hand,
 * and a row it holds up is shown as held rather than quietly ready.
 */
interface ReadyState {
  readonly ready: readonly string[]
  readonly done: readonly string[]
}

/** `ready planned done built dropped` into its two lists — or nothing, when it is not one. */
export function readReadyState(setting: string): ReadyState | undefined {
  const words = setting.split(/[\s,]+/).filter((word) => word !== '')
  const split = words.indexOf('done')
  if (words[0] !== 'ready' || split < 2 || split === words.length - 1) return undefined
  const ready = words.slice(1, split)
  const done = words.slice(split + 1)
  if ([...ready, ...done].some((word) => word === 'ready' || word === 'done')) return undefined
  if (ready.some((word) => done.includes(word))) return undefined
  return { ready, done }
}

/** The most days a `stalls` waits — a year; a claim older than that is stalled by any measure. */
const STALLS_MAX = 365

/** `stalls 1` into its days — or nothing, when it is not one. */
export function readStalls(setting: string): number | undefined {
  const [word, value, ...rest] = setting.trim().split(/\s+/)
  if (word !== 'stalls' || value === undefined || rest.length > 0 || !/^\d+$/.test(value)) return undefined
  const days = Number(value)
  return days >= 1 && days <= STALLS_MAX ? days : undefined
}

/** `folds planned` into its members — or nothing, when it is not one. */
export function readFolds(setting: string): readonly string[] | undefined {
  const [word, ...members] = setting.split(/[\s,]+/).filter((each) => each !== '')
  return word === 'folds' && members.length > 0 ? members : undefined
}

/** What a ready view draws. */
export interface ReadyShape<C> extends LineShape<C> {
  readonly state: C
  readonly waits: C
  readonly members: ReadyState
  /** The date a row was taken on, and how many days past it a row being worked is stalled. */
  readonly stalls: { readonly column: C; readonly days: number } | undefined
  /** The link whose rows, in these members, `start_here` counts what is under rather than listing it (D-700). */
  readonly folds: { readonly column: C; readonly members: readonly string[] } | undefined
}

/**
 * The ready view a format draws, or nothing: it needs an enum that says which
 * members are ready and which are done, and a link into its own rows to wait
 * through. Members the enum does not have are left out, and a setting left with
 * none is no setting — so an enum whose members changed under a view falls back
 * to no view rather than to a list of rows nothing can be in.
 */
export function readyOf<C extends LinkViewColumn>(
  format: ViewFormat<C>,
  settings: ReadonlyMap<string, string>,
): ReadyShape<C> | undefined {
  let found: { state: C; members: ReadyState } | undefined
  for (const column of format.columns) {
    if (column.type !== 'enum' || found !== undefined) continue
    const written = readReadyState(settings.get(column.name) ?? '')
    if (written === undefined) continue
    const values = column.values ?? []
    const members = {
      ready: written.ready.filter((each) => values.includes(each)),
      done: written.done.filter((each) => values.includes(each)),
    }
    if (members.ready.length > 0 && members.done.length > 0) found = { state: column, members }
  }
  if (found === undefined) return undefined
  const own = format.columns.filter((column) => isLink(column.type) && column.target === format.name)
  const waits = own.find((column) => settings.get(column.name) === 'waits') ?? own[0]
  if (waits === undefined) return undefined
  const line = lineShapeOf(format.columns, settings, [found.state, waits])
  const dated = format.columns.find((column) => column.type === 'date' && readStalls(settings.get(column.name) ?? '') !== undefined)
  const days = dated === undefined ? undefined : readStalls(settings.get(dated.name) ?? '')
  const stalls = dated === undefined || days === undefined ? undefined : { column: dated, days }
  const folding = format.columns.find(
    (column) => isLink(column.type) && column.target !== format.name && readFolds(settings.get(column.name) ?? '') !== undefined,
  )
  const folds = folding === undefined ? undefined : { column: folding, members: readFolds(settings.get(folding.name) ?? '') ?? [] }
  // A folding link is on the line as `line` would put it, in the declaration's order.
  const lines =
    folding === undefined || folding === line.name || line.lines.includes(folding)
      ? line.lines
      : format.columns.filter((column) => column === folding || line.lines.includes(column))
  return { ...line, lines, state: found.state, waits, members: found.members, stalls, folds }
}

/** Whole days from one ISO date to another, or nothing when either is not one. */
function daysBetween(from: string, to: string): number | undefined {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(a) || Number.isNaN(b) ? undefined : Math.round((b - a) / 86_400_000)
}

/**
 * The rows being worked — in a member neither ready nor done — whose date is
 * more than `days` before `today`, or missing, in name order (M51 F4). A row
 * with no date is stalled: nobody can say it is not, and the date is the only
 * thing that would.
 */
export function stalledRows<R>(
  rows: readonly R[],
  members: ReadyState,
  days: number,
  today: string,
  stateOf: (row: R) => string | undefined,
  dateOf: (row: R) => string | undefined,
  nameOf: (row: R) => string,
): readonly R[] {
  return rows
    .filter((row) => {
      const state = stateOf(row)
      if (state === undefined || members.ready.includes(state) || members.done.includes(state)) return false
      const date = dateOf(row)
      const since = date === undefined ? undefined : daysBetween(date, today)
      return since === undefined || since > days
    })
    .sort((a, b) => byName(nameOf(a), nameOf(b)))
}

/** A row the ready rows fold under that nothing of theirs holds open, and those rows. */
interface Closing<P, R> {
  readonly parent: P
  readonly rows: readonly R[]
}

/**
 * **What is ready to close** (M61 U1): the rows a ready view's rows fold
 * under — a roadmap's milestones — that are not done themselves, have at least
 * one row folded under them, and every one of those in a done member. A row
 * with nothing under it is still being planned, never ready (the maintainer,
 * 2026-11-15). In the parents' order. It says nothing holds a row open; closing
 * it stays the owner's word.
 */
export function closingRows<P, R>(
  parents: readonly P[],
  rows: readonly R[],
  done: readonly string[],
  idOf: (parent: P) => string,
  closed: (parent: P) => boolean,
  under: (row: R) => readonly string[],
  stateOf: (row: R) => string | undefined,
): readonly Closing<P, R>[] {
  const folded = new Map<string, R[]>()
  for (const row of rows) {
    for (const id of under(row)) folded.set(id, [...(folded.get(id) ?? []), row])
  }
  return parents.flatMap((parent): Closing<P, R>[] => {
    if (closed(parent)) return []
    const mine = folded.get(idOf(parent)) ?? []
    if (mine.length === 0) return []
    return mine.every((row) => done.includes(stateOf(row) ?? '')) ? [{ parent, rows: mine }] : []
  })
}

/** A row that would be ready but for the rows it waits on that are still open. */
interface Held<R> {
  readonly row: R
  /** The rows holding it up, by id, in the order its link names them. */
  readonly by: readonly string[]
}

/**
 * The rows in a ready member split into those that wait on nothing open and
 * those held, each in name order. **A row naming itself holds itself up** — it
 * cannot be written (`selfLinks`), and one that was, by hand, is shown held by
 * itself rather than read as ready.
 */
export function readyRows<R>(
  rows: readonly R[],
  members: ReadyState,
  idOf: (row: R) => string,
  stateOf: (row: R) => string | undefined,
  waitsOn: (row: R) => readonly string[],
  nameOf: (row: R) => string,
): { readonly ready: readonly R[]; readonly held: readonly Held<R>[] } {
  const byId = new Map(rows.map((row) => [idOf(row), row]))
  const open = (id: string): boolean => {
    const row = byId.get(id)
    if (row === undefined) return true
    const state = stateOf(row)
    return state === undefined || !members.done.includes(state)
  }
  const ready: R[] = []
  const held: Held<R>[] = []
  const candidates = rows
    .filter((row) => {
      const state = stateOf(row)
      return state !== undefined && members.ready.includes(state)
    })
    .sort((a, b) => byName(nameOf(a), nameOf(b)))
  for (const row of candidates) {
    const by = waitsOn(row).filter(open)
    if (by.length === 0) ready.push(row)
    else held.push({ row, by })
  }
  return { ready, held }
}

/**
 * **Where a conversation starts** — M27 U5, D-303.
 *
 * A `start` view is one question a pack wants answered first about one of its
 * formats, and `start_here` answers every one a document declares in a call.
 * Kept like the other views, and three words:
 *
 * - `is <member>` — on an enum: only rows at that member (`state: is open`);
 *   on a boolean, `is true` or `is false` (`is_confirmed: is false`, M36 U06) —
 *   an empty boolean is neither, so a row nobody answered is not counted as no.
 * - `latest <count>` — on a date, a month or a number: that many rows, the
 *   latest first.
 * - `line` — a column shown on a row's line.
 *
 * It is a question and not a query: a filter of one member and a count, over
 * one format, and nothing to join — the plugin's rule (D-095) is that there is
 * no general query, and this is not one by construction.
 */
type StartSetting =
  | { readonly kind: 'is'; readonly member: string }
  | { readonly kind: 'latest'; readonly count: number }

/** The most rows a `latest` asks for — a start-here answer is read whole, every session. */
const LATEST_MAX = 50

export function readStartSetting(setting: string): StartSetting | undefined {
  const [word, value, ...rest] = setting.trim().split(/\s+/)
  if (rest.length > 0 || value === undefined) return undefined
  if (word === 'is') return { kind: 'is', member: value }
  if (word === 'latest' && /^\d+$/.test(value)) {
    const count = Number(value)
    return count >= 1 && count <= LATEST_MAX ? { kind: 'latest', count } : undefined
  }
  return undefined
}

const ORDERED: ReadonlySet<string> = new Set(['date', 'month', 'integer', 'real', 'decimal', 'percent', 'time'])

/** What a start view asks of its format. */
export interface StartShape<C> extends LineShape<C> {
  /** Enum columns and the member each must be at. */
  readonly is: readonly { readonly column: C; readonly member: string }[]
  /** The column the latest rows are counted by, and how many. */
  readonly latest: { readonly column: C; readonly count: number } | undefined
}

/**
 * The start view a format declares, or nothing when it declares none. An `is`
 * naming a member its enum has not got, or a `latest` on a column that has no
 * order, is left out rather than trusted — a question about a member nobody can
 * be in would answer *none* and mean nothing.
 */
export function startOf<C extends BoardColumn>(
  columns: readonly C[],
  settings: ReadonlyMap<string, string>,
): StartShape<C> | undefined {
  if (settings.size === 0) return undefined
  const is: { column: C; member: string }[] = []
  let latest: { column: C; count: number } | undefined
  for (const column of columns) {
    const setting = readStartSetting(settings.get(column.name) ?? '')
    if (setting?.kind === 'is' && isMemberOf(column, setting.member)) {
      is.push({ column, member: setting.member })
    }
    if (setting?.kind === 'latest' && ORDERED.has(column.type) && latest === undefined) {
      latest = { column, count: setting.count }
    }
  }
  const asked = [...is.map((each) => each.column), ...(latest === undefined ? [] : [latest.column])]
  const line = lineShapeOf(columns, settings, asked)
  if (asked.length === 0 && line.lines.length === 0) return undefined
  return { ...line, is, latest }
}

/** Whether `is <member>` asks something of this column: a member its enum has, or `true`/`false` of a boolean. */
export function isMemberOf(column: BoardColumn, member: string): boolean {
  if (column.type === 'boolean') return member === 'true' || member === 'false'
  return column.type === 'enum' && (column.values ?? []).includes(member)
}

/** One question a document's views answer first: what it asks, and the call that lists it whole. */
export interface StartQuestion {
  readonly format: string
  readonly kind: 'ready' | 'start'
  /** What the answer is, in a line: `state is open`, `the 5 latest by date`. */
  readonly what: string
  /** The `format_rows` call that lists the same rows whole, or nothing when only `start_here` can. */
  readonly call: string | undefined
}

/**
 * The questions a set of formats and their views asks, **ready views first**
 * (what to do next is the question a session opens with), then every start view
 * in the order of the formats' names. What `start_here` answers and what
 * `CLAUDE.md`'s *Ask the document* table is written from — one list, so the
 * table cannot say a thing the tool does not do.
 */
export function startQuestions<C extends LinkViewColumn, F extends ViewFormat<C>>(
  formats: readonly F[],
  ready: SettingsOf,
  start: SettingsOf,
): readonly StartQuestion[] {
  const sorted = [...formats].sort((a, b) => byName(a.name, b.name))
  const readies = sorted.flatMap((format): StartQuestion[] => {
    const shape = readyOf(format, ready(format.name))
    if (shape === undefined) return []
    return [
      {
        format: format.name,
        kind: 'ready',
        what:
          `${shape.state.name} is ${shape.members.ready.join(' or ')}, and nothing in ${shape.waits.name} ` +
          `is still open (open is anything but ${shape.members.done.join(' or ')})` +
          (shape.folds === undefined
            ? ''
            : `; under a ${shape.folds.column.name} that is ${shape.folds.members.join(' or ')}, one count line each`),
        call: undefined,
      },
    ]
  })
  const starts = sorted.flatMap((format): StartQuestion[] => {
    const shape = startOf(format.columns, start(format.name))
    if (shape === undefined) return []
    const latest = shape.latest
    const what = [
      ...(latest === undefined ? [] : [`the ${String(latest.count)} latest by ${latest.column.name}`]),
      ...shape.is.map((each) => `${each.column.name} is ${each.member}`),
    ].join(', ')
    const match =
      shape.is.length === 0
        ? ''
        : ` match:{${shape.is.map((each) => `${each.column.name}:${each.member}`).join(', ')}}`
    const order =
      latest === undefined ? '' : ` order:${latest.column.name} descending:true limit:${String(latest.count)}`
    return [
      {
        format: format.name,
        kind: 'start',
        what: what === '' ? 'every row' : what,
        call: `format_rows ${format.name}${match}${order}`,
      },
    ]
  })
  return [...readies, ...starts]
}

/**
 * **The one unit a quantity column is shown in** when it is shown *in one
 * unit* (D-402): the unit the column declares, if it does; otherwise the unit
 * most of its rows are in, the first seen on a tie — so a column measured in
 * hours reads in hours, and the odd row in minutes is converted to them.
 */
export function oneUnitOf(declared: string | undefined, units: readonly string[]): string | undefined {
  if (declared !== undefined && declared !== '') return declared
  const counts = new Map<string, number>()
  for (const unit of units) {
    if (unit !== '') counts.set(unit, (counts.get(unit) ?? 0) + 1)
  }
  let best: string | undefined
  let most = 0
  for (const [unit, count] of counts) {
    if (count > most) {
      best = unit
      most = count
    }
  }
  return best
}
