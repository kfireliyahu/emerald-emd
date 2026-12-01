/**
 * A format's view settings, kept in the document beside the declaration and never in it
 * (D-289): presentation, not the domain. Written by the screens and by `arrange_views`
 * (D-403), since the person a conversation works for is looking at the page.
 */

import type { Database } from 'sql.js'

import { boundedCoordinate, boundedWidth, isViewKind, isViewSetting, soleWordOf, type ColumnWidth, type GraphPlace, type ViewKind, type ViewSetting } from '@/domain/format/view/kinds.ts'
import { isBlockKind, type DashboardBlock } from '@/domain/format/view/dashboard.ts'
import { isBoardPart, type BoardPart } from '@/domain/format/view/board.ts'
import { isSavedKind, SAVED_ADDRESS_LONGEST, savedAddress, savedNameRefusal, type SavedView } from '@/domain/format/view/saved.ts'
import { readEntrySetting, writeEntrySetting, type EntrySetting } from '@/domain/format/view/entry.ts'
import { listSettingKept, readListSetting, writeListSetting } from '@/domain/format/view/list.ts'
import { type ShowAs } from '@/domain/format/view/ways.ts'
import { inTransaction, query } from '../db/database.ts'

/** Column name to its width, for one format. A column never sized has none. */
export function columnWidths(db: Database, format: string): ReadonlyMap<string, number> {
  return new Map(
    query(db, 'SELECT column_name, width FROM format_column_view WHERE format_name = ?', [format])
      .flatMap((row) => {
        const column = row['column_name']
        const width = row['width']
        return typeof column === 'string' && typeof width === 'number' ? [[column, width] as const] : []
      }),
  )
}

/** Size one column, or — given nothing — let it fall back to its type's width. */
export function setColumnWidth(
  db: Database,
  format: string,
  column: string,
  width: number | undefined,
): void {
  if (width === undefined) {
    db.run('DELETE FROM format_column_view WHERE format_name = ? AND column_name = ?', [format, column])
    return
  }
  db.run(
    `INSERT INTO format_column_view (format_name, column_name, width) VALUES (?, ?, ?)
       ON CONFLICT (format_name, column_name) DO UPDATE SET width = excluded.width`,
    [format, column, boundedWidth(width)],
  )
}

/** Every width in the document, for the text to carry (D-246). */
export function listColumnWidths(db: Database): readonly ColumnWidth[] {
  return query(
    db,
    'SELECT format_name, column_name, width FROM format_column_view ORDER BY format_name, column_name',
  ).flatMap((row) => {
    const format = row['format_name']
    const column = row['column_name']
    const width = row['width']
    if (typeof format !== 'string' || typeof column !== 'string' || typeof width !== 'number') return []
    return [{ format, column, width }]
  })
}

/** The inside of `applyDocument`: a text document's widths, after its formats. */
export function restoreColumnWidths(db: Database, widths: readonly ColumnWidth[]): void {
  if (widths.length === 0) return
  inTransaction(db, () => {
    for (const each of widths) setColumnWidth(db, each.format, each.column, each.width)
  })
}

/** Called by `deleteFormat`, for `forgetSeeds`'s reason. */
export function forgetColumnWidths(db: Database, format: string): void {
  db.run('DELETE FROM format_column_view WHERE format_name = ?', [format])
}

/**
 * Where the bubbles sit on the connections canvas (D-291) — written by the screen alone: a
 * conversation draws no canvas, and `parity.test.ts` holds that refusal.
 */
export function graphPlaces(db: Database): readonly GraphPlace[] {
  return query(db, 'SELECT kind, name, x, y FROM format_graph_place ORDER BY kind, name').flatMap(
    (row) => {
      const kind = row['kind']
      const name = row['name']
      const x = row['x']
      const y = row['y']
      if (kind !== 'FORMAT' && kind !== 'PACK') return []
      if (typeof name !== 'string' || typeof x !== 'number' || typeof y !== 'number') return []
      return [{ kind, name, x, y }]
    },
  )
}

/** Put bubbles where a drag left them — several, since moving a pack's folded group moves its placed members. */
export function setGraphPlaces(db: Database, places: readonly GraphPlace[]): void {
  if (places.length === 0) return
  inTransaction(db, () => {
    for (const place of places) {
      db.run(
        `INSERT INTO format_graph_place (kind, name, x, y) VALUES (?, ?, ?, ?)
           ON CONFLICT (kind, name) DO UPDATE SET x = excluded.x, y = excluded.y`,
        [place.kind, place.name, boundedCoordinate(place.x), boundedCoordinate(place.y)],
      )
    }
  })
}

