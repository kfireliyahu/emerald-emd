/** A board: its columns, and the lanes a link or a member splits it into. Split from format/view.ts by job (M67 U9). */

import { nameColumnOf } from './links.ts'

/**
 * **A board** — M27 U3, D-301.
 *
 * One format's rows as cards in lanes, one lane per member of an enum column.
 * A kind of view like the entry page, kept the same way: per format, a setting
 * per column in `format_view_column`, beside the declaration and never in it.
 * Two words, and nothing else a board keeps:
 *
 * - `lanes` — the enum column the lanes are the members of. A format that
 *   names none is drawn by its first enum, so every format with an enum has a
 *   board whether anyone declared one or not.
 * - `card` — a column shown on each card under its name. **A card shows the
 *   format's name column and the columns that say `card`, and nothing else** —
 *   D-294's line between a view and a workspace: nothing on it a column did not
 *   put there.
 */
export type BoardPart = 'lanes' | 'card'

export function isBoardPart(word: string): word is BoardPart {
  return word === 'lanes' || word === 'card'
}

/** The part of a column a board needs: its name, its type and an enum's members. */
export interface BoardColumn {
  readonly name: string
  readonly type: string
  readonly values?: readonly string[] | undefined
}

/** What a board draws: the column its lanes are, the column a card is named by, and the rest of a card. */
export interface BoardShape<C extends BoardColumn> {
  readonly lanes: C
  readonly name: C | undefined
  readonly cards: readonly C[]
}

/**
 * The board a format draws, or nothing when it has no enum to lay lanes by.
 *
 * The column a setting names as `lanes` while it is still an enum, and the
 * first enum otherwise — so a column retyped under a board falls back rather
 * than drawing lanes of something that has no members, as `wayOf` does.
 */
export function boardOf<C extends BoardColumn>(
  columns: readonly C[],
  settings: ReadonlyMap<string, string>,
): BoardShape<C> | undefined {
  const enums = columns.filter((column) => column.type === 'enum')
  const named = enums.find((column) => settings.get(column.name) === 'lanes')
  const lanes = named ?? enums[0]
  if (lanes === undefined) return undefined
  const name = nameColumnOf(columns)
  return {
    lanes,
    name,
    cards: columns.filter(
      (column) => column !== lanes && column !== name && settings.get(column.name) === 'card',
    ),
  }
}

/** One lane: a member, or `undefined` for the rows that have none, and the rows in it. */
interface Lane<R> {
  readonly member: string | undefined
  readonly rows: readonly R[]
}

/**
 * The rows into lanes, **one per member in the order they are declared, empty
 * or not** — a lane with nothing in it is still somewhere a card can be moved
 * to. Rows with no value come last, in a lane of their own, and only when there
 * are some: an optional enum's empty is a state a row can be in, and not one a
 * card can be dragged into, because a drag says what a row *is*.
 */
export function lanesOf<R>(
  members: readonly string[],
  rows: readonly R[],
  memberOf: (row: R) => string | undefined,
): readonly Lane<R>[] {
  const lanes: Lane<R>[] = members.map((member) => ({
    member,
    rows: rows.filter((row) => memberOf(row) === member),
  }))
  const none = rows.filter((row) => {
    const member = memberOf(row)
    return member === undefined || !members.includes(member)
  })
  return none.length > 0 ? [...lanes, { member: undefined, rows: none }] : lanes
}
