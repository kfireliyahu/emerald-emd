/** An entry: how one row is laid out, labelled, defaulted and shown as a form. Split from format/view.ts by job (M67 U9). */

import { type InputColumn, isShowAs, RETIRED_WAYS, type ShowAs, waysFor } from './ways.ts'

/**
 * **What the entry view keeps for one column** — how it is shown, its place on
 * the page, whether it sits in the header line, or any of them (M26 F2, D-296;
 * M35 U2, D-401; M35 U3, D-402).
 *
 * One `setting` string, because the table keeps one per column and view:
 * `markdown`, `#2`, `header`, or `markdown #2`. A place is where the column
 * comes on the page counting from 1; a column with none comes after every
 * column that has one, in the declaration's order — so a column added after the
 * page was arranged lands at the foot rather than nowhere. `header` puts a
 * column in the line under the title beside the ones its type puts there
 * (`entryLayout`) — what a page's `line` said before the page and the entry
 * were one view.
 *
 * **`hidden` and `new`** (M53 U2, D-517): `hidden` keeps a column off this
 * entry view even when it holds a value — never the title nor a required
 * column, which are drawn whatever the setting says — and `new` marks a column
 * a new entry asks for beside the required ones (M53 U3 reads it). Both are the
 * view's, beside the order: the column stays in the format, the table and
 * every tool.
 */
export interface EntrySetting {
  readonly way?: ShowAs | undefined
  readonly place?: number | undefined
  readonly header?: boolean | undefined
  readonly hidden?: boolean | undefined
  readonly asked?: boolean | undefined
}

/** The word that puts a column in the entry's header line. */
const HEADER_WORD = 'header'

/** The word that keeps a column off the entry view (M53 U2). */
const HIDDEN_WORD = 'hidden'

/** The word that has a new entry ask for a column (M53 U2; read by U3). */
const ASKED_WORD = 'new'

/**
 * A setting back into its parts, or nothing when it is not one the entry view
 * keeps. A retired way (`field`, `search`) is read and kept as no choice.
 */
export function readEntrySetting(setting: string): EntrySetting | undefined {
  const words = setting.trim().split(/\s+/)
  let way: ShowAs | undefined
  let place: number | undefined
  let header: boolean | undefined
  let hidden: boolean | undefined
  let asked: boolean | undefined
  let retired = false
  for (const word of words) {
    const placed = /^#(\d{1,4})$/.exec(word)
    if (placed?.[1] !== undefined && place === undefined && Number(placed[1]) >= 1) {
      place = Number(placed[1])
    } else if (word === HEADER_WORD && header === undefined) {
      header = true
    } else if (word === HIDDEN_WORD && hidden === undefined) {
      hidden = true
    } else if (word === ASKED_WORD && asked === undefined) {
      asked = true
    } else if (isShowAs(word) && way === undefined && !retired) {
      way = word
    } else if (RETIRED_WAYS.has(word) && way === undefined && !retired) {
      retired = true
    } else {
      return undefined
    }
  }
  return way === undefined && place === undefined && header === undefined && hidden === undefined && asked === undefined && !retired
    ? undefined
    : { way, place, header, hidden, asked }
}

/** The parts as one setting, or nothing when there is nothing left to keep. */
export function writeEntrySetting(entry: EntrySetting): string | undefined {
  const words = [
    ...(entry.way === undefined ? [] : [entry.way]),
    ...(entry.place === undefined ? [] : [`#${String(entry.place)}`]),
    ...(entry.header === true ? [HEADER_WORD] : []),
    ...(entry.hidden === true ? [HIDDEN_WORD] : []),
    ...(entry.asked === true ? [ASKED_WORD] : []),
  ]
  return words.length === 0 ? undefined : words.join(' ')
}

/**
 * **A text reads as markdown** when nobody chose how to show it and any value
 * of it holds a line break, runs past a line (M35 U2, D-401), or carries inline
 * markdown — `**bold**`, a `[link](to)`, or a line that starts as a heading, a
 * list or a quote (M35 U3, D-402) — which is where raw `###` and `**` used to
 * show. **A code span is not markdown enough**: a backtick is how a title
 * quotes a name (`money`, `[text](file.md)`), and a title read as a note would
 * stop being the title. Single `*` and `_` are left out for the same reason
 * — a product and a snake_case name.
 */