/** Forget every place, so the canvas draws by rank again. */
export function clearGraphPlaces(db: Database): void {
  db.run('DELETE FROM format_graph_place')
}

/** The inside of `applyDocument`: a text document's places, after its formats. */
export function restoreGraphPlaces(db: Database, places: readonly GraphPlace[]): void {
  setGraphPlaces(db, places)
}

/** Called by `deleteFormat`, for `forgetSeeds`'s reason. */
export function forgetGraphPlace(db: Database, format: string): void {
  db.run("DELETE FROM format_graph_place WHERE kind = 'FORMAT' AND name = ?", [format])
}

/**
 * How each column is shown on the entry (D-294, D-402): column name — a worked-out one's too —
 * to its way. A column never given one draws with its type's default.
 */
export function entryInputs(db: Database, format: string): ReadonlyMap<string, ShowAs> {
  return new Map(
    [...entrySettings(db, format)].flatMap(([column, entry]) =>
      entry.way === undefined ? [] : [[column, entry.way] as const],
    ),
  )
}

/**
 * Where each column comes on the entry page (D-296), counting from 1. An unarranged page has
 * none and runs in declaration order (`entryOrder`).
 */
export function entryPlaces(db: Database, format: string): ReadonlyMap<string, number> {
  return new Map(
    [...entrySettings(db, format)].flatMap(([column, entry]) =>
      entry.place === undefined ? [] : [[column, entry.place] as const],
    ),
  )
}

/**
 * Which columns sit in the entry's header line beyond those their type puts there (D-401).
 * Written by a pack's views, a text document and `arrange_views`; no screen sets it.
 */
export function entryHeaders(db: Database, format: string): ReadonlySet<string> {
  return new Set(
    [...entrySettings(db, format)].flatMap(([column, entry]) => (entry.header === true ? [column] : [])),
  )
}

/** Show a column one way on the entry, or — given nothing — its type's default back. */
export function setEntryInput(
  db: Database,
  format: string,
  column: string,
  way: ShowAs | undefined,
): void {
  const kept = entrySettings(db, format).get(column)
  writeEntry(db, format, column, { ...kept, way })
}

/** Put a column in the entry's header line, or take it out (D-403). */
export function setEntryHeader(db: Database, format: string, column: string, header: boolean): void {
  const kept = entrySettings(db, format).get(column)
  writeEntry(db, format, column, { ...kept, header: header ? true : undefined })
}

/**
 * Which columns the entry keeps off the page (D-517). Still in the format, the table and every
 * tool; the title and required columns are drawn regardless.
 */
export function entryHidden(db: Database, format: string): ReadonlySet<string> {
  return new Set(
    [...entrySettings(db, format)].flatMap(([column, entry]) => (entry.hidden === true ? [column] : [])),
  )
}

/** Keep a column off the entry view, or show it again. */
export function setEntryHidden(db: Database, format: string, column: string, hidden: boolean): void {
  const kept = entrySettings(db, format).get(column)
  writeEntry(db, format, column, { ...kept, hidden: hidden ? true : undefined })
}

/** Which columns a new entry asks for beside the required ones — the Fields list's *New entry* tick (D-517). */
export function entryAsked(db: Database, format: string): ReadonlySet<string> {
  return new Set(
    [...entrySettings(db, format)].flatMap(([column, entry]) => (entry.asked === true ? [column] : [])),
  )
}

/** Have a new entry ask for a column, or not. */
export function setEntryAsked(db: Database, format: string, column: string, asked: boolean): void {
  const kept = entrySettings(db, format).get(column)
  writeEntry(db, format, column, { ...kept, asked: asked ? true : undefined })
}

/**
 * Put the entry page's columns in this order (every column, after a drag), or back in the
 * declaration's given nothing. A column's way stays with it.
 */
export function setEntryOrder(db: Database, format: string, columns: readonly string[] | undefined): void {
  inTransaction(db, () => {
    const settings = entrySettings(db, format)
    for (const [column, entry] of settings) {
      writeEntry(db, format, column, { ...entry, place: undefined })
    }
    if (columns === undefined) return
    columns.forEach((column, at) => {
      writeEntry(db, format, column, { ...settings.get(column), place: at + 1 })
    })
  })
}

