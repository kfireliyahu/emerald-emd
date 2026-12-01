/** How a column may be shown — the show-as ways a type offers, their labels and hints, and what a worked-out column prints as. Split from format/view.ts by job (M67 U9). */

import type { CompiledDerived } from '../derived.ts'
import { columnsNamedBy } from '../identity.ts'

/**
 * **How one column is shown on the entry** — M35 U3, D-402, the approved
 * mockup's "Show as, per column type" (`docs/mockups/m35/entry.html`).
 *
 * Each type has a set of ways, **the first its default** and what the sheet's
 * cell already shows. A way is how the value is drawn, and editing follows from
 * it: a figure is typed where it stands, a bar or a ring opens its figure when
 * pressed, a slider drags, a chip or a menu opens the members, buttons and steps
 * are pressed, a link's name opens its row and a pencil beside it names another.
 *
 * Show as replaced M26 U6's inputs (D-294): `line`, `markdown`, `slider`,
 * `menu`, `buttons` and `chips` kept their words, `date` and `month` are their
 * types' defaults, and `field` and `search` — the figure and the name now —
 * are read as no choice (`RETIRED_WAYS`), so a page arranged before draws as
 * the default rather than refusing the document.
 *
 * Kept per format, beside the declaration (`format_view_column`, view `entry`).
 * **It never reaches the sheet's cells or a board's cards**: a sheet keeps one
 * figure per cell so a column reads down evenly (pick 4).
 */
export type ShowAs =
  | 'line'
  | 'markdown'
  | 'mono'
  | 'figure'
  | 'bar'
  | 'ring'
  | 'slider'
  | 'large'
  | 'written'
  | 'unit'
  | 'date'
  | 'relative'
  | 'both'
  | 'month'
  | 'datetime'
  | 'clock'
  | 'chip'
  | 'menu'
  | 'buttons'
  | 'steps'
  | 'chips'
  | 'tick'
  | 'word'
  | 'name'
  | 'card'
  | 'list'
  | 'cards'

/** What each way is called where somebody picks one. */
export const SHOW_AS_LABEL: Readonly<Record<ShowAs, string>> = {
  line: 'Line',
  markdown: 'Markdown',
  mono: 'Mono',
  figure: 'Figure',
  bar: 'Bar',
  ring: 'Ring',
  slider: 'Slider',
  large: 'Large figure',
  written: 'As written',
  unit: 'In one unit',
  date: 'Date',
  relative: 'Relative',
  both: 'Both',
  month: 'Month',
  datetime: 'Date and time',
  clock: 'Clock',
  chip: 'Chip',
  menu: 'Menu',
  buttons: 'Buttons',
  steps: 'Steps',
  chips: 'Chips',
  tick: 'Tick',
  word: 'Yes or No',
  name: 'Name',
  card: 'Card',
  list: 'List',
  cards: 'Cards',
}

/**
 * What a way means, said beside it in the list — the mockup's examples, and
 * only where the label alone does not say it.
 */
const SHOW_AS_HINT: Readonly<Partial<Record<ShowAs, string>>> = {
  line: 'one line',
  markdown: 'read as a note',
  mono: 'a code or a reference',
  bar: 'against the largest',
  slider: 'between its bounds',
  unit: 'converted',
  steps: 'the members as a path',
  card: 'its state and line',
}

/**
 * **A sentence as a screen says it** (M64 F20, D-632): the catalogue's key and
 * the parts it is filled with. The engine names the words and the screen says
 * them with `t(said.key, said.parts)`; a conversation keeps its English. The
 * key is a literal the catalogue holds — typed here as a string, so the engine
 * imports nothing from `src/i18n/`, and checked where `t` takes it.
 */
export interface Said<K extends string = string> {
  readonly key: K
  readonly parts?: Readonly<Record<string, string | number>>
}

/** The ways a hint is said beside. */
type HintedWay = 'line' | 'markdown' | 'mono' | 'bar' | 'slider' | 'unit' | 'steps' | 'card'

/** A way's label by its catalogue key — what a screen says; `SHOW_AS_LABEL` stays the English. */
export function showAsKey(way: ShowAs): `formats.showAs.label.${ShowAs}` {
  return `formats.showAs.label.${way}`
}

/** A way's hint by its catalogue key, where it has one (`SHOW_AS_HINT`'s). */
export function showAsHintKey(way: ShowAs): `formats.showAs.hint.${HintedWay}` | undefined {
  return Object.hasOwn(SHOW_AS_HINT, way) ? `formats.showAs.hint.${way as HintedWay}` : undefined
}

