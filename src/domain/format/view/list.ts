/** A list: its setting, its ticks, what is due and the groups it falls into. Split from format/view.ts by job (M67 U9). */

import { formatDayMonth, parseISODate } from '@/core/time.ts'
import type { BoardColumn } from './board.ts'
import { DAY_WORDS, dayCount } from './days.ts'
import { nameColumnOf } from './links.ts'
import { isMemberOf } from './ready.ts'
import type { Said } from './ways.ts'

/**
 * **The list** — M53 U4, D-519, from U1's approved mockup
 * (`docs/mockups/m53-u1/tasks.html`).
 *
 * Any format's rows as one line each: a tick, the name, and the line's
 * columns — grouped by one column, its ticked rows folded at each group's
 * foot. A view like the others, kept per column in `format_view_column`, and
 * three words a column may hold **together**, as the entry's do, because one
 * column can be both what the list groups by and on its line:
 *
 * - `group` — on an enum (a group per member), a link (a group per row it may
 *   name, in that format's order, then *No …*) or a date (Late, Today,
 *   Tomorrow, In the next 7 days, Later, No … date). None by default.
 * - `line` — a column after the name. Nobody choosing gives the default line:
 *   the first list of members, the first link and the first date (*tags,
 *   project, due*), a date always last because it is read right-aligned.
 * - `due` — on a date: the date a row is due by, one column's. **Nobody
 *   choosing gives no due** (M54 F2, D-532): only this column's dates say
 *   *late*, order the rows within a group, and name a date group's *Late*;
 *   every other date on the line is only its day. A card charge's date is when
 *   it happened, and the list took the first date for a due until F2.
 * - `done <members>` — last, as the agenda's: what ticks a row, an enum's
 *   members or `done true` on a boolean. **Nobody choosing gives no tick**
 *   (M53 F1, D-524, amending D-519's guess of the first enum's last member):
 *   a list ticks only where a person, a conversation or a pack's `views.md`
 *   said what done is, and is plain lines everywhere else.
 *
 * Ticking writes the first `done` member; unticking the member the row held
 * before, else the first that is not done (`tickValue`). Today is an argument.
 */
export interface ListSetting {
  readonly group: boolean
  readonly line: boolean
  /** The date a row is due by — one column's (M54 F2, D-532). */
  readonly due?: boolean | undefined
  readonly done?: readonly string[] | undefined
}

/** `group line due done finished dropped` into its words — or nothing, when it is not a list's setting. */
export function readListSetting(setting: string): ListSetting | undefined {
  const words = setting.split(/[\s,]+/).filter((each) => each !== '')
  if (words.length === 0) return undefined
  let group = false
  let line = false
  let due = false
  const said = (): ListSetting => (due ? { group, line, due } : { group, line })
  for (let at = 0; at < words.length; at++) {
    const word = words[at]
    if (word === 'done') {
      const members = [...new Set(words.slice(at + 1))]
      return members.length === 0 ? undefined : { ...said(), done: members }
    }
    if (word === 'group' && !group) group = true
    else if (word === 'line' && !line) line = true
    else if (word === 'due' && !due) due = true
    else return undefined
  }
  return said()
}

/** A list's setting as the table keeps it, or nothing when it holds no word. */
export function writeListSetting(setting: ListSetting): string | undefined {
  const words = [
    ...(setting.group ? ['group'] : []),
    ...(setting.line ? ['line'] : []),
    ...(setting.due === true ? ['due'] : []),
    ...(setting.done !== undefined && setting.done.length > 0 ? ['done', ...setting.done] : []),
  ]
  return words.length === 0 ? undefined : words.join(' ')
}

/**
 * What another column keeps of its list setting when `next` is said on one:
 * `group`, `due` and `done` are one column's each, so saying one takes it off
 * the column that held it, leaving that column's other words.
 */
export function listSettingKept(was: ListSetting, next: ListSetting): ListSetting {
  return {
    group: was.group && !next.group,
    line: was.line,
    ...(was.due === true && next.due !== true ? { due: true } : {}),
    ...(next.done === undefined && was.done !== undefined ? { done: was.done } : {}),
  }
}

/** Whether a list may group by this column: an enum, one link, or a date. */
export function listGroupable(column: BoardColumn): boolean {
  return column.type === 'enum' || column.type === 'link' || column.type === 'date'
}

/** What a list draws of a format. */
export interface ListShape<C> {
  readonly name: C | undefined
  /** The column the groups come from, or nothing for one list. */
  readonly group: C | undefined
  /** What ticks a row, as a setting said it — or nothing, and there is no tick (D-524). */
  readonly done: { readonly column: C; readonly members: readonly string[] } | undefined
  /** The line's columns, as chosen or by default — the group's among them. */
  readonly lines: readonly C[]
  /** Whether a setting chose the line rather than the default. */
  readonly lineChosen: boolean
  /** The line as drawn: without the column the rows are grouped by, a date last. */
  readonly shown: readonly C[]
  /**
   * The date a row is due by, as a setting said it — or nothing (M54 F2,
   * D-532): only its dates say late, and rows are in its order within a group.
   */
  readonly due: C | undefined
}