/** Every column's entry setting for one format, read into its parts. */
function entrySettings(db: Database, format: string): ReadonlyMap<string, EntrySetting> {
  return new Map(
    query(
      db,
      "SELECT column_name, setting FROM format_view_column WHERE format_name = ? AND view = 'entry'",
      [format],
    ).flatMap((row) => {
      const column = row['column_name']
      const setting = row['setting']
      if (typeof column !== 'string' || typeof setting !== 'string') return []
      const entry = readEntrySetting(setting)
      return entry === undefined ? [] : [[column, entry] as const]
    }),
  )
}

/** One column's entry setting, written whole — or its row gone when nothing is left in it. */
function writeEntry(db: Database, format: string, column: string, entry: EntrySetting): void {
  const setting = writeEntrySetting(entry)
  if (setting === undefined) {
    db.run(
      "DELETE FROM format_view_column WHERE format_name = ? AND view = 'entry' AND column_name = ?",
      [format, column],
    )
    return
  }
  db.run(
    `INSERT INTO format_view_column (format_name, view, column_name, setting) VALUES (?, 'entry', ?, ?)
       ON CONFLICT (format_name, view, column_name) DO UPDATE SET setting = excluded.setting`,
    [format, column, setting],
  )
}

/**
 * What a format's board keeps (D-301): column name to `lanes` or `card`. An undeclared board
 * keeps nothing and draws by its first enum (`boardOf`).
 */
export function boardSettings(db: Database, format: string): ReadonlyMap<string, BoardPart> {
  return new Map(
    query(
      db,
      "SELECT column_name, setting FROM format_view_column WHERE format_name = ? AND view = 'board'",
      [format],
    ).flatMap((row) => {
      const column = row['column_name']
      const setting = row['setting']
      if (typeof column !== 'string' || typeof setting !== 'string' || !isBoardPart(setting)) return []
      return [[column, setting] as const]
    }),
  )
}

/** Lay a board by this enum column, or by its first enum again given nothing. Card columns are kept. */
export function setBoardLanes(db: Database, format: string, column: string | undefined): void {
  inTransaction(db, () => {
    db.run(
      "DELETE FROM format_view_column WHERE format_name = ? AND view = 'board' AND setting = 'lanes'",
      [format],
    )
    if (column === undefined) return
    db.run(
      `INSERT INTO format_view_column (format_name, view, column_name, setting) VALUES (?, 'board', ?, 'lanes')
         ON CONFLICT (format_name, view, column_name) DO UPDATE SET setting = excluded.setting`,
      [format, column],
    )
  })
}

/**
 * What one view of one format keeps, column name to its word (D-302). A word the kind does
 * not keep is skipped, not trusted.
 */
export function viewSettings(db: Database, format: string, view: ViewKind): ReadonlyMap<string, string> {
  return new Map(
    query(
      db,
      'SELECT column_name, setting FROM format_view_column WHERE format_name = ? AND view = ?',
      [format, view],
    ).flatMap((row) => {
      const column = row['column_name']
      const setting = row['setting']
      if (typeof column !== 'string' || typeof setting !== 'string' || !isViewSetting(view, setting)) return []
      return [[column, setting] as const]
    }),
  )
}

/** The kinds whose settings are a word per column that `setViewSetting` writes as it is. */
export type WordView = 'roadmap' | 'ready' | 'start' | 'agenda'

/**
 * Set or clear one column's word in a roadmap, ready list or start view — what a pack's
 * `views.md` writes, so a conversation's document gets the same views. A word only one column
 * may hold (`soleWordOf`) is taken off the others first. The caller has checked the word
 * against the column; `isViewSetting` only says the kind keeps it.
 */
export function setViewSetting(
  db: Database,
  format: string,
  view: WordView,
  column: string,
  setting: string | undefined,
): void {
  inTransaction(db, () => {
    const sole = setting === undefined ? undefined : soleWordOf(view, setting)
    if (sole !== undefined) {
      for (const [other, word] of viewSettings(db, format, view)) {
        if (other !== column && soleWordOf(view, word) === sole) {
          db.run('DELETE FROM format_view_column WHERE format_name = ? AND view = ? AND column_name = ?', [format, view, other])
        }
      }
    }
    if (setting === undefined) {
      db.run('DELETE FROM format_view_column WHERE format_name = ? AND view = ? AND column_name = ?', [format, view, column])
      return
    }
    db.run(
      `INSERT INTO format_view_column (format_name, view, column_name, setting) VALUES (?, ?, ?, ?)
         ON CONFLICT (format_name, view, column_name) DO UPDATE SET setting = excluded.setting`,
      [format, view, column, setting],
    )
  })
}

