/** What a view reads off a format's links: the columns in order, the link that names another format, the name column, a line's shape. Split from format/view.ts by job (M67 U9). */

import type { BoardColumn } from './board.ts'

/**
 * What a page kept, per column: `body` and `line`. **Retired by M35 U2**
 * (D-401): the page and the entry are one view, a body is the entry's
 * `markdown` and a line its `header`. The words are still read, so a document
 * that holds them opens; nothing draws them.
 */
type PagePart = 'body' | 'line'

export function isPagePart(word: string): word is PagePart {
  return word === 'body' || word === 'line'
}

/** The part of a column a link view needs: a board's, and where a link points. */
export interface LinkViewColumn extends BoardColumn {
  readonly target?: string | undefined
}

/** The part of a format a link view needs: its name and its columns. */
export interface ViewFormat<C extends LinkViewColumn> {
  readonly name: string
  readonly columns: readonly C[]
}

/** Settings of one view kind, by format name: column name to its word. */
export type SettingsOf = (format: string) => ReadonlyMap<string, string>

const NUMBERS: ReadonlySet<string> = new Set(['integer', 'real', 'decimal'])

/** The columns a roadmap may run in: its number columns, the first of them by default. */
export function orderColumns<C extends BoardColumn>(columns: readonly C[]): readonly C[] {
  return columns.filter((column) => NUMBERS.has(column.type))
}

export function isLink(type: string): boolean {
  return type === 'link' || type === 'links'
}

/** One link column of one format. */
interface LinkPath<F, C> {
  readonly format: F
  readonly column: C
}

/**
 * Every link column, in any format, that names rows of `target` — in the
 * document's order of formats and then of columns. A format's own link to
 * itself is among them (a decision's `supersedes`).
 */
export function linksNaming<C extends LinkViewColumn, F extends ViewFormat<C>>(
  formats: readonly F[],
  target: string,
): readonly LinkPath<F, C>[] {
  return formats.flatMap((format) =>
    format.columns
      .filter((column) => isLink(column.type) && column.target === target)
      .map((column) => ({ format, column })),
  )
}

/** How one format's rows are drawn as a line: its name, its state (its first enum), and its `line` columns. */
/**
 * **The column a row is called by**: the first text column, or — for a format
 * with none, a timesheet's day — its first date or month (M33 F7). A day worked
 * is known by the day, and a row named by its id in another format's *Links
 * here* is a row nobody can read.
 */
export function nameColumnOf<C extends BoardColumn>(columns: readonly C[]): C | undefined {
  return (
    columns.find((column) => column.type === 'text') ??
    columns.find((column) => column.type === 'date' || column.type === 'month')
  )
}

export interface LineShape<C> {
  readonly name: C | undefined
  readonly state: C | undefined
  readonly lines: readonly C[]
}

/**
 * A format's rows as lines. The state is the first enum, as a board's lanes
 * default to; the lines are the columns saying `line`, leaving out the name,
 * the state, and whatever the view already shows another way.
 */
export function lineShapeOf<C extends BoardColumn>(
  columns: readonly C[],
  settings: ReadonlyMap<string, string>,
  leaving: readonly C[] = [],
): LineShape<C> {
  const name = nameColumnOf(columns)
  const state = columns.find((column) => column.type === 'enum')
  return {
    name,
    state,
    lines: columns.filter(
      (column) =>
        column !== name && column !== state && !leaving.includes(column) && settings.get(column.name) === 'line',
    ),
  }
}