const LONG_TEXT = 120

const INLINE_MARKDOWN = /\*\*[^*\s][^*]*\*\*|__[^_\s][^_]*__|\[[^\]\n]+\]\([^)\s]+\)|^(?:#{1,6}|[-*+]|>|\d+\.)\s/

export function readsAsMarkdown(values: readonly string[]): boolean {
  return values.some(
    (value) =>
      value.includes('\n') || value.length > LONG_TEXT || INLINE_MARKDOWN.test(value.replace(/`[^`\n]*`/g, '')),
  )
}

/**
 * The way a column is shown on the entry: the one chosen, while its type
 * offers it; markdown for a text that reads as it and nobody chose for; the
 * type's default otherwise.
 */
export function entryWayOf(column: InputColumn, chosen: string | undefined, markdown: boolean): ShowAs {
  const offered = waysFor(column)
  const picked = offered.find((each) => each === chosen)
  if (picked !== undefined) return picked
  return markdown && offered.includes('markdown') ? 'markdown' : (offered[0] ?? 'line')
}

/** The types the header line takes by themselves: a word, a day, a yes, one row named. */
const HEADER_TYPES: ReadonlySet<string> = new Set([
  'enum',
  'enums',
  'boolean',
  'date',
  'month',
  'time',
  'instant',
  'link',
])

/** The types drawn as figures in the entry's grid. */
const FIGURE_TYPES: ReadonlySet<string> = new Set(['integer', 'real', 'decimal', 'percent', 'money', 'quantity'])

/**
 * **One row's entry, in its parts** — M35 U2, D-401, the approved direction A.
 *
 * - `title` — the first text column drawn as a line, in the view's order (D-296).
 * - `header` — the line under it: every word, day, yes-or-no and single link,
 *   and any column the view says `header` of.
 * - `figures` — the number columns, as a grid, with the verdicts under them.
 * - `texts` — the rest of the text, each under its name.
 * - `links` — the columns naming several rows, in the column on the right
 *   above what names this row.
 *
 * Every column is in exactly one part, in the view's order.
 */
interface EntryLayout<C> {
  readonly title: C | undefined
  readonly header: readonly C[]
  readonly figures: readonly C[]
  readonly texts: readonly C[]
  readonly links: readonly C[]
}

export function entryLayout<C extends InputColumn & { readonly name: string }>(
  ordered: readonly C[],
  wayOfColumn: (column: C) => ShowAs,
  headers: ReadonlySet<string>,
): EntryLayout<C> {
  const title = ordered.find(
    (column) => column.type === 'text' && !headers.has(column.name) && wayOfColumn(column) === 'line',
  )
  const rest = ordered.filter((column) => column !== title)
  const inHeader = (column: C): boolean => headers.has(column.name) || HEADER_TYPES.has(column.type)
  return {
    title,
    header: rest.filter(inHeader),
    figures: rest.filter((column) => !inHeader(column) && FIGURE_TYPES.has(column.type)),
    texts: rest.filter(
      (column) => !inHeader(column) && !FIGURE_TYPES.has(column.type) && column.type !== 'links',
    ),
    links: rest.filter((column) => !inHeader(column) && column.type === 'links'),
  }
}

/**
 * The columns in the entry view's order: those with a place by it, then the
 * rest in the declaration's order. Ties — two columns given one place by a hand
 * edit — keep the declaration's order between them rather than refusing.
 */
export function entryOrder<T extends { readonly name: string }>(
  columns: readonly T[],
  places: ReadonlyMap<string, number>,
): readonly T[] {
  return columns
    .map((column, at) => ({ column, at, place: places.get(column.name) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.place - b.place || a.at - b.at)
    .map((each) => each.column)
}

/**
 * **A column's note as a person reads it** — M54 F2 (Words name the rule): a
 * note is written for a conversation too, and names members, columns and
 * tools in code — `in_progress`, `taken_by`. On a screen a name reads as its
 * words, *in progress*, *taken by*, and no code keeps its backticks.
 */
export function noteWords(note: string): string {
  return note.replace(/`([^`]+)`/g, (_whole, code: string) => (/^[A-Za-z0-9_]+$/.test(code) ? code.replace(/_/g, ' ') : code))
}

/**
 * **A column's label on the entry, as words** — M53 U3, D-518, U1's approved
 * mockup: `done_on` reads "done on", and a suffix naming the column's own unit
 * is dropped, so `estimate_h` (in h) reads "estimate" with its h on the value.
 * Only the label: the column keeps its name in the table and every tool.
 */
export function entryLabel(column: { readonly name: string; readonly unit?: string | undefined }): string {
  const { name, unit } = column
  const suffix = unit === undefined || unit === '' ? '' : `_${unit.toLowerCase()}`
  const bare = suffix !== '' && name.length > suffix.length && name.toLowerCase().endsWith(suffix)
    ? name.slice(0, -suffix.length)
    : name
  return bare.replace(/_/g, ' ')
}

/**
 * A word with the article a sentence on the screen puts before it: "a task",
 * "an ingredient" — **by the word's sound, not its first letter** (M55 U5,
 * D-545): "a unit", "a user", "a one-off", "an hour", "an honest guess".
 */
export function withArticle(word: string): string {
  return `${soundsLikeAVowel(word) ? 'an' : 'a'} ${word}`
}

/** Whether a word is said starting with a vowel sound — the English rule, with its usual exceptions. */
function soundsLikeAVowel(word: string): boolean {
  const said = word.trim().toLowerCase()
  // A silent h: hour, honest, honour, heir.
  if (/^(hour|honest|honou?r|heir)/.test(said)) return true
  // A "you" or a "w" sound under a vowel: unit, use, usual, utility, euro, one, once.
  if (/^(uni(?!n|mp|d)|use|usu|uti|ure|uro|eu|ewe|one(?!r)|once|uk\b|ufo)/.test(said)) return false
  return /^[aeiou]/.test(said)
}

/**
 * **What a new entry starts holding** — M53 U3, D-518 (U1's choice e): every
 * required enum that nothing implies, at its first member, so a new task is
 * `inbox` and a person need not open a menu to be allowed to Add. **A default
 * the view applies, never a value a model makes** (D-137): it is drawn in its
 * field from the start, and an entry given nothing else is still untouched.
 * `implied` names the columns something else already sets — U4's quick add,
 * from the group it is typed in. **Since M55 U2 the one defaults rule**
 * (D-536): `given` lays the address's exact values over a first member and
 * the format's default input view's defaults over both.
 */
export function entryDefaults(
  columns: readonly { readonly name: string; readonly type: string; readonly required: boolean; readonly values: readonly string[] }[],
  implied: ReadonlySet<string> = new Set(),
  given: EntryGiven = {},
): Readonly<Record<string, string>> {
  const defaults: Record<string, string> = {}
  for (const column of columns) {
    const first = column.values[0]
    if (column.type === 'enum' && column.required && first !== undefined && !implied.has(column.name)) {
      defaults[column.name] = first
    }
  }
  // The address's exact values over a first member, the input view's over both.
  for (const [key, value] of Object.entries({ ...given.address, ...given.input })) {
    if (implied.has(key) || implied.has(key.replace(/_(currency|unit)$/, ''))) continue
    defaults[key] = value
  }
  return defaults
}

/**
 * **What a new row is given before anybody types** — M55 U2, D-536, the one
 * defaults rule: the format's default input view's defaults (`inputDraft`),
 * then the address's exact values (`heldExactly`), then a required enum's
 * first member. Each is already a draft's strings, a date worked out.
 */
interface EntryGiven {
  readonly input?: Readonly<Record<string, string>>
  readonly address?: Readonly<Record<string, string>>
}

/**
 * **Every required column a new entry still lacks, each with its sentence** —
 * M55 U5, D-545: a refusal sits at its field and every problem is said at
 * once, so the form names each one rather than the first.
 */
export function entryNeedsEach(
  one: string,
  columns: readonly { readonly name: string; readonly unit?: string | undefined; readonly required: boolean }[],
  holds: (name: string) => boolean,
): readonly { readonly column: string; readonly reason: string }[] {
  const subject = withArticle(one.toLowerCase())
  const sentence = `${subject.charAt(0).toUpperCase()}${subject.slice(1)} needs`
  return columns
    .filter((column) => column.required && !holds(column.name))
    .map((column) => ({ column: column.name, reason: `${sentence} ${withArticle(entryLabel(column))}.` }))
}

/** What the entry draws of a layout, and what its foot offers — `entryShown`. */
interface EntryShown<C> {
  /** The line under the title — with the figures, when two or fewer sit in it. */
  readonly header: readonly C[]
  readonly figures: readonly C[]
  readonly texts: readonly C[]
  readonly links: readonly C[]
  /** The Empty line: every column not drawn and not hidden, in the view's order. */
  readonly empty: readonly C[]
  /** How many columns the view hides — "N hidden" — whether they hold a value or not. */
  readonly hidden: number
}

/**
 * **What an entry draws, and what it offers instead** — M53 U3, D-518, U1's
 * approved mockup (`docs/mockups/m53-u1/tasks.html`, its `entryBody`).
 *
 * A column is drawn when it holds a value, when it is required (and says it is
 * needed), when it was opened from the Empty line or is being typed in, and —
 * on a new entry — when the view asks for it (`asked`, U2's *New entry* tick).
 * A hidden column is not drawn even holding a value, unless "N hidden" was
 * pressed (`revealed`). Every other column is a name on the Empty line.
 *
 * **Two figures or fewer, with nothing claiming them as a grid** (`grid`: a
 * check under them, a worked-out figure beside them, or a way that needs the
 * room), sit in the line under the title rather than a part of their own — a
 * lone "3 h" no longer gets a section.
 */
export function entryShown<C extends { readonly name: string; readonly required: boolean }>(
  /** The columns in the view's order, which the Empty line keeps. */
  ordered: readonly C[],
  layout: EntryLayout<C>,
  ask: {
    readonly holds: (column: C) => boolean
    readonly hidden: (column: C) => boolean
    /** Opened from the Empty line, or being typed in: drawn until it is left empty. */
    readonly opened: ReadonlySet<string>
    /** On a new entry, the columns the view asks for; nothing on one that exists. */
    readonly asked: ReadonlySet<string> | undefined
    readonly revealed: boolean
    /** Whether the figures part is claimed as a grid, given the figures drawn. */
    readonly grid: (figures: readonly C[]) => boolean
  },
): EntryShown<C> {
  const drawn = (column: C): boolean =>
    ask.hidden(column)
      ? ask.revealed
      : ask.holds(column) ||
        column.required ||
        ask.opened.has(column.name) ||
        (ask.asked?.has(column.name) ?? false)
  const header = layout.header.filter(drawn)
  const figures = layout.figures.filter(drawn)
  const inLine = figures.length > 0 && figures.length <= 2 && !ask.grid(figures)
  const rest = ordered.filter((column) => column !== layout.title)
  return {
    // The line keeps the view's order: its own columns, then the figures.
    header: inLine ? [...header, ...figures] : header,
    figures: inLine ? [] : figures,
    texts: layout.texts.filter(drawn),
    links: layout.links.filter(drawn),
    empty: rest.filter((column) => !drawn(column) && !ask.hidden(column)),
    hidden: rest.filter(ask.hidden).length,
  }
}

/**
 * **A column moved within its part** (M53 U2): `part` is the names of one part
 * of the entry (`entryLayout`) in the view's order, and the column at `from` in
 * it goes to `to` in it. The part's columns keep the places in the whole order
 * they held between them, so the title and every other part stay where they
 * were — a text moved up never jumps above the title and becomes it.
 */
export function movedWithin(
  names: readonly string[],
  part: readonly string[],
  from: number,
  to: number,
): readonly string[] {
  const moved = movedTo(part, from, to)
  if (moved === part) return names
  const slots = new Set(part)
  let next = 0
  return names.map((name) => (slots.has(name) ? (moved[next++] ?? name) : name))
}

/** Names with the one at `from` moved to `to` — what a drag or a move button asks for. */
export function movedTo(names: readonly string[], from: number, to: number): readonly string[] {
  if (from === to || from < 0 || to < 0 || from >= names.length || to >= names.length) return names
  const next = [...names]
  const [taken] = next.splice(from, 1)
  if (taken === undefined) return names
  next.splice(to, 0, taken)
  return next
}