/** Run a roadmap in this number column, or its first number again given nothing; `line` is kept. */
export function setRoadmapOrder(db: Database, format: string, column: string | undefined): void {
  if (column !== undefined) {
    setViewSetting(db, format, 'roadmap', column, 'order')
    return
  }
  db.run("DELETE FROM format_view_column WHERE format_name = ? AND view = 'roadmap' AND setting = 'order'", [format])
}

/** Put a format on the agenda by this date column, or its first date given nothing (D-473); `done` and `line` kept. */
export function setAgendaDate(db: Database, format: string, column: string | undefined): void {
  if (column !== undefined) {
    setViewSetting(db, format, 'agenda', column, 'date')
    return
  }
  db.run("DELETE FROM format_view_column WHERE format_name = ? AND view = 'agenda' AND setting = 'date'", [format])
}

/**
 * Set or clear one column's words in a format's list (D-519) — the whole setting (`group line`,
 * `line due`, `line done done`), as `readListSetting` reads it. `group`, `due` and `done` are
 * one column's each, so setting one here takes it off any other column, leaving that column's
 * other words.
 */
export function setListSetting(db: Database, format: string, column: string, setting: string | undefined): void {
  const next = setting === undefined ? undefined : readListSetting(setting)
  inTransaction(db, () => {
    if (next !== undefined) {
      for (const [other, word] of viewSettings(db, format, 'list')) {
        const was = readListSetting(word)
        if (other === column || was === undefined) continue
        const written = writeListSetting(listSettingKept(was, next))
        if (written === word) continue
        if (written === undefined) {
          db.run("DELETE FROM format_view_column WHERE format_name = ? AND view = 'list' AND column_name = ?", [format, other])
        } else {
          db.run("UPDATE format_view_column SET setting = ? WHERE format_name = ? AND view = 'list' AND column_name = ?", [
            written,
            format,
            other,
          ])
        }
      }
    }
    const written = next === undefined ? undefined : writeListSetting(next)
    if (written === undefined) {
      db.run("DELETE FROM format_view_column WHERE format_name = ? AND view = 'list' AND column_name = ?", [format, column])
      return
    }
    db.run(
      `INSERT INTO format_view_column (format_name, view, column_name, setting) VALUES (?, 'list', ?, ?)
         ON CONFLICT (format_name, view, column_name) DO UPDATE SET setting = excluded.setting`,
      [format, column, written],
    )
  })
}

/** Every view's settings in the document, for the text to carry (D-246). */
export function listViewSettings(db: Database): readonly ViewSetting[] {
  return query(
    db,
    'SELECT format_name, view, column_name, setting FROM format_view_column ORDER BY format_name, view, column_name',
  ).flatMap((row) => {
    const format = row['format_name']
    const view = row['view']
    const column = row['column_name']
    const setting = row['setting']
    if (typeof format !== 'string' || typeof column !== 'string' || typeof setting !== 'string') return []
    if (typeof view !== 'string' || !isViewKind(view)) return []
    return [{ format, view, column, setting }]
  })
}

/** The inside of `applyDocument`: a text document's view settings, after its formats. */
export function restoreViewSettings(db: Database, settings: readonly ViewSetting[]): void {
  if (settings.length === 0) return
  inTransaction(db, () => {
    for (const each of settings) {
      db.run(
        `INSERT INTO format_view_column (format_name, view, column_name, setting) VALUES (?, ?, ?, ?)
           ON CONFLICT (format_name, view, column_name) DO UPDATE SET setting = excluded.setting`,
        [each.format, each.view, each.column, each.setting],
      )
    }
  })
}

/**
 * Write view settings as a pack declares them, or remove them (D-491) — what keeping a pack
 * again writes over an earlier build's word. The caller has already left out every place a
 * person chose.
 */
