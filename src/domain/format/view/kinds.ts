/**
 * **How a format's columns are shown** (D-289) — presentation, so never the
 * declaration. Widths are `format_column_view`'s; a view's per-column settings
 * are `format_view_column`'s (D-294).
 */

import { readAgendaDone } from './agenda.ts'
import { isBoardPart } from './board.ts'
import { readEntrySetting } from './entry.ts'
import { isPagePart } from './links.ts'
import { readListSetting } from './list.ts'
import { readFolds, readReadyState, readStalls, readStartSetting } from './ready.ts'
import { isRoadmapPart } from './roadmap.ts'

/** One column's width on a format's sheet, in CSS pixels. */
export interface ColumnWidth {
  readonly format: string
  readonly column: string
  readonly width: number
}

/** The bounds `049_column_view` checks, so a drag can never be refused by SQLite. */
const NARROWEST = 48
const WIDEST = 1200

/** A dragged width as one the table will take: whole pixels, inside the bounds. */
export function boundedWidth(width: number): number {
  if (!Number.isFinite(width)) return NARROWEST
  return Math.min(WIDEST, Math.max(NARROWEST, Math.round(width)))
}

/**
 * **Where a bubble sits on the connections canvas**. A `FORMAT` place is one
 * bubble; a `PACK` place is the one a pack's formats fold into until opened
 * (D-269). A format with no place goes where the rank layout puts it.
 */
export interface GraphPlace {
  readonly kind: 'FORMAT' | 'PACK'
  readonly name: string
  readonly x: number
  readonly y: number
}

/** The bounds `050_graph_place` checks: far enough to arrange anything, finite. */
const FARTHEST = 100_000

/** A dragged coordinate as one the table will take: a whole pixel, inside the bounds. */
export function boundedCoordinate(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(FARTHEST, Math.max(-FARTHEST, Math.round(value)))
}

/**
 * **The views a format has, beside the sheet** (D-294). Each keeps a setting per
 * column (`format_view_column`), so a new kind is a word here and a reading of
 * its settings, not a table. An entry's shape is the format's — no free blocks —
 * and its order is the view's (D-296, D-402).
 */
const VIEW_KINDS = ['entry', 'board', 'roadmap', 'page', 'ready', 'start', 'agenda', 'list'] as const

export type ViewKind = (typeof VIEW_KINDS)[number]

/** One column's setting in one view of one format: for an entry, how it is shown; for a board, its part. */
export interface ViewSetting {
  readonly format: string
  readonly view: ViewKind
  readonly column: string
  readonly setting: string
}

/** Whether a word names a view this build knows. */
export function isViewKind(word: string): word is ViewKind {
  return (VIEW_KINDS as readonly string[]).includes(word)
}

/**
 * Whether a setting is one this kind of view keeps — what a text document's
 * views part, and a pack's, is checked by. Each kind reads its own words.
 */
export function isViewSetting(view: ViewKind, setting: string): boolean {
  switch (view) {
    case 'entry':
      return readEntrySetting(setting) !== undefined
    case 'board':
      return isBoardPart(setting)
    case 'roadmap':
      return isRoadmapPart(setting)
    case 'page':
      return isPagePart(setting)
    case 'ready':
      return (
        setting === 'waits' ||
        setting === 'line' ||
        readReadyState(setting) !== undefined ||
        readStalls(setting) !== undefined ||
        readFolds(setting) !== undefined
      )
    case 'start':
      return setting === 'line' || readStartSetting(setting) !== undefined
    case 'agenda':
      return setting === 'date' || setting === 'line' || readAgendaDone(setting) !== undefined
    case 'list':
      return readListSetting(setting) !== undefined
  }
}

/**
 * **The word only one column of a view may hold**: a roadmap runs in
 * one `order`, a ready list waits through one link and reads one enum, and a
 * start view counts one `latest`, and an agenda reads one `date` and one `done`
 * (a board's `lanes` is `setBoardLanes`'s). Setting it on a column takes it off
 * the others, so what is drawn is what was last said. Nothing for a word
 * several columns may hold (`is`, `line`, `under`, `card`).
 */
export function soleWordOf(view: ViewKind, setting: string): string | undefined {
  const word = setting.trim().split(/\s+/)[0] ?? ''
  switch (view) {
    case 'roadmap':
      return word === 'order' ? word : undefined
    case 'ready':
      return word === 'waits' || word === 'ready' || word === 'stalls' || word === 'folds' ? word : undefined
    case 'start':
      return word === 'latest' ? word : undefined
    case 'agenda':
      return word === 'date' || word === 'done' ? word : undefined
    default:
      return undefined
  }
}

/** The longest word a view keeps for one column — `052_view_column`'s CHECK. */
export const SETTING_LONGEST = 32

/** The words each kind but the entry keeps, for a refusal that names them. */
export const VIEW_PARTS: Readonly<Record<Exclude<ViewKind, 'entry'>, readonly string[]>> = {
  board: ['lanes', 'card'],
  roadmap: ['order', 'line', 'under'],
  page: ['body', 'line'],
  ready: ['waits', 'line', 'ready <member> done <members>', 'stalls <days>', 'folds <members>'],
  start: ['is <member>', 'latest <count>', 'line'],
  agenda: ['date', 'done <members>', 'line'],
  list: ['group', 'line', 'due', 'done <members>'],
}