/** The list a format draws. Every format has one; a word its column cannot hold is left out, as the other views leave theirs. */
export function listOf<C extends BoardColumn>(columns: readonly C[], settings: ReadonlyMap<string, string>): ListShape<C> {
  const name = nameColumnOf(columns)
  const read = (column: C): ListSetting | undefined => readListSetting(settings.get(column.name) ?? '')
  const group = columns.find((column) => read(column)?.group === true && listGroupable(column))
  let done: { column: C; members: readonly string[] } | undefined
  for (const column of columns) {
    const members = read(column)?.done
    if (members === undefined || done !== undefined) continue
    const kept = members.filter((member) => isMemberOf(column, member))
    if (kept.length > 0 && (column.type !== 'boolean' || kept.length === 1)) done = { column, members: kept }
  }
  const chosen = columns.filter((column) => column !== name && read(column)?.line === true)
  const fallback = [
    columns.find((column) => column.type === 'enums'),
    columns.find((column) => column.type === 'link'),
    columns.find((column) => column.type === 'date'),
  ].filter((column): column is C => column !== undefined && column !== name && column !== done?.column)
  const picked = chosen.length > 0 ? chosen : fallback
  const isDate = (column: C): boolean => column.type === 'date'
  const lines = [...picked.filter((column) => !isDate(column)), ...picked.filter(isDate)]
  return {
    name,
    group,
    done,
    lines,
    lineChosen: chosen.length > 0,
    shown: lines.filter((column) => column !== group),
    due: columns.find((column) => isDate(column) && read(column)?.due === true),
  }
}

/** Whether a row holding this value is ticked. */
export function isTicked(done: { readonly members: readonly string[] } | undefined, value: string | undefined): boolean {
  return done !== undefined && value !== undefined && done.members.includes(value)
}

/**
 * **What a tick writes** (the mockup's (d)): the first done member, or `true`;
 * and an untick the member the row held before the tick, else the first member
 * that is not done — or `false` on a boolean.
 */
export function tickValue(
  done: { readonly column: BoardColumn; readonly members: readonly string[] },
  ticking: boolean,
  before?: string,
): string {
  if (ticking) return done.members[0] ?? 'true'
  if (done.column.type === 'boolean') return 'false'
  const values = done.column.values ?? []
  if (before !== undefined && values.includes(before) && !done.members.includes(before)) return before
  return values.find((each) => !done.members.includes(each)) ?? values[0] ?? ''
}

/** A column's member as a person reads it: `in_progress` as *in progress*, a boolean's `true` as *yes*. */
function memberWords(column: BoardColumn, member: string): string {
  if (column.type === 'boolean') return member === 'true' ? 'yes' : 'no'
  return member.replace(/_/g, ' ')
}

/**
 * **What a tick says it sets** — M53 F1, D-524: the list's header (*Ticking
 * marks state done*), and a circle's hover and accessible name — *Mark done*
 * on an open row, *Undo: back to open* on a ticked one, naming the member an
 * untick writes (`tickValue`, from what the row held when it is known).
 */
export function tickWords(
  done: { readonly column: BoardColumn; readonly members: readonly string[] },
  before?: string,
): { readonly header: string; readonly mark: string; readonly undo: string } {
  const column = done.column.name.replace(/_/g, ' ')
  const on = memberWords(done.column, tickValue(done, true))
  const back = memberWords(done.column, tickValue(done, false, before))
  return done.column.type === 'boolean'
    ? { header: `Ticking marks ${column} ${on}`, mark: `Mark ${column} ${on}`, undo: `Undo: back to ${column} ${back}` }
    : { header: `Ticking marks ${column} ${on}`, mark: `Mark ${on}`, undo: `Undo: back to ${back}` }
}

/** The keys `tickSaid` says a tick with. */
type TickKey = `formats.tick.${'header' | 'headerYes' | 'headerNo' | 'mark' | 'markYes' | 'markNo' | 'undo' | 'undoYes' | 'undoNo'}`

/**
 * `tickWords` as a screen says it (M64 F20): the same three sentences, by key —
 * a boolean's *yes* and *no* are the catalogue's words, an enum's member the
 * document's, in `{on}`.
 */