/**
 * The words M26 U6 kept that Show as retired: the figure was a `field` and the
 * name a `search`. Read as no choice — the type's default — and dropped on the
 * next write, so a document arranged before still opens.
 */
export const RETIRED_WAYS: ReadonlySet<string> = new Set(['field', 'search'])

/** The part of a column a way needs to know: its type and its bounds. */
export interface InputColumn {
  readonly type: string
  readonly minimum?: number | undefined
  readonly maximum?: number | undefined
}

/**
 * The ways a column may be shown, **the default first** — what the sheet's
 * cell already is, so a format nobody arranged draws as it always did. A
 * slider is offered only when both bounds are declared: it has nowhere to run
 * otherwise.
 */
export function waysFor(column: InputColumn): readonly ShowAs[] {
  const bounded = column.minimum !== undefined && column.maximum !== undefined
  switch (column.type) {
    case 'text':
      return ['line', 'markdown', 'mono']
    case 'integer':
    case 'real':
    case 'decimal':
      return bounded ? ['figure', 'bar', 'slider'] : ['figure', 'bar']
    case 'percent':
      return bounded ? ['figure', 'bar', 'ring', 'slider'] : ['figure', 'bar', 'ring']
    case 'money':
      return ['figure', 'large']
    case 'quantity':
      return ['written', 'unit', 'bar']
    case 'date':
      return ['date', 'relative', 'both']
    case 'month':
      return ['month', 'relative']
    case 'instant':
      return ['datetime', 'relative']
    // A time of day is typed, plainly — `9:30`, `21:00` — never spun (D-335).
    case 'time':
      return ['clock']
    case 'enum':
      return ['chip', 'menu', 'buttons', 'steps']
    // Several of a list, as chips (M34 U5, D-398): each a word of the list,
    // taken out by its ×, one more found from what is left.
    case 'enums':
      return ['chips']
    case 'boolean':
      return ['tick', 'word', 'buttons']
    case 'link':
      return ['name', 'card']
    // The members as chips, each found the way a link is (M27 U2, D-300).
    case 'links':
      return ['chips', 'list', 'cards']
    default:
      return ['line']
  }
}

/**
 * The way a column is shown: the one chosen, while its type still offers it,
 * and the default otherwise — so a column whose type changed under a choice,
 * or a word Show as no longer offers, falls back rather than drawing something
 * that no longer fits.
 */
export function wayOf(column: InputColumn, chosen: string | undefined): ShowAs {
  const offered = waysFor(column)
  const picked = offered.find((each) => each === chosen)
  return picked ?? offered[0] ?? 'line'
}

/** Whether a word is a way at all — what a text document's views part is checked by. */
export function isShowAs(word: string): word is ShowAs {
  return Object.hasOwn(SHOW_AS_LABEL, word)
}

/**
 * **What a worked-out column is shown as**: the ways of the type it works out
 * to (D-334), and never editable — money's for money, a percent's for a figure
 * made of percents alone, a figure's otherwise. It has no bounds, so it is never
 * offered a slider.
 */
export function workedOutType(kind: 'MONEY' | 'NUMBER' | 'DATE', percent: boolean): InputColumn {
  if (kind === 'MONEY') return { type: 'money' }
  if (kind === 'DATE') return { type: 'date' }
  return { type: percent ? 'percent' : 'real' }
}

/**
 * **Whether figures made of these columns read as a percent** — every column
 * named is one. A percent is weighed as its fraction (D-333), so a check or a
 * worked-out column over percents alone would otherwise print `0.55` where the
 * person wrote 55%. Anything mixed — a price times a rate — is not a percent
 * and prints as the figure it is.
 */
export function printsAsPercent(
  names: readonly string[],
  columns: readonly { readonly name: string; readonly type: string }[],
): boolean {
  return (
    names.length > 0 &&
    names.every((name) => columns.some((column) => column.name === name && column.type === 'percent'))
  )
}

/**
 * **Whether a worked-out figure is a percent** — a figure in no unit whose
 * every column is one (D-402). The entry view and the sheet print it as `55%`
 * rather than the fraction it is weighed as, and it is offered a percent's ways.
 */
export function isPercentWorkedOut(
  compiled: Pick<CompiledDerived, 'type' | 'expanded'>,
  columns: readonly { readonly name: string; readonly type: string }[],
): boolean {
  if (compiled.type.kind !== 'NUMBER' || compiled.type.unit !== undefined) return false
  return printsAsPercent(columnsNamedBy({ left: compiled.expanded, right: { kind: 'NUMBER', value: 0 } }), columns)
}