export function writeViewSettings(
  db: Database,
  settings: readonly (Omit<ViewSetting, 'setting'> & { readonly setting: string | undefined })[],
): void {
  if (settings.length === 0) return
  inTransaction(db, () => {
    for (const each of settings) {
      if (each.setting === undefined) {
        db.run('DELETE FROM format_view_column WHERE format_name = ? AND view = ? AND column_name = ?', [
          each.format,
          each.view,
          each.column,
        ])
        continue
      }
      restoreViewSettings(db, [{ ...each, setting: each.setting }])
    }
  })
}

/** Called by `deleteFormat`, for `forgetSeeds`'s reason. */
export function forgetViewSettings(db: Database, format: string): void {
  db.run('DELETE FROM format_view_column WHERE format_name = ?', [format])
}

/**
 * A format's saved views (D-514, D-520): filter, order, columns and kind under a name. In name
 * order, as the rail lists them and a text document writes them.
 */
export function savedViews(db: Database, format?: string): readonly SavedView[] {
  const rows =
    format === undefined
      ? query(db, 'SELECT format_name, name, kind, address, is_default FROM format_saved_view ORDER BY format_name, name')
      : query(db, 'SELECT format_name, name, kind, address, is_default FROM format_saved_view WHERE format_name = ? ORDER BY name', [format])
  return rows.flatMap((row) => {
    const owner = row['format_name']
    const name = row['name']
    const kind = row['kind']
    const address = row['address']
    if (typeof owner !== 'string' || typeof name !== 'string' || typeof kind !== 'string' || typeof address !== 'string') return []
    if (!isSavedKind(kind)) return []
    return [{ format: owner, name, kind, address, ...(row['is_default'] === 1 ? { isDefault: true } : {}) }]
  })
}

/**
 * A format's default input view (D-533, D-536), whose defaults every new row starts from — or
 * nothing, and a new row starts from the address and a first member.
 */
export function defaultInputView(db: Database, format: string): SavedView | undefined {
  return savedViews(db, format).find((each) => each.isDefault === true)
}

/** One saved view by its name, or nothing. Case is kept, as a column's is. */
export function savedView(db: Database, format: string, name: string): SavedView | undefined {
  return savedViews(db, format).find((each) => each.name === name)
}

/**
 * Save a view, or overwrite the one of that name. Throws a sentence on a name or kind a saved
 * view does not take — the gate behind `savedNameRefusal`, which screen and tool ask first.
 */
export function saveView(db: Database, view: SavedView): void {
  const refusal = savedNameRefusal(view.name)
  if (refusal !== undefined) throw new Error(refusal)
  if (!isSavedKind(view.kind)) throw new Error(`${String(view.kind)} is not a view a saved view opens.`)
  const address = savedAddress(view.address)
  if (address.length > SAVED_ADDRESS_LONGEST) throw new Error(`A saved view keeps at most ${String(SAVED_ADDRESS_LONGEST)} characters of address.`)
  const isDefault = view.isDefault === true
  if (isDefault && view.kind !== 'input') throw new Error('Only an input view is a format’s default.')
  // One default per format (066's index): marking this one takes the mark from the other.
  if (isDefault) db.run('UPDATE format_saved_view SET is_default = 0 WHERE format_name = ? AND name <> ?', [view.format, view.name])
  db.run(
    `INSERT INTO format_saved_view (format_name, name, kind, address, is_default) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (format_name, name) DO UPDATE SET kind = excluded.kind, address = excluded.address, is_default = excluded.is_default`,
    [view.format, view.name, view.kind, address, isDefault ? 1 : 0],
  )
}

/** Give a saved view another name; one already called that is refused, never written over. */
export function renameSavedView(db: Database, format: string, from: string, to: string): void {
  const refusal = savedNameRefusal(to)
  if (refusal !== undefined) throw new Error(refusal)
  if (from === to) return
  if (savedView(db, format, to) !== undefined) throw new Error(`${format} already has a view called ${to}.`)
  db.run('UPDATE format_saved_view SET name = ? WHERE format_name = ? AND name = ?', [to, format, from])
  // A dashboard's block points at it by name, and follows it.
  db.run("UPDATE format_dashboard_block SET name = ? WHERE kind = 'saved' AND format_name = ? AND name = ?", [to, format, from])
}

export function deleteSavedView(db: Database, format: string, name: string): void {
  db.run('DELETE FROM format_saved_view WHERE format_name = ? AND name = ?', [format, name])
  // Its blocks go with it: a dashboard holds views, and this one is gone.
  db.run("DELETE FROM format_dashboard_block WHERE kind = 'saved' AND format_name = ? AND name = ?", [format, name])
}