export function tickSaid(
  done: { readonly column: BoardColumn; readonly members: readonly string[] },
  before?: string,
): { readonly header: Said<TickKey>; readonly mark: Said<TickKey>; readonly undo: Said<TickKey> } {
  const column = done.column.name.replace(/_/g, ' ')
  const on = tickValue(done, true)
  const back = tickValue(done, false, before)
  if (done.column.type === 'boolean') {
    return {
      header: { key: on === 'true' ? 'formats.tick.headerYes' : 'formats.tick.headerNo', parts: { column } },
      mark: { key: on === 'true' ? 'formats.tick.markYes' : 'formats.tick.markNo', parts: { column } },
      undo: { key: back === 'true' ? 'formats.tick.undoYes' : 'formats.tick.undoNo', parts: { column } },
    }
  }
  return {
    header: { key: 'formats.tick.header', parts: { column, on: memberWords(done.column, on) } },
    mark: { key: 'formats.tick.mark', parts: { on: memberWords(done.column, on) } },
    undo: { key: 'formats.tick.undo', parts: { on: memberWords(done.column, back) } },
  }
}

/** Where a date falls against today, as the list groups by a date. */
type DueBucket = 'late' | 'today' | 'tomorrow' | 'week' | 'later' | 'none'

/** The bucket a date is in — `none` for no date, or text that is not one. */
export function dueBucket(date: string | undefined, today: string): DueBucket {
  const then = date === undefined ? undefined : dayCount(date)
  const now = dayCount(today)
  if (then === undefined || now === undefined) return 'none'
  const days = then - now
  return days < 0 ? 'late' : days === 0 ? 'today' : days === 1 ? 'tomorrow' : days < 7 ? 'week' : 'later'
}

/** The day so many days after this one, as ISO — or nothing when it is not a date. */
function dayAfter(date: string, days: number): string | undefined {
  const count = dayCount(date)
  return count === undefined ? undefined : new Date((count + days) * 86_400_000).toISOString().slice(0, 10)
}

/**
 * **A due as the list reads it** (the mockup's (b)): `today`, `tomorrow`,
 * `Sat, in 2 days` within a week, then `5 Nov` (with the year when it is not
 * this one). An open row before today is late — `yesterday`, `3 days late` —
 * the one thing on the line drawn in colour; a ticked one is only its date.
 */
export function dueText(
  date: string,
  today: string,
  ticked: boolean,
): { readonly text: string; readonly late: boolean } | undefined {
  const then = dayCount(date)
  const now = dayCount(today)
  const day = parseISODate(date)
  const year = parseISODate(today)?.year
  if (then === undefined || now === undefined || day === undefined) return undefined
  const days = then - now
  const short = day.year === year ? formatDayMonth(day) : `${formatDayMonth(day)} ${String(day.year)}`
  if (days < 0) {
    return ticked ? { text: short, late: false } : { text: days === -1 ? 'yesterday' : `${String(-days)} days late`, late: true }
  }
  if (days === 0) return { text: 'today', late: false }
  if (days === 1) return { text: 'tomorrow', late: false }
  if (days < 7) return { text: `${DAY_WORDS[(((then + 4) % 7) + 7) % 7] ?? ''}, in ${String(days)} days`, late: false }
  return { text: short, late: false }
}

/** The keys `dueSaid` says a due with. */
export type DueKey = `views.due.${'today' | 'tomorrow' | 'yesterday' | 'late' | 'soon' | 'date' | 'dateYear'}`

/**
 * **A due as a screen says it** (M64 F18, D-632; M64 F37): `dueText`'s words
 * by key, with the count — the screen fills the weekday, the date and the year
 * from the day in its own words. `dueText` keeps the English a conversation
 * reads; the list's date cell carries both.
 */
export function dueSaid(
  date: string,
  today: string,
  ticked: boolean,
): { readonly said: Said<DueKey>; readonly late: boolean } | undefined {
  const then = dayCount(date)
  const now = dayCount(today)
  const day = parseISODate(date)
  const year = parseISODate(today)?.year
  if (then === undefined || now === undefined || day === undefined) return undefined
  const days = then - now
  const short: Said<DueKey> = { key: day.year === year ? 'views.due.date' : 'views.due.dateYear' }
  if (days < 0) {
    if (ticked) return { said: short, late: false }
    return { said: days === -1 ? { key: 'views.due.yesterday' } : { key: 'views.due.late', parts: { count: -days } }, late: true }
  }
  if (days === 0) return { said: { key: 'views.due.today' }, late: false }
  if (days === 1) return { said: { key: 'views.due.tomorrow' }, late: false }
  if (days < 7) return { said: { key: 'views.due.soon', parts: { count: days } }, late: false }
  return { said: short, late: false }
}

