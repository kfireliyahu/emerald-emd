import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { toISODate } from '@/core/time.ts'
import { danglingLinks } from '@/data/repositories/formatJoinRepository.ts'
import { stageRows } from '@/data/repositories/formatBatchRepository.ts'
import { listDeclarations } from '@/data/repositories/formatRepository.ts'
import {
  deleteRows,
  describeTableError,
  insertRows,
  linkingSentences,
  readRow,
  repeatedValues,
  rowsLinkingTo,
  updateRow,
} from '@/data/repositories/formatRowRepository.ts'
import { withRules, type RuleSetPlan } from '@/data/repositories/formatRuleRepository.ts'
import {
  setBoardLanes,
  setListSetting,
  viewSettings,
  setColumnWidth,
  setEntryAsked,
  setEntryHidden,
  setEntryInput,
  setEntryOrder,
  saveView,
} from '@/data/repositories/formatViewRepository.ts'
import { INPUT_KIND, inputDraft, inputViewRefusals, type InputShape } from '@/domain/format/inputView.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import {
  brokenConstraints,
  currencyKeyOf,
  screenWords,
  unitKeyOf,
  type StoredRow,
} from '@/domain/format/row.ts'
import {
  draftOf,
  moveColumn,
  newColumn,
  originOf,
  type FormatDraft,
} from '@/domain/format/draft.ts'
import { blankDraft, offeredOf, type RowDraft } from '@/domain/format/rowDraft.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { rowWriteRefusalOnScreen } from '@/domain/format/owner.ts'
import { EntryView } from '@/ui/formats/EntryView.tsx'
import { LinkMakerContext, type LinkMaker } from '@/ui/formats/Field.tsx'
import { linkChoicesOf } from '@/ui/formats/linkTargets.ts'
import { RollupView } from '@/ui/formats/RollupView.tsx'
import { RowSheet } from '@/ui/formats/RowSheet.tsx'
import { inputDefaults, useSavedViews, useSaving } from '@/ui/formats/savedView.ts'
import {
  dashboardBack,
  entryBack,
  entryCame,
  entryPath,
  formatPath,
  NEW_ENTRY,
  readPath,
  savedViewPath,
  tablePath,
  inputPath,
} from '@/ui/nav.ts'
import { DashboardView } from '@/ui/formats/Dashboard.tsx'
import { BoardView } from '@/ui/formats/BoardView.tsx'
import { entryDefaults } from '@/domain/format/view/entry.ts'
import { readListSetting, writeListSetting, type ListGroup } from '@/domain/format/view/list.ts'
import { savedNameRefusal } from '@/domain/format/view/saved.ts'
import { choicesOf, InputView, type InputLine } from '@/ui/formats/InputView.tsx'
import { draftShape, inputViewName, keptSentence } from '@/ui/formats/inputForm.ts'
import { type ChartMaking, type ViewMaking } from '@/ui/formats/MakeBlock.tsx'
import { ListPage, quickAddWords, type QuickChoice } from '@/ui/formats/ListView.tsx'
import { groupKeyOf, listOrder, listPicture, quickAdd, quickFieldsOf, type ListLine, type ListPicture } from '@/ui/formats/listView.ts'
import { today } from '@/ui/today.ts'
import { DeletedNote, type DeleteRefusal } from '@/ui/formats/DeleteAtOnce.tsx'
import { useJustDeleted, type JustDeleted } from '@/ui/formats/justDeleted.ts'
import { useDates, useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { type ShapeFocus } from '@/ui/formats/ShapePanel.tsx'
import { inDraftOrder, sheetMark } from '@/ui/formats/shape.ts'
import { WhatLooksWrong } from '@/ui/formats/WhatLooksWrong.tsx'
import { AddsUpPlace } from '@/ui/formats/AddsUpPlace.tsx'
import { ReadOnly } from '@/ui/formats/readOnly.ts'
import { ColumnMenu, FilterBand, useAddressFilter } from '@/ui/formats/FilterBand.tsx'
import { isFiltered, type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { EntryList } from '@/ui/formats/EntryList.tsx'
import { heldIds, listColumns, listQuery } from '@/ui/formats/entryList.ts'
import { filterAddress, inputAddress, inputShapeOf } from '@/ui/formats/addressFilter.ts'
import { toggleEntryList, useEntryListHidden } from '@/ui/hooks/useEntryList.ts'
import { errorText } from '@/core/errorText.ts'
import { Centered } from '@/ui/components/Centered.tsx'
import { atItsField, foldedVerdicts, rowName, spoken } from '../formats/entryMeasures.ts'
import { EMPTY_FOOT, type FootState } from '../formats/foot.ts'
import {
  clockNow,
  type ImportedShape,
  rollupAsked,
  type Shaping,
  sortOf,
} from '../formats/sheetData.ts'
import { Format } from '@/domain/format/format.ts'
import { sheetDataOf, shapedOf } from '../formats/sheetData.ts'
import { entryEditingOf, judgeDraft } from '../formats/entryEditing.ts'
import { linkMakerOf } from '../formats/linkMaker.ts'
import { footOf } from '../formats/footWrites.ts'
import { sheetAnswer } from '../formats/sheetAnswer.ts'
import { FormatRowsHeader } from '../formats/FormatRowsHeader.tsx'
import { FormatRowsTabs } from '../formats/FormatRowsTabs.tsx'
import { FootRefusals } from '../formats/FootRefusals.tsx'
import { FormatRowsPanel } from '../formats/FormatRowsPanel.tsx'
import { useUndoKey } from '@/ui/hooks/useUndoKey.ts'

/**
 * **A format's rows, on the format's own screen** — M20 U1
 * ([D-227](../../../docs/09-decision-log.md)).
 *
 * This is the hole D-227 named, filled. M19 built an engine that could declare a
 * kind of thing and then print `31 columns · 0 rows` about it: a row was only
 * ever visible, and only ever writable, from a conversation, so every verdict
 * the engine computed arrived in the app as a tally on a list or not at all.
 * **A document app that cannot show its own rows is not one.**
 *
 * So a format's name is a place. It has a route, it is a child of `Formats` in
 * the rail, and the four things `record_format_rows`, `format_rows`,
 * `update_format_rows` and `delete_format_rows` have been able to do since M19
 * U2 are the four things on it.
 *
 * ## Every write goes through the engine's own coercion
 *
 * `coerceRow`, then `danglingLinks`, then `insertRows` or `updateRow` — the same
 * three the plugin runs, in the same order, with the same sentences printed
 * verbatim (D-217). **The form checks nothing of its own**, which is M20's
 * parity rule at the smallest scale it has: two implementations of *is this a
 * valid date* is how a screen and a tool come to hold different opinions about
 * one document.
 *
 * ## The verdicts are folded, not merely evaluated
 *
 * A row's proof is computed through `inputsWithAggregates`, so an identity that
 * names a total across a link says the same thing here as it does in the editor
 * and in a conversation. Evaluating without the fold would have been cheaper and
 * would have printed `unchecked` on this screen for a row that proves elsewhere
 * — a verifier reporting something other than what it checked, which is the law
 * this project keeps rediscovering (D-138).
 *
 * **That is a query per aggregate per row**, which is why the table is capped
 * and says so. A declared table has never been in `scale.test.ts`.
 *
 * ## A sheet, since M26 U2
 *
 * The entries are `RowSheet`: columns as wide as somebody dragged them (kept in
 * the document beside the declaration, D-289), empty rows at the foot to type
 * straight into, and a block pasted from a spreadsheet landing in the cells it
 * was pasted over. **A foot row and a paste are the batch `record_format_rows`
 * writes** — `stageRows`, whole or not at all — and a refusal stays on the cell
 * it names. Search reads every column as it is shown, and Ctrl+F finds it.
 *
 * ## And the format is changed here too, since M26 U3
 *
 * There is no declaration panel and no separate edit. A column's header opens
 * its name, type and checks beside the sheet (in the side panel since M64 U13); the `+` after the last header adds
 * one; the band under the toolbar, *What has to add up*, opens the identities
 * (M29 U1, D-331 — it was a small `=` icon). Each is `ShapePanel`, which says what
 * saving would do to the entries already here before anything is written, and
 * saves through the same `adoptFormat` a new format and the tools use — with a
 * rename passed as one, so a column keeps its values under its new name.
 *
 * ## And one entry is a page, since M26 U6
 *
 * `#/formats/:name/entry/:id` is the same screen showing one row as
 * `EntryView` — a view the format has, beside the sheet, which stays the
 * default (D-294). Every row has a button to it, and Add opens it for a row not
 * written yet (`entry/new`). It writes through the same `coerceRow` and the
 * same `insertRows` and `updateRow` the sheet does, which is why it is here and
 * not a screen of its own.
 *
 * `accent` marks the actions and colours no figure (D-125).
 */
export function FormatRows({
  board = false,
  list = false,
  dashboard = false,
  input = false,
}: { readonly board?: boolean; readonly list?: boolean; readonly dashboard?: boolean; readonly input?: boolean } = {}) {
  const { name, entry, view: inputName } = useParams<{ name: string; entry: string; view: string }>()
  const db = useDocumentStore((state) => state.db)
  const revision = useDocumentStore((state) => state.revision)
  const mutate = useDocumentStore((state) => state.mutate)
  const navigate = useNavigate()
  // Drawn where nothing is written — the MCP App's frame (M41 U2) — or not.
  const readOnly = useContext(ReadOnly)

  // What has been typed on an entry page and not written, by the entry it is for.
  const [typed, setTyped] = useState<{ readonly key: string; readonly draft: RowDraft } | undefined>()
  // **The filter is the address's** (M44 U6, U7): `?state=open&search=bidi`,
  // so back, a reload and a bookmark keep it, and the frame opens on it.
  // The sort rides there too (M42 F14): the table and an entry are two routes,
  // and this screen is drawn afresh between them.
  const { filter, address, set: setFilter, clear: clearFilter, columns, setColumns, order, setOrder } = useAddressFilter()
  const search = filter.search ?? ''
  const filtered = isFiltered(filter)
  // What the address holds, saved under a name from the FilterBand (M53 U5, D-520).
  const saving = useSaving(name, board ? 'board' : list ? 'list' : 'table')
  // The format's saved views, each a tab; the one the address is, current (M54 F2).
  const saved = useSavedViews(name)
  const savedHere = dashboard || input || entry !== undefined ? undefined : saving?.current
  // The rows, or one of the format's rollups by name (M25 E2, D-271).
  // A dashboard's rollup block opens its format on that rollup (M53 U7).
  const opening = useLocation().state as unknown
  const [view, setView] = useState<string | undefined>(() => rollupAsked(opening))
  // **A row deleted at once, with its Undo** (M64 U13, D-625): kept beyond this
  // route, since deleting the last entry a filter holds goes back to the table.
  const t = useT()
  const dates = useDates()
  const justDeleted = useJustDeleted((state) => state.deleted)
  const keepDeleted = useJustDeleted((state) => state.keep)
  const takeDeleted = useJustDeleted((state) => state.take)
  // A rule set's dry run, shown before it writes (M25 E4, D-273).
  const [applying, setApplying] = useState<RuleSetPlan | undefined>(undefined)
  // What is typed or pasted at the foot and not written yet (M26 U2).
  const [foot, setFoot] = useState<FootState>(EMPTY_FOOT)
  // The drafts a write last took. Enter writes a row and moves down, and the
  // move is a blur that asks again from the same render — so the second ask
  // sees the very array the first one wrote, and is not a second insert.
  const spent = useRef<readonly RowDraft[] | undefined>(undefined)

  // The format's shape, being changed beside the sheet (M26 U3), or nothing.
  const [shaping, setShaping] = useState<Shaping | undefined>(undefined)
  // What the last card moved on the board was refused with (M27 U3) — or the
  // last tick, or row added in place, on the list (M53 U4).
  const [moveRefusal, setMoveRefusal] = useState<string | undefined>(undefined)
  // A write the checks passed and the document still refused — said on the
  // page that asked for it, never swallowed (M29 F2, D-343).
  const [failure, setFailure] = useState<string | undefined>(undefined)
  // **A field left with a value the format refused** (M35 U2, D-401): which
  // field, and the sentence — said there, and nothing written.
  const [refused, setRefused] = useState<readonly { readonly column: string; readonly text: string }[] | undefined>()
  // When this entry was last written from here, as the bar says it.
  const [written, setWritten] = useState<string | undefined>(undefined)
  // A view or a chart being made from the format's + (M55 U3, D-535), saved without a block.
  const [making, setMaking] = useState<ViewMaking | ChartMaking | undefined>(undefined)
  useEffect(() => {
    setRefused(undefined)
    setWritten(undefined)
  }, [name, entry])

  // A different format is a different sheet: nothing typed at one foot follows,
  // and nothing half-changed about the last one either.
  useEffect(() => {
    setFoot(EMPTY_FOOT)
    setShaping(undefined)
    setMoveRefusal(undefined)
  }, [name, board, list])

  /**
   * **A declaration read in for a format this document already has** (M29 U1,
   * D-331) arrives as the change waiting beside its sheet, not written: the
   * walk used to be where it was read, and this panel is where a change to
   * one is read now. Taken once, and the history entry forgets it, so going
   * back does not open it a second time.
   */
  const location = useLocation()
  // **Which view an entry was opened from** (M53 U5, carried from U3): its
  // back link names that view and goes to it — `← List` from the list — and
  // every step between entries keeps it. Absent is the table. A dashboard's
  // row opens its entry with `← Dashboard` (M53 F5); a view opened from a
  // dashboard keeps that for its own band, and hands it to no entry.
  const came = entryCame(location.state)
  const along = came === undefined || (came.from === 'dashboard' && entry === undefined) ? {} : { state: came }
  // **A view opened from a dashboard's block** (M53 U7): its band says
  // `← Dashboard` and goes back there; a rollup's block opens its tab.
  const fromDashboard = dashboardBack(location.state)
  useEffect(() => {
    const rollup = rollupAsked(location.state)
    if (rollup !== undefined) setView(rollup)
  }, [location.key])
  useEffect(() => {
    const imported = (location.state as ImportedShape | null)?.imported
    if (imported === undefined || imported.name !== name) return
    const draft = draftOf(Format.of(imported))
    setShaping({ draft, focus: { kind: 'ADDS_UP' }, origin: originOf(draft) })
    navigate(location.pathname, { replace: true, state: null })
  }, [location.state, name])


  /**
   * **Undo puts the row back as it was** (M64 U13, D-625): its id and every
   * cell, written by the same `insertRows` a row is added by — so what linked
   * to it before links to it again. On its entry's page, the entry comes back.
   */
  const putBack = (deleted: JustDeleted): void => {
    takeDeleted(deleted)
    if (db === undefined || deleted.db !== db) return
    const format = listDeclarations(db).find((each) => each.name === deleted.format)
    if (format === undefined) return
    try {
      mutate((database) => {
        insertRows(database, format, [deleted.row.cells], [deleted.row.id])
      })
    } catch (error) {
      setFailure(describeTableError(format, error).reason)
      return
    }
    if (entry !== undefined) navigate(entryPath(format.name, deleted.row.id) + address, along)
  }
  // This format's, newest last: Undo puts back the newest, and the note counts the rest.
  const deletedHere = justDeleted.filter((each) => each.db === db && each.format === name)
  const undoHere = deletedHere[deletedHere.length - 1]
  // Ctrl+Z (Cmd+Z) undoes the delete, as it does everywhere — never inside a field, where it undoes typing.
  useUndoKey(undoHere === undefined ? undefined : () => putBack(undoHere))

  const data = useMemo(
    () => (db === undefined || name === undefined ? undefined : sheetDataOf(db, name, filter, order, board, list)),
    // `revision` is the dependency that matters: every mutation bumps it.
    [db, name, revision, filter, order, board, list],
  )

  /**
   * **The entry the route names** (M26 U6), as a draft (`entryEditingOf`): an
   * id this format has no row for is `MISSING`, and the page goes back to the sheet.
   */
  const editing = useMemo(
    () =>
      db === undefined || entry === undefined || data?.declaration === undefined
        ? undefined
        : entryEditingOf(db, data, entry, typed, filter, t, came),
    // `came` is made again each render; what it prefills is the dependency.
    [db, entry, data, typed, filter, t, came?.from === 'read' ? JSON.stringify(came.prefill) : ''],
  )

  /** The draft, coerced on every keystroke (`judgeDraft`): a refusal is useful while it is being caused. */
  const judgeEntry = (draft: RowDraft, fresh?: RowDraft) =>
    db === undefined || data?.declaration === undefined ? undefined : judgeDraft(db, data, editing, filter, draft, fresh)
  const judged = useMemo(
    () => (editing === undefined || editing === 'MISSING' ? undefined : judgeEntry(editing.draft)),
    [db, editing, data?.declaration, data?.formats, data?.units, revision],
  )

  /**
   * **The entry's list** (M37 U2b, D-475 2B): every row the pager walks — the
   * address's filter in the Table's order, uncapped — as the list draws them.
   * Read once per change of the rows, not of the entry: paging reads nothing.
   */
  const onEntry = entry !== undefined && entry !== NEW_ENTRY
  const listHidden = useEntryListHidden()
  // A new entry keeps the list beside it too (M53 U3), with its draft as a row.
  // **It is the list view, narrow** (M53 U4, D-519): the same groups and ticks.
  const pictured = useMemo(() => {
    if ((entry === undefined && !input) || db === undefined || data === undefined || data.declaration === undefined) return undefined
    return listPicture(
      db,
      data.declaration,
      data.declarations,
      data.query,
      viewSettings(db, data.declaration.name, 'list'),
      toISODate(today()),
    )
  }, [entry, input, db, data])
  const listed = useMemo(() => (pictured === undefined ? undefined : listOrder(pictured)), [pictured])

  /**
   * **An entry opened from outside the list's search lets the search go** —
   * the palette, *Links here*, the rail's folder — so the list always holds
   * the entry beside it and its foot never says *– of 20*. Asked on arriving
   * at an entry only: a search typed in the list that holds nothing stays.
   * A column held as well is kept when the entry is in it, and let go too
   * when it is not.
   */
  useEffect(() => {
    if (!onEntry || listed === undefined || entry === undefined || name === undefined) return
    if (db === undefined || data?.declaration === undefined || !isFiltered(filter)) return
    if (listed.some((row) => row.id === entry)) return
    const kept: RowFilter = filter.match === undefined ? {} : { match: filter.match }
    const query = listQuery(db, data.declaration, data.declarations, kept, sortOf(data.declaration, order), toISODate(today()))
    const holds = isFiltered(kept) && heldIds(db, data.declaration, query).includes(entry)
    navigate(entryPath(name, entry) + filterAddress(holds ? kept : {}, order === undefined ? {} : { order }), {
      replace: true,
      ...along,
    })
  }, [name, entry])

  /**
   * The changed shape, judged on every keystroke as a new format's is, and the
   * plan asked for only once it is a declaration the document would accept.
   */
  const shaped = useMemo(
    () =>
      db === undefined || shaping === undefined || data?.declaration === undefined
        ? undefined
        : shapedOf(db, shaping, data.declaration, data.declarations, data.units),
    [db, shaping, data?.declaration, data?.declarations, data?.units, revision],
  )

  if (db === undefined || data === undefined) {
    return <Centered width="prose">{t('formats.rows.noDocument')}</Centered>
  }

  // A hash naming a format this document has not got — a stale bookmark, or one
  // that was deleted from a conversation while the tab was open.
  if (data.declaration === undefined) {
    return <Navigate to="/formats" replace />
  }

  const declaration = data.declaration
  // A pack's format is read here and written only through the pack (M25 E5,
  // D-269): no add, no edit, no remove, and the sentence saying where instead.
  // A copy nothing is saved from is locked the same way (M41 U2), and says
  // so once, at the top of the frame, rather than here.
  // Said to a person: where, never which tool (M54 F2).
  const locked = rowWriteRefusalOnScreen(Format.of(declaration)) ?? readOnly
  /**
   * **Delete deletes, at once** (M64 U13, D-625, after D-617): the row is read
   * whole first, so its Undo can put it back, and the note says its name. A row
   * another entry links to is refused, as `delete_format_rows` refuses it (D-300),
   * and the refusal opens at the button that asked, naming what links to it.
   */
  const deleteNow = (id: string): DeleteRefusal | undefined => {
    const row = readRow(db, declaration, id)
    if (row === undefined) return undefined
    const called = rowName(declaration, row)
    const linking = rowsLinkingTo(db, declaration, [id], data.declarations.map((each) => Format.of(each)))
    const count = linking.reduce((sum, each) => sum + [...each.counts.values()].reduce((a, b) => a + b, 0), 0)
    if (count > 0) {
      return {
        say: <Phrase text={t(countKey('formats.deleted.kept', count), { count })} parts={{ name: <Bidi>{called}</Bidi> }} />,
        lines: linkingSentences(db, declaration, linking),
        why: t('formats.deleted.keptWhy'),
      }
    }
    try {
      mutate((database) => deleteRows(database, declaration, [id], data.declarations.map((each) => Format.of(each))))
    } catch (error) {
      return { say: describeTableError(declaration, error).reason }
    }
    keepDeleted({ db, format: declaration.name, name: called, row })
    return undefined
  }
  const deletedNote =
    undoHere === undefined ? undefined : (
      <DeletedNote name={undoHere.name} more={deletedHere.length - 1} onUndo={() => putBack(undoHere)} />
    )

  // **Add opens the format's default input view** where there is one — Add,
  // the list's + and quick add alike — and entry/new where there is none (M55 U3, D-533).
  const defaultInput = saved.find((each) => each.kind === INPUT_KIND && each.isDefault === true)
  const addPath =
    (defaultInput === undefined ? entryPath(declaration.name, NEW_ENTRY) : inputPath(declaration.name, defaultInput.name)) + address
  // **Quick add asks its fields** in its order (M55 U4, D-535); without one, the title alone.
  const quickAsked = defaultInput === undefined ? [] : inputShapeOf(defaultInput.address, declaration.name).fields
  // **A link field makes what is missing in place** (M55 U6, D-550).
  const targetOf = (name: string): FormatDeclaration | undefined => data.declarations.find((each) => each.name === name)
  const linkMaker: LinkMaker | undefined =
    locked !== undefined ? undefined : linkMakerOf(db, data.declarations, data.units, mutate)
  // A view named by a rollup the format no longer declares falls back to the rows.
  const shownRollup =
    !board && !dashboard && (declaration.rollups ?? []).some((each) => each.name === view) ? view : undefined
  // Every format with an enum has a board (M27 U3, D-301).
  const enums = declaration.columns.filter((each) => each.type === 'enum')
  const hasBoard = enums.length > 0

  // A board asked of a format with no enum — a stale bookmark, or one retyped.
  if (board && data.board === undefined) {
    return <Navigate to={formatPath(declaration.name)} replace />
  }

  /**
   * **A card moved to another lane** (M27 U3): one column of one row changed,
   * judged by what `update_format_rows` judges it by — the rules, the links,
   * the row's constraints and its unique columns, on the row as it would
   * stand — and written by the same `updateRow`.
   */
  const move = (row: StoredRow, column: string, member: string | number): boolean => {
    if (locked !== undefined) return false
    const before = readRow(db, declaration, row.id)
    if (before === undefined) return false
    const ruled = withRules(db, declaration, { [column]: member }, before.cells)
    const cells = ruled.cells
    const standing = { ...before.cells, ...cells }
    const refused = [
      ...ruled.refusals.map((each) => each.reason),
      ...danglingLinks(db, declaration, cells, data.formats),
      ...brokenConstraints(Format.of(declaration), standing),
      ...repeatedValues(db, declaration, [standing], [row.id]).map((each) => each.message),
    ]
    if (refused.length > 0) {
      setMoveRefusal(refused.join(' '))
      return false
    }
    setMoveRefusal(undefined)
    mutate((database) => {
      updateRow(database, declaration, row.id, cells)
    })
    return true
  }

  /**
   * **A tick on the list** (M53 U4, D-519): the column that ticks a row set to
   * what `tickValue` says — a move, as a card's is, through the same checks.
   */
  const tickLine = (picture: ListPicture, line: ListLine, value: string): void => {
    const done = picture.shape.done
    if (done === undefined) return
    move(line.row, done.column.name, done.column.type === 'boolean' ? (value === 'true' ? 1 : 0) : value)
  }

  /**
   * **A row added in place** (M53 U4, D-519): the title typed, the group's
   * value, the filter's exact values and a required enum's first member — the
   * batch `record_format_rows` writes, whole or not at all. A required column
   * nothing fills opens entry/new with what it has, rather than refusing.
   */
  const addLine = (
    picture: ListPicture,
    group: ListGroup<ListLine> | undefined,
    title: string,
    values?: Readonly<Record<string, string>>,
  ): boolean => {
    if (locked !== undefined) return false
    const asked = quickAdd(
      declaration,
      picture.shape,
      group?.implies ?? {},
      filter,
      toISODate(today()),
      picture.names,
      data.rows[data.rows.length - 1]?.row,
      data.currency,
      inputDefaults(db, declaration, toISODate(today())),
      quickAsked,
    )
    const named = picture.shape.name
    // With the view's fields (M55 U4), each typed value into its column; else the title.
    const draft = values !== undefined ? { ...asked.draft, ...values } : named === undefined ? asked.draft : { ...asked.draft, [named.name]: title }
    const missing =
      values === undefined
        ? asked.missing
        : declaration.columns.filter((column) => column.required && (draft[column.name] ?? '').trim() === '').map((column) => column.name)
    if (missing.length > 0 || (values === undefined && named === undefined)) {
      if (defaultInput !== undefined) {
        // What was typed rides along to the input view's first row.
        navigate(addPath, { state: { ...(list ? { from: 'list' } : (came ?? {})), prefill: draft } })
        return false
      }
      setTyped({ key: `${declaration.name}/${NEW_ENTRY}`, draft })
      navigate(entryPath(declaration.name, NEW_ENTRY) + address, list ? { state: { from: 'list' } } : along)
      return false
    }
    const batch = stageRows(db, declaration, [offeredOf(Format.of(declaration), draft, toISODate(today()))], data.declarations.map((each) => Format.of(each)))
    const [first] = batch.refusals
    if (first !== undefined) {
      setMoveRefusal(t('formats.rows.notAdded', { reason: first.reason }))
      return false
    }
    try {
      mutate((database) => {
        insertRows(
          database,
          declaration,
          batch.accepted.map((each) => each.cells),
          batch.accepted.map((each) => each.id),
        )
      })
    } catch (error) {
      setMoveRefusal(t('formats.rows.notAdded', { reason: describeTableError(declaration, error).reason }))
      return false
    }
    setMoveRefusal(undefined)
    return true
  }

  /** Quick add's placeholder for a group, naming every value the row will take but those its fields ask. */
  const placeholderOf = (picture: ListPicture, group: ListGroup<ListLine> | undefined): string =>
    quickAddWords(
      t,
      dates,
      declaration.title,
      quickAdd(declaration, picture.shape, group?.implies ?? {}, filter, toISODate(today()), picture.names, undefined, undefined, inputDefaults(db, declaration, toISODate(today())), quickAsked),
    )

  /**
   * **Quick add's fields** (M55 U4, D-535): the default input view's asked
   * fields, each starting at its default — or the group's value, which wins.
   */
  const quickFields =
    quickAsked.length === 0
      ? undefined
      : (picture: ListPicture, group: ListGroup<ListLine> | undefined): readonly QuickChoice[] => {
          const day = toISODate(today())
          const asked = quickAdd(declaration, picture.shape, group?.implies ?? {}, filter, day, picture.names, undefined, data.currency, inputDefaults(db, declaration, day), quickAsked)
          return quickFieldsOf(declaration, quickAsked, asked.draft, picture.names).map((field) => ({ ...field, choices: choicesOf(field.column, data.links) }))
        }

  // An entry the format has no row for — deleted, or a stale bookmark. A delete
  // lands here too: the router moves the address in a transition, so the
  // document's write is drawn first, on the entry's own address (M42 F12) —
  // the table it goes to keeps the filter the entry was opened from.
  if (editing === 'MISSING') {
    // Deleted from here just now: the delete is already on its way to the next
    // entry, and this draw must not send it to the table first (M64 U13, D-625).
    if (undoHere !== undefined && undoHere.row.id === entry) return null
    return <Navigate to={tablePath(declaration.name, address)} replace />
  }

  /**
   * **An input view's form** (M55 U3, D-535): where entry/new opens, beside
   * the list, and it stays open after Add. Its rows are judged by the entry's
   * own `judgeEntry` and written by the same `insertRows` entry/new writes by;
   * with no name it is a new one being made, saved through `saveView` after
   * `inputViewRefusals`, the check `arrange_views` asks too.
   */
  if (input) {
    const shown = inputName === undefined ? undefined : saved.find((each) => each.name === inputName)
    if (inputName !== undefined && shown === undefined) return <Navigate to={tablePath(declaration.name, address)} replace />
    if (shown !== undefined && shown.kind !== INPUT_KIND) {
      return <Navigate to={savedViewPath(declaration.name, shown.kind, shown.address, shown.name)} replace />
    }
    // No new input view where no row can be written.
    if (shown === undefined && locked !== undefined) return <Navigate to={tablePath(declaration.name, address)} replace />
    const day = toISODate(today())
    const startsAt = (shape: InputShape): RowDraft => ({
      ...blankDraft(Format.of(declaration), data.rows[data.rows.length - 1]?.row, data.currency),
      ...entryDefaults(declaration.columns, new Set(), { input: inputDraft(Format.of(declaration), shape.defaults, day), address: {} }),
    })
    const titled = listColumns(declaration, data).title
    const lineOf = (id: string): InputLine | undefined => {
      const row = readRow(db, declaration, id)
      if (row === undefined) return undefined
      const line = listed?.find((each) => each.id === id)
      const failed = foldedVerdicts(db, declaration, row, data.formats, data.units)
        .filter((each) => each.verdict.kind === 'FAILED')
        .map((each) => each.identity.name)
      return {
        title: line?.title ?? (titled === undefined ? declaration.title : String(row.cells[titled.name] ?? declaration.title)),
        cells: line?.cells ?? [],
        failed,
      }
    }
    const back = entryBack(came, declaration.name, address)
    const prefill = (location.state as { readonly prefill?: RowDraft } | null)?.prefill
    const form = (
      <LinkMakerContext.Provider value={linkMaker}>
        <InputView
          key={shown?.name ?? ' new'}
          declaration={declaration}
          view={shown}
          shape={shown === undefined ? draftShape(declaration) : inputShapeOf(shown.address, declaration.name)}
          name={inputViewName(declaration, saved.map((each) => each.name))}
          units={data.units}
          links={data.links}
          labels={data.labels}
          today={day}
          locked={locked}
          list={{ hidden: listHidden, onToggle: toggleEntryList }}
          backLabel={back.label ?? declaration.title}
          prefill={prefill}
          startsAt={startsAt}
          judge={(draft, starts) => {
            const verdict = judgeEntry(draft, starts)
            if (verdict === undefined) return { problems: [] }
            const cells = 'cells' in verdict ? verdict.cells : undefined
            return {
              problems: verdict.problems,
              add:
                verdict.problems.length > 0 || cells === undefined
                  ? undefined
                  : () => {
                      // **The write entry/new writes by**, every Add saying why when it cannot.
                      let added: string | undefined
                      try {
                        mutate((database) => {
                          added = insertRows(database, declaration, [cells])[0]
                        })
                      } catch (error) {
                        return { refusal: describeTableError(declaration, error).reason }
                      }
                      return added === undefined ? { refusal: t('formats.rows.notAddedBare') } : { id: added }
                    },
            }
          }}
          lineOf={lineOf}
          undo={(id) => {
            // Refused while another row names it, as a delete is (M27 U2, D-300).
            const linking = rowsLinkingTo(db, declaration, [id], data.declarations.map((each) => Format.of(each)))
            const count = linking.reduce((sum, each) => sum + [...each.counts.values()].reduce((a, b) => a + b, 0), 0)
            if (count > 0) return keptSentence(count, t)
            try {
              mutate((database) => deleteRows(database, declaration, [id], data.declarations.map((each) => Format.of(each))))
            } catch (error) {
              return describeTableError(declaration, error).reason
            }
            return undefined
          }}
          save={(next, was) => {
            const named = next.name.trim()
            const refusal = savedNameRefusal(named)
            if (refusal !== undefined) return refusal
            if (was === undefined && saved.some((each) => each.name.toLowerCase() === named.toLowerCase())) {
              return t('formats.rows.viewTaken', { title: declaration.title, name: named })
            }
            const reasons = inputViewRefusals(Format.of(declaration), next.shape)
            if (reasons.length > 0) return reasons.join(' ')
            try {
              mutate((database) =>
                saveView(database, {
                  format: declaration.name,
                  name: named,
                  kind: INPUT_KIND,
                  address: inputAddress(declaration.name, next.shape),
                  ...(next.isDefault ? { isDefault: true } : {}),
                }),
              )
            } catch (error) {
              return errorText(error)
            }
            if (was === undefined) navigate(inputPath(declaration.name, named) + address, { replace: true, ...along })
            return undefined
          }}
          linkGone={(column, text) => {
            const target = column.target === undefined ? undefined : targetOf(column.target)
            if (target === undefined) return false
            const said = text.trim().toLowerCase()
            return !linkChoicesOf(db, target).some((each) => each.id === text || each.label.toLowerCase() === said)
          }}
          oneOf={(target) => (targetOf(target)?.title ?? target).toLowerCase()}
          onBack={() => navigate(back.path)}
          onOpen={(id) => navigate(entryPath(declaration.name, id) + address, along)}
        />
      </LinkMakerContext.Provider>
    )
    if (pictured === undefined) return form
    return (
      <div className="flex h-full min-h-0">
        <EntryList
          declaration={declaration}
          picture={pictured}
          current={undefined}
          draft={undefined}
          locked={locked !== undefined}
          refusal={spoken(moveRefusal, declaration)}
          onTick={(line, value) => tickLine(pictured, line, value)}
          onAdd={(group, title, values) => addLine(pictured, group, title, values)}
          placeholder={(group) => placeholderOf(pictured, group)}
          quickFields={quickFields === undefined ? undefined : (group) => quickFields(pictured, group)}
          onNew={undefined}
          entries={data.entries}
          filter={filter}
          shown={!listHidden}
          onOpen={(id) => navigate(entryPath(declaration.name, id) + address, along)}
          onSearch={(text) => setFilter({ ...filter, search: text }, true)}
          onFilter={(next) => setFilter(next, true)}
        />
        <div className="min-w-0 flex-1">{form}</div>
      </div>
    )
  }

  if (editing !== undefined && judged !== undefined) {
    const key = editing.key
    const existing = editing.existing
    const back = (): void => {
      setTyped(undefined)
      navigate(entryBack(came, declaration.name, address).path)
    }
    /**
     * **A field left, or a pick made** (M35 U2, D-401): the draft judged as
     * it stands, and — for a row that exists — the columns it changed written
     * by the same `updateRow` the sheet and the tools use. Refused, it stays
     * typed with the sentence under the field, and nothing is written. A new
     * entry only keeps what was typed until Add.
     */
    const commit = (column: string, next?: RowDraft): void => {
      const draft = next ?? editing.draft
      if (existing === undefined || locked !== undefined) {
        if (next !== undefined) setTyped({ key, draft })
        return
      }
      const stored = readRow(db, declaration, existing)
      if (stored === undefined) return
      const verdict = judgeEntry(draft)
      if (verdict === undefined) return
      const cells = 'cells' in verdict ? verdict.cells : undefined
      if (verdict.problem !== undefined || cells === undefined) {
        setTyped({ key, draft })
        // Each at its own field, and one about the row at the field that was
        // left (M55 U5, D-545).
        const said = verdict.problems.length > 0 ? verdict.problems : [{ column: undefined, reason: t('formats.rows.nothingFilled') }]
        setRefused(said.map((each) => ({ column: each.column ?? column, text: each.reason })))
        return
      }
      const changed = Object.fromEntries(
        Object.entries(cells).filter(
          ([name, value]) => JSON.stringify(value ?? null) !== JSON.stringify(stored.cells[name] ?? null),
        ),
      )
      setRefused(undefined)
      if (Object.keys(changed).length === 0) {
        setTyped(undefined)
        return
      }
      try {
        mutate((database) => {
          updateRow(database, declaration, existing, changed)
        })
      } catch (error) {
        setTyped({ key, draft })
        setRefused([{ column, text: describeTableError(declaration, error).reason }])
        return
      }
      setTyped(undefined)
      setWritten(clockNow())
    }
    // The rows the list holds — the sheet's filter and order, uncapped: where this one is.
    const ids = (listed ?? []).map((row) => row.id)
    const at = existing === undefined ? -1 : ids.indexOf(existing)
    const storedRow = existing === undefined ? undefined : readRow(db, declaration, existing)
    const openHere = (id: string): void => {
      setTyped(undefined)
      navigate(entryPath(declaration.name, id) + address, along)
    }
    /**
     * The list's search, written to the address as the Table's is. When it
     * stops holding the entry, the entry beside it becomes the first it holds
     * (the mockup's `input`); holding nothing, the entry stays.
     */
    const searchList = (next: RowFilter): void => {
      if (existing === undefined) return
      const query = listQuery(db, declaration, data.declarations, next, sortOf(declaration, order), toISODate(today()))
      const held = heldIds(db, declaration, query)
      const to = held.length === 0 || held.includes(existing) ? existing : (held[0] ?? existing)
      if (to !== existing) setTyped(undefined)
      navigate(entryPath(declaration.name, to) + filterAddress(next, order === undefined ? {} : { order }), {
        replace: true,
        ...along,
      })
    }
    const view = (
      <LinkMakerContext.Provider value={linkMaker}>
      <EntryView
        // Each entry is drawn afresh as it arrives: nothing half-typed in one
        // field follows the list to the next entry.
        key={existing ?? NEW_ENTRY}
        declaration={declaration}
        draft={editing.draft}
        units={data.units}
        links={data.links}
        labels={editing.named?.labels ?? data.labels}
        chosen={data.chosen}
        places={data.places}
        headers={data.headers}
        hidden={data.hidden}
        asked={data.asked}
        long={data.long}
        largest={data.largest}
        oneUnit={data.oneUnit}
        linked={editing.linked}
        today={toISODate(today())}
        problems={
          failure === undefined
            ? judged.problems
            : [...judged.problems, { column: undefined, reason: spoken(failure, declaration) ?? failure }]
        }
        refused={refused}
        inputs={'inputs' in judged ? judged.inputs : undefined}
        verdicts={judged.verdicts}
        aggregates={editing.aggregates}
        derived={editing.derived}
        named={editing.named}
        findings={
          existing === undefined
            ? []
            : data.audit.findings.filter((finding) =>
                finding.kind === 'LINK_GAP'
                  ? finding.empty.some((row) => row.id === existing)
                  : finding.rows.some((row) => row.id === existing),
              )
        }
        existing={existing}
        locked={locked}
        pager={
          at < 0
            ? undefined
            : { at: at + 1, of: ids.length, previous: ids[at - 1], next: ids[at + 1] }
        }
        list={{ hidden: listHidden, onToggle: toggleEntryList }}
        written={written}
        deleted={deletedNote}
        deleteLabel={storedRow === undefined ? undefined : t('formats.deleted.label', { name: rowName(declaration, storedRow) })}
        onChange={(draft) => {
          setFailure(undefined)
          setTyped({ key, draft })
        }}
        onCommit={commit}
        onRevert={(column) => {
          const stored = editing.stored
          if (stored === undefined) return
          const keys = [column.name, currencyKeyOf(column), unitKeyOf(column)]
          const draft = Object.fromEntries(
            Object.entries(editing.draft).map(([name, value]) => [name, keys.includes(name) ? (stored[name] ?? '') : value]),
          )
          setRefused(undefined)
          setTyped(JSON.stringify(draft) === JSON.stringify(stored) ? undefined : { key, draft })
        }}
        onChoose={(column, input) =>
          mutate((database) => setEntryInput(database, declaration.name, column, input))
        }
        onOrder={(columns) =>
          mutate((database) => setEntryOrder(database, declaration.name, columns))
        }
        onHide={(column, hidden) =>
          mutate((database) => setEntryHidden(database, declaration.name, column, hidden))
        }
        onAsk={(column, asked) =>
          mutate((database) => setEntryAsked(database, declaration.name, column, asked))
        }
        onBack={back}
        backLabel={entryBack(came, declaration.name, address).label ?? declaration.title}
        // **Deleted at once, and the next entry opens** (M64 U13, D-625): as a
        // mail client opens the next message — the one after it in the list the
        // entry was opened from (its filter and order), else the one before,
        // else back where it came from; *Deleted · Undo* stays in this bar.
        onDelete={
          existing === undefined || locked !== undefined || storedRow === undefined
            ? undefined
            : () => {
                const to = ids[at + 1] ?? ids[at - 1]
                const refused = deleteNow(storedRow.id)
                if (refused !== undefined) return refused
                setTyped(undefined)
                if (to !== undefined) navigate(entryPath(declaration.name, to) + address, { replace: true, ...along })
                else navigate(entryBack(came, declaration.name, address).path, { replace: true })
                return undefined
              }
        }
        onOpen={(format, id) => {
          setTyped(undefined)
          // Within the format, the filter goes along: its pager walks the rows it holds.
          navigate(entryPath(format, id) + (format === declaration.name ? address : ''), format === declaration.name ? along : {})
        }}
        onAdd={() => {
          const cells = 'cells' in judged ? judged.cells : undefined
          if (cells === undefined || locked !== undefined) return
          // **Every Add writes or says why** (M29 F2): a write that throws
          // after every check passed stays on the page with its sentence.
          let added: string | undefined
          try {
            mutate((database) => {
              added = insertRows(database, declaration, [cells])[0]
            })
          } catch (error) {
            setFailure(describeTableError(declaration, error).reason)
            return
          }
          setFailure(undefined)
          setTyped(undefined)
          // **A line a read refused goes back to that read** (M55 U9, D-540),
          // which marks it added by hand.
          if (came?.from === 'read') {
            navigate(readPath(came.read), { state: { added: { file: came.file, line: came.line } } })
            return
          }
          // **The entry it became** — a draft until Add, and the row after.
          if (added === undefined) back()
          else navigate(entryPath(declaration.name, added) + address, { replace: true, ...along })
        }}
      />
      </LinkMakerContext.Provider>
    )
    if (pictured === undefined) return view
    // The draft's row in the list: its title as typed, or "A new task" until it
    // has one — in the group it will land in (M53 U4).
    const titled = listColumns(declaration, data).title
    const grouped = pictured.shape.group
    const drafted =
      existing === undefined
        ? {
            title: titled === undefined ? '' : (editing.draft[titled.name] ?? '').trim(),
            group: groupKeyOf(pictured.shape, grouped === undefined ? undefined : editing.draft[grouped.name], toISODate(today())),
          }
        : undefined
    return (
      <div className="flex h-full min-h-0">
        <EntryList
          declaration={declaration}
          picture={pictured}
          current={existing}
          draft={drafted}
          locked={locked !== undefined}
          refusal={spoken(moveRefusal, declaration)}
          onTick={(line, value) => tickLine(pictured, line, value)}
          onAdd={(group, title, values) => addLine(pictured, group, title, values)}
          placeholder={(group) => placeholderOf(pictured, group)}
          quickFields={quickFields === undefined ? undefined : (group) => quickFields(pictured, group)}
          onNew={locked !== undefined ? undefined : () => {
            setTyped(undefined)
            navigate(addPath, along)
          }}
          entries={data.entries}
          filter={filter}
          shown={!listHidden}
          onOpen={openHere}
          onSearch={(text) => searchList({ ...filter, search: text })}
          onFilter={searchList}
        />
        <div className="min-w-0 flex-1">{view}</div>
      </div>
    )
  }

  // **The foot** (M26 U2): the rows typed or pasted and not yet written, and
  // what a cell typed, a row left and a block pasted write (`footOf`).
  const { shown: shownFoot, typeAt, leave, paste } = footOf({
    db,
    declaration,
    declarations: data.declarations,
    last: data.rows[data.rows.length - 1]?.row,
    currency: data.currency,
    filter,
    foot,
    setFoot,
    spent,
    mutate,
  })

  /**
   * Open the shape beside the sheet, or move it to another column — keeping
   * what was already changed, so two columns can be changed in one save.
   */
  const shape = (pick: (draft: FormatDraft) => { draft: FormatDraft; focus: ShapeFocus }): void => {
    const base = shaping?.draft ?? draftOf(Format.of(declaration))
    const origin = shaping?.origin ?? originOf(base)
    setShaping({ ...pick(base), origin })
  }

  // The claims' band is drawn once there is a claim to list (M64 U13).
  const hasClaims = declaration.identities.some((each) => each.expression.trim() !== '')
  // **The answer, in words** (M64 U13, D-625).
  const answer = sheetAnswer(t, db, data, { dashboard, board, list, filtered })

  return (
    <div className="flex h-full">
    <div className="fc-view-enter flex min-w-0 flex-1 flex-col">
      <FormatRowsHeader
        db={db}
        declaration={declaration}
        data={data}
        readOnly={readOnly}
        locked={locked}
        applying={applying?.set.name}
        onApplying={setApplying}
        searching={shownRollup === undefined && !dashboard}
        filter={filter}
        onFilter={setFilter}
        addPath={addPath}
        answer={answer}
        deletedNote={deletedNote}
        onAddClaim={
          !dashboard && !hasClaims && readOnly === undefined
            ? () => shape((draft) => ({ draft, focus: { kind: 'ADDS_UP' } }))
            : undefined
        }
      />
      <FormatRowsTabs
        declaration={declaration}
        address={address}
        board={board}
        list={list}
        dashboard={dashboard}
        shownRollup={shownRollup}
        savedHere={savedHere}
        saved={saved}
        hasBoard={hasBoard}
        hasRoadmap={data.hasRoadmap}
        hasReady={data.hasReady}
        readOnly={readOnly !== undefined}
        locked={locked !== undefined}
        onView={setView}
        onMaking={setMaking}
      />

      {!dashboard && (
      <FilterBand
        filter={filter}
        shown={data.total}
        total={data.entries}
        refusal={data.refusal}
        onClear={clearFilter}
        onChange={setFilter}
        declaration={declaration}
        saving={entry === undefined ? saving : undefined}
        back={fromDashboard === undefined ? undefined : { label: t('formats.rows.tabs.dashboard'), go: () => navigate(fromDashboard) }}
      />
      )}

      {/* **What has to add up is a place, not an icon** (M29 U1, D-331): the
          `=` in the toolbar was found *"small and not intuitive"*. */}
      {!dashboard && hasClaims && (
      <AddsUpPlace
        identities={declaration.identities}
        proof={data.proof}
        open={shaping?.focus.kind === 'ADDS_UP'}
        onOpen={readOnly !== undefined ? undefined : () => shape((draft) => ({ draft, focus: { kind: 'ADDS_UP' } }))}
      />
      )}
      {!dashboard && <WhatLooksWrong audits={[data.audit]} onOpen={(format, row) => navigate(entryPath(format, row))} />}

      {dashboard ? (
        <DashboardView dashboard={declaration.name} answered />
      ) : board && data.board !== undefined ? (
        <BoardView
          board={data.board.shape}
          enums={enums}
          rows={data.board.rows}
          labels={data.board.labels}
          capped={data.board.capped}
          locked={locked}
          refusal={spoken(moveRefusal, declaration)}
          onLanes={(column) => mutate((database) => setBoardLanes(database, declaration.name, column))}
          onMove={(row, member) => {
            const lanes = data.board?.shape.lanes.name
            if (lanes !== undefined) move(row, lanes, member)
          }}
          onOpen={(row) => navigate(entryPath(declaration.name, row.id) + address, { state: { from: 'board' } })}
          format={declaration}
          columns={columns}
          onColumns={setColumns}
        />
      ) : list && data.list !== undefined ? (
        <ListPage
          picture={data.list}
          declaration={declaration}
          locked={locked !== undefined}
          refusal={spoken(moveRefusal, declaration)}
          onTick={tickLine}
          onAdd={addLine}
          placeholder={placeholderOf}
          quickFields={quickFields}
          onOpen={(line) => navigate(entryPath(declaration.name, line.id) + address, { state: { from: 'list' } })}
          onSetting={(column, change) =>
            mutate((database) => {
              for (const name of column) {
                const kept = viewSettings(database, declaration.name, 'list').get(name) ?? ''
                const was = readListSetting(kept) ?? { group: false, line: false }
                setListSetting(database, declaration.name, name, writeListSetting(change(name, was)))
              }
            })
          }
        />
      ) : shownRollup !== undefined ? (
        <RollupView
          db={db}
          declaration={declaration}
          formats={data.declarations}
          name={shownRollup}
          revision={revision}
        />
      ) : data.rows.length === 0 && ((filtered && data.refusal === undefined) || locked !== undefined) ? (
        <Centered width="prose">
          {!filtered || data.refusal !== undefined ? (
            <Phrase text={t('formats.rows.none')} parts={{ title: <Bidi>{declaration.title}</Bidi> }} />
          ) : search.trim() !== '' && filter.match === undefined ? (
            <Phrase text={t('formats.rows.nothingMatches')} parts={{ search: <Bidi>{search}</Bidi> }} />
          ) : (
            <>{t('formats.rows.nothingMatchesFilter')}</>
          )}
        </Centered>
      ) : (
        <LinkMakerContext.Provider value={linkMaker}>
        <RowSheet
          // In the order being saved, while it is (M29 U2, D-332).
          declaration={
            shaping === undefined ? declaration : inDraftOrder(declaration, shaping.draft, shaping.origin)
          }
          rows={data.rows}
          first={data.rows.length + 1}
          labels={data.labels ?? new Map()}
          links={data.links}
          order={sortOf(declaration, order)}
          widths={data.widths}
          foot={
            locked !== undefined || filtered
              ? undefined
              : {
                  drafts: shownFoot,
                  refused: foot.refusals.map((each) => ({ ...each, reason: atItsField(screenWords(each.reason, declaration), each.column) })),
                  onChange: typeAt,
                  onLeave: leave,
                  onPaste: paste,
                }
          }
          onSort={setOrder}
          // Each header opens its column's values (M37 U4) — the toolbar's
          // filter by another door, writing the same address.
          columnMenu={
            shaping !== undefined
              ? undefined
              : {
                  held: new Set(Object.keys(filter.match ?? {})),
                  render: (column, close) => (
                    <ColumnMenu
                      key={column.name}
                      db={db}
                      declaration={declaration}
                      declarations={data.declarations}
                      column={column}
                      filter={filter}
                      onChange={setFilter}
                      onClose={close}
                      order={sortOf(declaration, order)}
                      onSort={setOrder}
                    />
                  ),
                }
          }
          // One width per column, kept for the format and drawn by every
          // table of it (M55 F1, D-558); the frame's copy draws them unhandled.
          onWidth={readOnly !== undefined ? undefined : (column, width) =>
            mutate((database) => setColumnWidth(database, declaration.name, column, width))
          }
          // Every row opens as its entry (M26 U6) — a pack's too, to be read.
          onOpen={(row) => navigate(entryPath(declaration.name, row.id) + address)}
          onDelete={locked === undefined ? (row) => deleteNow(row.id) : undefined}
          deleteLabel={(row) => t('formats.deleted.label', { name: rowName(declaration, row) })}
          onShape={readOnly !== undefined ? undefined : (column) =>
            shape((draft) => ({
              draft,
              focus: {
                kind: 'COLUMN',
                key:
                  draft.columns.find((each) => each.name === column)?.key ??
                  [...(shaping?.origin ?? [])].find(([, was]) => was === column)?.[0] ??
                  '',
                chosen: true,
              },
            }))
          }
          // A header moved (M29 U2, D-332) is a change to the shape like any
          // other, saved from the panel: open on the order when it was shut, and
          // left on what it was open on otherwise, so the arrows keep the grip.
          onMove={readOnly !== undefined ? undefined : (column, before) => {
            const base = shaping?.draft ?? draftOf(Format.of(declaration))
            const origin = shaping?.origin ?? originOf(base)
            const keyOf = (name: string): string | undefined =>
              [...origin].find(([, was]) => was === name)?.[0]
            const key = keyOf(column)
            if (key === undefined) return
            const next = moveColumn(base, key, before === undefined ? undefined : keyOf(before))
            if (next === base) return
            setShaping({ draft: next, focus: shaping?.focus ?? { kind: 'ORDER' }, origin })
          }}
          onShapeDerived={readOnly !== undefined ? undefined : (name) =>
            shape((draft) => ({
              draft,
              focus: { kind: 'DERIVED', key: draft.derived?.find((each) => each.name === name)?.key ?? '' },
            }))
          }
          marked={
            shaping === undefined
              ? undefined
              : sheetMark(shaping, shaping.origin, declaration)
          }
          onAddColumn={readOnly !== undefined ? undefined : () =>
            shape((draft) => {
              const column = newColumn()
              return {
                draft: { ...draft, columns: [...draft.columns, column] },
                focus: { kind: 'COLUMN', key: column.key, chosen: false },
              }
            })
          }
        />
        </LinkMakerContext.Provider>
      )}

      {shownRollup === undefined && <FootRefusals foot={foot} first={data.rows.length + 1} declaration={declaration} />}

    </div>

      <FormatRowsPanel
        db={db}
        declaration={declaration}
        data={data}
        mutate={mutate}
        shaping={shaping}
        shaped={shaped}
        onShaping={setShaping}
        onShapeSaved={() => {
          setOrder(undefined)
          setFoot(EMPTY_FOOT)
        }}
        making={making}
        onMaking={setMaking}
        applying={applying}
        onApplying={setApplying}
      />
    </div>
  )
}