/** The inside of `applyDocument`: a text document's saved views, after its formats. */
export function restoreSavedViews(db: Database, views: readonly SavedView[]): void {
  if (views.length === 0) return
  inTransaction(db, () => {
    for (const each of views) saveView(db, each)
  })
}

/** Called by `deleteFormat`, for `forgetSeeds`'s reason. */
export function forgetSavedViews(db: Database, format: string): void {
  db.run('DELETE FROM format_saved_view WHERE format_name = ?', [format])
}

/** A dashboard's blocks in order (D-514, D-521): a format's when `dashboard` names it, the document's when `undefined`. */
export function dashboardBlocks(db: Database, dashboard: string | undefined): readonly DashboardBlock[] {
  const rows =
    dashboard === undefined
      ? query(db, 'SELECT * FROM format_dashboard_block WHERE dashboard IS NULL ORDER BY position, rowid')
      : query(db, 'SELECT * FROM format_dashboard_block WHERE dashboard = ? ORDER BY position, rowid', [dashboard])
  return rows.flatMap(blockOf)
}

/** Every dashboard's blocks — the document's first, then each format's by name, each in order. */
export function allDashboardBlocks(db: Database): readonly DashboardBlock[] {
  return query(db, "SELECT * FROM format_dashboard_block ORDER BY ifnull(dashboard, ''), position, rowid").flatMap(blockOf)
}

function blockOf(row: Readonly<Record<string, unknown>>): readonly DashboardBlock[] {
  const dashboard = row['dashboard']
  const format = row['format_name']
  const kind = row['kind']
  const name = row['name']
  const sum = row['sum']
  const address = row['address']
  const width = row['width']
  const height = row['height']
  if (typeof format !== 'string' || typeof kind !== 'string' || typeof name !== 'string' || !isBlockKind(kind)) return []
  return [
    {
      dashboard: typeof dashboard === 'string' ? dashboard : undefined,
      format,
      kind,
      name,
      ...(typeof sum === 'string' ? { sum } : {}),
      address: typeof address === 'string' ? address : '',
      // Its size (D-527); NULL is the size it had before there were sizes.
      ...(typeof width === 'number' ? { width } : {}),
      ...(typeof height === 'number' ? { height } : {}),
    },
  ]
}

/**
 * A dashboard's blocks, all of them, in this order — what adding, moving and removing write.
 * Two blocks of one name and format are refused by the index.
 */
export function setDashboardBlocks(db: Database, dashboard: string | undefined, blocks: readonly DashboardBlock[]): void {
  inTransaction(db, () => {
    if (dashboard === undefined) db.run('DELETE FROM format_dashboard_block WHERE dashboard IS NULL')
    else db.run('DELETE FROM format_dashboard_block WHERE dashboard = ?', [dashboard])
    blocks.forEach((block, position) => {
      if (dashboard !== undefined && block.format !== dashboard) {
        throw new Error(`${dashboard}’s dashboard holds ${dashboard}’s own views; ${block.name} reads ${block.format}.`)
      }
      db.run(
        'INSERT INTO format_dashboard_block (dashboard, position, format_name, kind, name, sum, address, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          dashboard ?? null,
          position,
          block.format,
          block.kind,
          block.name,
          block.kind === 'total' ? (block.sum ?? null) : null,
          block.kind === 'total' ? savedAddress(block.address) : '',
          block.width ?? null,
          block.height ?? null,
        ],
      )
    })
  })
}

/** The inside of `applyDocument`: a text document's dashboards, after its formats and saved views. */
export function restoreDashboardBlocks(db: Database, blocks: readonly DashboardBlock[]): void {
  if (blocks.length === 0) return
  const keys = [...new Set(blocks.map((each) => each.dashboard ?? ''))]
  for (const key of keys) {
    const dashboard = key === '' ? undefined : key
    setDashboardBlocks(db, dashboard, blocks.filter((each) => (each.dashboard ?? '') === key))
  }
}

/** Called by `deleteFormat`: its dashboard, and every block anywhere that reads it. */
export function forgetDashboardBlocks(db: Database, format: string): void {
  db.run('DELETE FROM format_dashboard_block WHERE dashboard = ? OR format_name = ?', [format, format])
}