/** One group of a list: its head, its rows, and the values a row added in it takes. */
export interface ListGroup<R> {
  readonly key: string
  /** The head's words; empty for the one group of a list not grouped. */
  readonly name: string
  /** An enum's member, for the head's dot. */
  readonly member?: string | undefined
  readonly rows: readonly R[]
  /**
   * What a row added here holds — the member, the link's row, the day — or
   * nothing when the group is not one value (Late, In the next 7 days, Later),
   * and so has no quick add.
   */
  readonly implies: Readonly<Record<string, string>> | undefined
  /** The group of ticked rows, last, when the list is grouped by what ticks a row. */
  readonly ticked: boolean
}

const DATE_GROUPS: readonly { readonly bucket: DueBucket; readonly name: string; readonly days?: number }[] = [
  { bucket: 'late', name: 'Late' },
  { bucket: 'today', name: 'Today', days: 0 },
  { bucket: 'tomorrow', name: 'Tomorrow', days: 1 },
  { bucket: 'week', name: 'In the next 7 days' },
  { bucket: 'later', name: 'Later' },
]

/**
 * The rows into the list's groups (the mockup's (c)). An enum's members in
 * their order — the done ones last when they are what ticks a row — then the
 * rows with none, when there are some; a link's rows in `targets`' order, then
 * *No …*; a date's buckets, a bucket that is not one value left out while it
 * holds nothing. Ungrouped, one group holding every row.
 */
export function listGroups<C extends BoardColumn, R>(
  shape: ListShape<C>,
  rows: readonly R[],
  valueOf: (row: R, column: C) => string | undefined,
  today: string,
  targets: readonly { readonly id: string; readonly name: string }[] = [],
): readonly ListGroup<R>[] {
  const column = shape.group
  if (column === undefined) return [{ key: 'all', name: '', rows, implies: {}, ticked: false }]
  const label = column.name.replace(/_/g, ' ')
  const of = (row: R): string | undefined => {
    const value = valueOf(row, column)
    return value === undefined || value === '' ? undefined : value
  }
  if (column.type === 'date') {
    // *Late* only of the date a row is due by; any other date's past is only before today (M54 F2, D-532).
    const due = shape.due === column
    const groups: ListGroup<R>[] = DATE_GROUPS.map((each) => {
      const day = each.days === undefined ? undefined : dayAfter(today, each.days)
      return {
        key: `date:${each.bucket}`,
        name: each.bucket === 'late' && !due ? 'Before today' : each.name,
        rows: rows.filter((row) => dueBucket(of(row), today) === each.bucket),
        implies: day === undefined ? undefined : { [column.name]: day },
        ticked: false,
      }
    })
    groups.push({
      key: 'date:none',
      name: /date$/i.test(label) ? `No ${label}` : `No ${label} date`,
      rows: rows.filter((row) => dueBucket(of(row), today) === 'none'),
      implies: {},
      ticked: false,
    })
    return groups.filter((group) => group.rows.length > 0 || group.implies !== undefined)
  }
  if (column.type === 'link') {
    const known = new Set(targets.map((each) => each.id))
    return [
      ...targets.map((target) => ({
        key: `link:${target.id}`,
        name: target.name,
        rows: rows.filter((row) => of(row) === target.id),
        implies: { [column.name]: target.id },
        ticked: false,
      })),
      {
        key: 'link:',
        name: `No ${label}`,
        rows: rows.filter((row) => {
          const value = of(row)
          return value === undefined || !known.has(value)
        }),
        implies: {},
        ticked: false,
      },
    ]
  }
  const members = column.values ?? []
  const ticks = shape.done?.column === column ? shape.done.members : []
  const ordered = [...members.filter((each) => !ticks.includes(each)), ...members.filter((each) => ticks.includes(each))]
  const groups: ListGroup<R>[] = ordered.map((member) => ({
    key: `member:${member}`,
    name: member.replace(/_/g, ' '),
    member,
    rows: rows.filter((row) => of(row) === member),
    implies: { [column.name]: member },
    ticked: ticks.includes(member),
  }))
  const none = rows.filter((row) => {
    const value = of(row)
    return value === undefined || !members.includes(value)
  })
  if (none.length === 0) return groups
  const at = groups.findIndex((group) => group.ticked)
  const loose: ListGroup<R> = { key: 'member:', name: `No ${label}`, rows: none, implies: {}, ticked: false }
  return at === -1 ? [...groups, loose] : [...groups.slice(0, at), loose, ...groups.slice(at)]
}

/** Rows earliest due first, the undated after, each tie in the order it came — the list's order within a group. */
export function inDueOrder<R>(rows: readonly R[], dueOf: (row: R) => string | undefined): readonly R[] {
  const keyed = rows.map((row, at) => ({ row, at, day: dayCount(dueOf(row) ?? '') }))
  keyed.sort((a, b) => {
    if (a.day !== b.day) return a.day === undefined ? 1 : b.day === undefined ? -1 : a.day - b.day
    return a.at - b.at
  })
  return keyed.map((each) => each.row)
}
