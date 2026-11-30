import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'

import { toISODate } from '@/core/time.ts'
import {
  aggregatesOf,
  danglingLinks,
  indexOf,
  inputsFor,
  inputsWithAggregates,
} from '@/data/repositories/formatJoinRepository.ts'
import { stageRows } from '@/data/repositories/formatBatchRepository.ts'
import { adoptFormat, listFormats, planFor } from '@/data/repositories/formatRepository.ts'
import {
  countRows,
  deleteRows,
  describeTableError,
  insertRows,
  linkingSentences,
  linkLabels,
  listRows,
  readRow,
  repeatedValues,
  rowsLinkingTo,
  tableRefusals,
  updateRow,
} from '@/data/repositories/formatRowRepository.ts'
import {
  applyRuleSet,
  planRuleSet,
  withRules,
  type RuleSetPlan,
} from '@/data/repositories/formatRuleRepository.ts'
import { documentCurrency, listUnits, setDocumentCurrency } from '@/data/repositories/unitRepository.ts'
import { listReaders } from '@/data/repositories/formatIntakeRepository.ts'
import {
  boardSettings,
  columnWidths,
  entryAsked,
  entryHeaders,
  entryHidden,
  entryInputs,
  entryPlaces,
  setBoardLanes,
  setListSetting,
  viewSettings,
  setColumnWidth,
  setEntryAsked,
  setEntryHidden,
  setEntryInput,
  setEntryOrder,
  saveView,
  dashboardBlocks,
} from '@/data/repositories/formatViewRepository.ts'
import { INPUT_KIND, inputDraft, inputViewRefusals, type InputShape } from '@/domain/format/inputView.ts'
import {
  isLinkType,
  labelColumn,
  orderChange,
  type FormatDeclaration,
} from '@/domain/format/declaration.ts'
import { write } from '@/domain/format/artefact.ts'
import { evaluateIdentity } from '@/domain/format/identity.ts'
import { inputsWithTotals } from '@/domain/format/aggregate.ts'
import { gridOf, pasted } from '@/domain/format/paste.ts'
import {
  brokenConstraints,
  coerceProblems,
  coerceRow,
  coerceValue,
  currencyKeyOf,
  identityInputsOf,
  readValue,
  screenWords,
  selfLinks,
  unitKeyOf,
  type RowVerdict,
  type StoredRow,
} from '@/domain/format/row.ts'
import {
  declarationOf,
  draftOf,
  draftProblems,
  followingRenames,
  moveColumn,
  newColumn,
  originOf,
  renamesOf,
  type FormatDraft,
} from '@/domain/format/draft.ts'
import {
  blankDraft,
  draftOfRow,
  isEmpty,
  offeredOf,
  withField,
  type RowDraft,
} from '@/domain/format/rowDraft.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { rowWriteRefusal, rowWriteRefusalOnScreen } from '@/domain/format/owner.ts'
import { IconAction } from '@/ui/components/IconAction.tsx'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'
import { FIELD } from '@/ui/components/fieldLook.ts'
import { cellText, EntryView, LinkMakerContext, type LinkMaker } from '@/ui/formats/EntryView.tsx'
import { linkChoices, linkChoicesOf, newLinked, stageLinked } from '@/ui/formats/linkTargets.ts'
import { RollupView } from '@/ui/formats/RollupView.tsx'
import { RowSheet, type FootRefusal, type Order } from '@/ui/formats/RowSheet.tsx'
import { derivedOf } from '@/data/repositories/formatDerivedRepository.ts'
import { SavedTab, TAB_LABEL, TAB_OFF, TAB_ON } from '@/ui/formats/SavedTab.tsx'
import { inputDefaults, newRowDefaults, typedOf, useSavedViews, useSaving } from '@/ui/formats/savedView.ts'
import {
  boardPath,
  dashboardBack,
  dashboardPath,
  entryBack,
  entryCame,
  entryPath,
  formatPath,
  listPath,
  NEW_ENTRY,
  readPath,
  readyPath,
  roadmapPath,
  savedViewPath,
  tablePath,
  inputPath,
} from '@/ui/nav.ts'
import { DashboardView } from '@/ui/formats/Dashboard.tsx'
import { BoardView, boardAnswerOf } from '@/ui/formats/BoardView.tsx'
import { dashboardAnswer, listAnswer } from '@/ui/formats/viewAnswers.ts'
import {
  boardOf,
  entryNeedsEach,
  entryOrder,
  oneUnitOf,
  readListSetting,
  readsAsMarkdown,
  readyOf,
  roadmapOf,
  writeListSetting,
  entryDefaults,
  savedNameRefusal,
  type ListGroup,
} from '@/domain/format/view.ts'
import { choicesOf, InputView, type InputLine } from '@/ui/formats/InputView.tsx'
import { useEntryWay } from '@/ui/formats/entryWay.ts'
import { FormTypedSwitch } from '@/ui/formats/FormTypedSwitch.tsx'
import { entryAsDraft, formAsText, type TypedWritten } from '@/ui/formats/typedEntries.ts'
import { TypedNewEntry } from '@/ui/formats/TypedNewEntry.tsx'
import { readTyped, startingDraft } from '@/domain/format/typed.ts'
import { draftShape, inputViewName, keptSentence } from '@/ui/formats/inputForm.ts'
import { FormatPlus } from '@/ui/formats/FormatPlus.tsx'
import { ChartForm, newChart, newView, ViewForm, type ChartMaking, type ViewMaking } from '@/ui/formats/MakeBlock.tsx'
import { ListPage, quickAddWords, type QuickChoice } from '@/ui/formats/ListView.tsx'
import { groupKeyOf, listOrder, listPicture, quickAdd, quickFieldsOf, type ListLine, type ListPicture } from '@/ui/formats/listView.ts'
import { entryLinked, entryLinks } from '@/data/repositories/formatLinkViewRepository.ts'
import { figureOf, isPercentFigure } from '@/ui/formats/EntryValue.tsx'
import { linkedRowOf, type LinkedRow } from '@/ui/formats/LinkViews.tsx'
import type { RowDerived } from '@/data/repositories/formatDerivedRepository.ts'
import { convert, type UnitTable } from '@/domain/format/unit.ts'
import { today } from '@/ui/today.ts'
import type { RowQuery } from '@/data/repositories/formatRowRepository.ts'
import type { Database } from 'sql.js'

import { ReadersLine } from '@/ui/formats/ReadersLine.tsx'
import { DeletedNote, type DeleteRefusal } from '@/ui/formats/DeleteAtOnce.tsx'
import { useJustDeleted, type JustDeleted } from '@/ui/formats/justDeleted.ts'
import { useDates, useT, type Translate } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { SidePanel } from '@/ui/components/SidePanel.tsx'
import type { ShapeFocus } from '@/ui/formats/ShapePanel.tsx'
import { TypedShape } from '@/ui/formats/TypedShape.tsx'
import { inDraftOrder, sheetMark } from '@/ui/formats/shape.ts'
import { WhatLooksWrong } from '@/ui/formats/WhatLooksWrong.tsx'
import { auditFormat, joinedTally } from '@/data/repositories/formatAuditRepository.ts'
import { AddsUpPlace } from '@/ui/formats/AddsUpPlace.tsx'
import { ReadOnly } from '@/ui/formats/readOnly.ts'
import { ColumnFilter, ColumnMenu, FilterBand, filteredQuery, useAddressFilter } from '@/ui/formats/FilterBand.tsx'
import { isFiltered, type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { EntryList } from '@/ui/formats/EntryList.tsx'
import { heldIds, listColumns, listQuery } from '@/ui/formats/entryList.ts'
import { filterAddress, inputAddress, inputShapeOf } from '@/ui/formats/addressFilter.ts'
import { toggleEntryList, useEntryListHidden } from '@/ui/useEntryList.ts'
import { rollupWords } from '@/ui/formats/dashboard.ts'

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
  const setSearch = (text: string): void => setFilter({ ...filter, search: text }, true)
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
  const searchField = useRef<HTMLInputElement>(null)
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
    const draft = draftOf(imported)
    setShaping({ draft, focus: { kind: 'ADDS_UP' }, origin: originOf(draft) })
    navigate(location.pathname, { replace: true, state: null })
  }, [location.state, name])

  // **Ctrl+F is this page's search**, not the window's find bar — which the
  // shell does not have, and which would find only the entries drawn.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
      const field = searchField.current
      if (field === null) return
      event.preventDefault()
      field.focus()
      field.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /**
   * **Undo puts the row back as it was** (M64 U13, D-625): its id and every
   * cell, written by the same `insertRows` a row is added by — so what linked
   * to it before links to it again. On its entry's page, the entry comes back.
   */
  const putBack = (deleted: JustDeleted): void => {
    takeDeleted(deleted)
    if (db === undefined || deleted.db !== db) return
    const format = listFormats(db).find((each) => each.name === deleted.format)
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
  useEffect(() => {
    if (undoHere === undefined) return
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      const target = event.target as HTMLElement | null
      if (target !== null && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      event.preventDefault()
      putBack(undoHere)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const data = useMemo(() => {
    if (db === undefined || name === undefined) return undefined
    const declarations = listFormats(db)
    const declaration = declarations.find((each) => each.name === name)
    if (declaration === undefined) return { declaration: undefined }

    const formats = indexOf(declarations)
    const units = listUnits(db)
    const sort = sortOf(declaration, order)
    const { query: asked, refusal } = filteredQuery(db, declaration, filter, declarations)
    const query: RowQuery = {
      ...asked,
      ...(sort === undefined ? {} : { order: sort.column, descending: sort.descending }),
    }
    const total = countRows(db, declaration, query)
    // The whole format, whatever the filter holds — a range too (M54 F2): the band's *3 of 5*.
    const entries = countRows(db, declaration, {})
    const rows = listRows(db, declaration, { ...query, limit: PAGE })
    // The worked-out columns of the rows shown, out of the format's view (D-334).
    const worked = derivedOf(db, declaration, rows, formats, units, toISODate(today()))
    const measures = entryMeasures(declaration, rows, worked, units)

    return {
      declaration,
      declarations,
      formats,
      units,
      // What a new amount starts in when no entry above says (M29 F3, D-344).
      currency: documentCurrency(db),
      total,
      entries,
      refusal,
      // Every row the filter holds, uncapped: what the entry's list reads (M37 U2b).
      query,
      rows: rows.map((row) => ({
        row,
        verdicts: foldedVerdicts(db, declaration, row, formats, units),
        aggregates: aggregatesOf(db, declaration, row, formats, units),
        derived: worked.get(row.id) ?? [],
      })),
      // Only the formats a `link` column of this one actually targets, and only
      // once each: two columns pointing at `ingredient` are one list.
      links: linkChoices(db, declaration, formats),
      // **What the rows this page's links point at are called.** The picker
      // above has had this since U1 and the table never did, so a column of
      // uuids was the one thing on this screen nobody could read (M22 U1).
      labels: linkLabels(db, rows, declaration, declarations),
      widths: columnWidths(db, declaration.name),
      // What this format is read from (M26 U5): its readers live on it, not in
      // settings.
      readers: listReaders(db, declaration.name),
      // How each column is filled in on the entry page (M26 U6).
      chosen: entryInputs(db, declaration.name),
      // The columns its header line takes beyond their type's (M35 U2, D-401).
      headers: entryHeaders(db, declaration.name),
      // What its entry hides, and what a new entry asks for (M53 U2, D-517).
      hidden: entryHidden(db, declaration.name),
      asked: entryAsked(db, declaration.name),
      // **A text reads as markdown** unless somebody chose (D-401): any value
      // of it on the page of rows holding a line break, a line's worth, or
      // inline markdown (D-402).
      long: new Set(
        declaration.columns
          .filter((column) => column.type === 'text')
          .filter((column) =>
            readsAsMarkdown(
              rows.map((row) => {
                const value = readValue(column, row)
                return typeof value === 'string' ? value : ''
              }),
            ),
          )
          .map((column) => column.name),
      ),
      // What a bar is measured against, and the one unit a quantity is shown
      // in, over the page of rows (D-402).
      largest: measures.largest,
      oneUnit: measures.oneUnit,
      // Where each column comes on it, if somebody moved one (M26 F2, D-296).
      places: entryPlaces(db, declaration.name),
      // The board, when it is the view (M27 U3, D-301): every row up to its
      // own cap rather than the sheet's, since a lane is read whole.
      board: board ? boardData(db, declaration, declarations, query) : undefined,
      // The list, when it is the view (M53 U4, D-519): every row the filter
      // holds, uncapped, as the list beside an entry reads them.
      list: list
        ? listPicture(db, declaration, declarations, query, viewSettings(db, declaration.name, 'list'), toISODate(today()))
        : undefined,
      // Whether the tab strip offers a roadmap (M27 U4, D-302): a number to
      // run in, and another format naming this one.
      hasRoadmap:
        roadmapOf(declaration, declarations, (format) => viewSettings(db, format, 'roadmap')) !== undefined,
      // And a ready view (M27 U5, D-303), when the format declares one.
      hasReady: readyOf(declaration, viewSettings(db, declaration.name, 'ready')) !== undefined,
      // What the identities say across every entry, for the band that names
      // them (M29 U1) — the same tally the list of formats draws.
      proof:
        declaration.identities.length === 0
          ? undefined
          : joinedTally(db, declaration, formats, units),
      // What the engine can see is wrong without being asked (M34 U3, D-396).
      audit: auditFormat(db, declaration, formats, units),
    }
    // `revision` is the dependency that matters: every mutation bumps it.
  }, [db, name, revision, filter, order, board, list])

  /**
   * **The entry the route names** (M26 U6), as a draft: what was typed on its
   * page if anything was, and otherwise the stored row — or, for `new`, a blank
   * one carrying the last entry's currency and unit, as the foot does. An id
   * this format has no row for is `MISSING`, and the page goes back to the sheet.
   */
  const editing = useMemo(() => {
    if (db === undefined || entry === undefined || data?.declaration === undefined) return undefined
    const declaration = data.declaration
    const key = `${declaration.name}/${entry}`
    if (entry === NEW_ENTRY) {
      return {
        key,
        existing: undefined,
        // **A required enum starts at its first member** (M53 U3, D-518): a
        // default the view applies, drawn in its field, never a value a model makes.
        draft:
          typed?.key === key
            ? typed.draft
            : {
                ...blankDraft(declaration, data.rows[data.rows.length - 1]?.row, data.currency),
                // D-536's one defaults rule: the default input view's, the address's, a first member.
                ...newRowDefaults(db, declaration, filter, toISODate(today())),
                // **A line a read refused starts as what it held** (M55 U9, D-540).
                ...(came?.from === 'read' ? came.prefill : {}),
              },
        stored: undefined,
        aggregates: [],
        derived: [],
        named: undefined,
        linked: new Map<string, LinkedRow>(),
      }
    }
    const row = readRow(db, declaration, entry)
    if (row === undefined) return 'MISSING' as const
    return {
      key,
      existing: row.id,
      draft: typed?.key === key ? typed.draft : draftOfRow(declaration, row),
      stored: draftOfRow(declaration, row),
      // Read for this row, not looked up among the ones the sheet drew: a row
      // past the cap or outside a search has its totals too.
      aggregates: aggregatesOf(db, declaration, row, data.formats, data.units),
      derived: derivedOf(db, declaration, [row], data.formats, data.units, toISODate(today())).get(row.id) ?? [],
      // What names it, one hop — the page's, before the two were one (D-401).
      named: entryLinks(db, declaration, data.declarations, row.id),
      // What its own links name, for a card or a list to draw (D-402).
      linked: linkedRows(db, declaration, data.declarations, row, t),
    }
    // `came` is made again each render; what it prefills is the dependency.
  }, [db, entry, data, typed, filter, t, came?.from === 'read' ? JSON.stringify(came.prefill) : ''])

  /**
   * The draft, coerced — on every keystroke, because a refusal is useful while
   * it is being caused rather than after.
   *
   * The verdicts come off the same cells that would be stored, so what the panel
   * says the row proves is what the row will prove.
   */
  const judgeEntry = (draft: RowDraft, fresh?: RowDraft) => {
    if (db === undefined || data?.declaration === undefined) return undefined
    // An input view's row (M55 U3) is a new one, judged against where its own form starts.
    const current = fresh === undefined && editing !== undefined && editing !== 'MISSING' ? editing : undefined
    if (fresh === undefined && current === undefined) return undefined
    const existing = current?.existing
    const aggregates = current?.aggregates ?? []
    const declaration = data.declaration
    const day = toISODate(today())
    // **Every problem at once, each at its field** (M55 U5, D-545): what a new
    // entry still needs, every value refused, every link that names no row —
    // never the first, then the next once it is put right.
    const problems: EntryProblem[] = []
    const say = (column: string | undefined, reason: string): void => {
      // One sentence a field: what it needs, before what it holds.
      if (column !== undefined && problems.some((each) => each.column === column)) return
      problems.push({ column, reason: atItsField(spoken(reason, declaration) ?? reason, column) })
    }
    const none = { verdicts: [] as readonly RowVerdict[] }
    // A new entry says what it needs (M53 U3, D-518) — "A task needs a title."
    // for every required column that holds nothing, said once Add is pressed.
    if (existing === undefined) {
      const needs = entryNeedsEach(declaration.title, entryOrder(declaration.columns, data.places), (column) => {
        const text = (draft[column] ?? '').trim()
        return text !== '' && text !== '[]'
      })
      for (const each of needs) say(each.column, each.reason)
    }
    // **An untouched row is refused before it is coerced.** A format with no
    // required column would otherwise accept an entirely blank row, and no
    // message about it would be useful — nothing is wrong with it, it is just a
    // row nobody meant. Asked of the *offered* row, so a currency the form
    // carried forward by itself does not count as having been typed — nor a
    // member a new entry starts at (D-518).
    const offered = offeredOf(declaration, draft, day)
    const touched = existing === undefined ? typedOf(declaration, draft, fresh ?? newRowDefaults(db, declaration, filter, day)) : offered
    if (isEmpty(touched)) {
      if (problems.length === 0) say(undefined, 'Nothing has been filled in yet.')
      return { ...none, problems, problem: joined(problems) }
    }
    const typed = coerceRow(declaration, offered, data.units)
    if (!typed.ok) {
      for (const each of coerceProblems(declaration, offered, data.units)) say(each.column, each.reason)
      // A link that names no row is said with the rest, though the row as a
      // whole could not be read: each link is asked alone.
      for (const column of declaration.columns.filter((each) => isLinkType(each.type))) {
        const alone = coerceValue(column, offered[column.name], undefined, data.units)
        if (!alone.ok) continue
        for (const reason of danglingLinks(db, declaration, alone.value, data.formats)) say(column.name, reason)
      }
      return { ...none, problems, problem: joined(problems) }
    }
    // A rule set over this format sets what it matches, and a link a person
    // changed here is theirs from now on (M25 E4, D-273).
    const before = existing === undefined ? undefined : readRow(db, declaration, existing)
    const ruled = withRules(db, declaration, typed.value, before?.cells)
    const coerced = { value: ruled.cells }

    // A link found by a date that found no row, or two (D-350).
    for (const each of ruled.refusals) say(each.column, each.reason)
    for (const column of declaration.columns.filter((each) => isLinkType(each.type))) {
      const one = { [column.name]: coerced.value[column.name] ?? null }
      for (const reason of danglingLinks(db, declaration, one, data.formats)) say(column.name, reason)
      // A row may not name itself (M27 U5, D-303) — only an edit has an id to.
      if (existing !== undefined) {
        for (const reason of selfLinks(declaration, existing, one)) say(column.name, reason)
      }
    }
    // A unique column the form has no control for yet (D-255) still refuses a
    // repeat here, in words, rather than as SQLite's constraint error.
    for (const each of repeatedValues(db, declaration, [coerced.value], [existing])) say(each.column, each.message)
    // A row constraint (D-259) the form has no control for until M26.
    for (const reason of brokenConstraints(declaration, coerced.value)) say(undefined, reason)
    // **And the table's own word** (M29 F2, D-343): the row written and taken
    // back, so what SQLite would refuse is a sentence here before Add, rather
    // than an exception after it.
    if (problems.length === 0) {
      const table = tableRefusals(
        db,
        declaration,
        [coerced.value],
        existing === undefined ? undefined : { existing: existing },
      )
      for (const each of table) say(each.column, each.reason)
    }
    const staged: StoredRow = { id: existing ?? '', cells: coerced.value }
    // The draft's own figures, one hop through its links, and **its totals** —
    // which fold other rows and not this one, so the stored row's are the
    // draft's too. Without them an identity naming a total said `unchecked`
    // here while the sheet beside it said `proved` (M29 F7).
    const [hopped] = inputsFor(db, declaration, [staged], data.formats)
    const inputs = inputsWithTotals(hopped ?? identityInputsOf(declaration, staged), aggregates)
    return {
      problems,
      problem: joined(problems),
      verdicts: declaration.identities.map((identity) => ({
        identity,
        verdict: evaluateIdentity(identity, inputs, data.units),
      })),
      // The same row, as the numbers the verdicts came off — so the balance
      // beside each one is a picture of that verdict rather than of another
      // reading of the draft (D-232).
      inputs,
      cells: coerced.value,
    }
  }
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
  // **New entry's Form | Typed** (M65 U3, D-647): the window's choice per
  // format, and the text typed, kept with the entry it was typed for.
  const [entryWay, setEntryWay] = useEntryWay(name)
  const [entryText, setEntryText] = useState<{ readonly key: string; readonly text: string } | undefined>(undefined)
  const [entryWayRefusal, setEntryWayRefusal] = useState<string | undefined>(undefined)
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
  const shaped = useMemo(() => {
    if (db === undefined || shaping === undefined || data?.declaration === undefined) return undefined
    const renames = renamesOf(shaping.draft, shaping.origin)
    const followed = followingRenames(shaping.draft, renames)
    const problems = draftProblems(followed, data.declarations, data.units)
    const next = declarationOf(followed)
    return {
      problems,
      renames,
      next,
      // The identities a rename rewrote, said under the plan.
      followed: followed.identities
        .filter((each, at) => each.expression !== shaping.draft.identities[at]?.expression)
        .map((each) => each.name),
      plan: problems.length > 0 ? undefined : planFor(db, next, renames),
      // What a move does to the order, and to what the entries are called by (D-332).
      order: orderChange(data.declaration, next, renames),
      changed: JSON.stringify(next) !== JSON.stringify(declarationOf(draftOf(data.declaration))),
    }
  }, [db, shaping, data?.declaration, data?.declarations, data?.units, revision])

  if (db === undefined || data === undefined) {
    return <Centered>{t('formats.rows.noDocument')}</Centered>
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
  const locked = rowWriteRefusalOnScreen(declaration) ?? readOnly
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
    const linking = rowsLinkingTo(db, declaration, [id], data.declarations)
    const count = linking.reduce((sum, each) => sum + [...each.counts.values()].reduce((a, b) => a + b, 0), 0)
    if (count > 0) {
      return {
        say: <Phrase text={t(countKey('formats.deleted.kept', count), { count })} parts={{ name: <Bidi>{called}</Bidi> }} />,
        lines: linkingSentences(db, declaration, linking),
        why: t('formats.deleted.keptWhy'),
      }
    }
    try {
      mutate((database) => deleteRows(database, declaration, [id], data.declarations))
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
  // **A link field makes what is missing in place** (M55 U6, D-550): the row
  // checked and written as `record_format_rows` writes it, so no new write.
  const targetOf = (name: string): FormatDeclaration | undefined => data.declarations.find((each) => each.name === name)
  const linkMaker: LinkMaker | undefined =
    locked !== undefined
      ? undefined
      : {
          one: (target) => (targetOf(target)?.title ?? target).toLowerCase(),
          plan: (target, typed) => {
            const format = targetOf(target)
            // A pack's format is written only through the pack (D-269).
            if (format === undefined || rowWriteRefusalOnScreen(format) !== undefined) return undefined
            return newLinked(db, format, typed, toISODate(today()))
          },
          choices: (target) => {
            const format = targetOf(target)
            return format === undefined ? [] : linkChoicesOf(db, format)
          },
          make: (made) => {
            const staged = stageLinked(db, made, toISODate(today()), data.declarations)
            // Said as a screen says it, at its field (M55 U5).
            if ('refusals' in staged) {
              return {
                refusals: staged.refusals.map((each) => ({
                  column: each.column,
                  reason: atItsField(screenWords(each.reason, made.format), each.column),
                })),
              }
            }
            try {
              mutate((database) => {
                insertRows(database, made.format, [staged.row.cells], [staged.row.id])
              })
            } catch (error) {
              return { refusals: [{ column: undefined, reason: describeTableError(made.format, error).reason }] }
            }
            return { id: staged.row.id }
          },
          units: data.units,
          today: toISODate(today()),
        }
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
      ...brokenConstraints(declaration, standing),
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
    const batch = stageRows(db, declaration, [offeredOf(declaration, draft, toISODate(today()))], data.declarations)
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

  /** A view or a chart made from the +: its own write, and no block (M55 U3). */
  const placeMade = (work: (database: NonNullable<typeof db>) => void): string | undefined => {
    try {
      mutate(work)
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
    setMaking(undefined)
    return undefined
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
      ...blankDraft(declaration, data.rows[data.rows.length - 1]?.row, data.currency),
      ...entryDefaults(declaration.columns, new Set(), { input: inputDraft(declaration, shape.defaults, day), address: {} }),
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
          writeAll={(drafts, starts) => {
            // **Typed's Add, every entry or none** (M65 U3, D-647): each judged as
            // the form's row is, then written by the one `insertRows` the form
            // writes by, in one go — which is one transaction, so a refusal
            // half-way writes nothing.
            const verdicts = drafts.map((draft) => judgeEntry(draft, starts))
            const problems = verdicts.flatMap((verdict, entry) =>
              (verdict?.problems ?? []).map((each) => ({ entry, column: each.column, reason: each.reason })),
            )
            if (problems.length > 0) return { problems }
            const rows = verdicts.flatMap((verdict) => (verdict !== undefined && 'cells' in verdict && verdict.cells !== undefined ? [verdict.cells] : []))
            if (rows.length !== drafts.length) return { refusal: t('formats.rows.notAddedBare') }
            let ids: readonly string[] = []
            try {
              mutate((database) => {
                ids = insertRows(database, declaration, rows)
              })
            } catch (error) {
              return { refusal: describeTableError(declaration, error).reason }
            }
            return { ids }
          }}
          lineOf={lineOf}
          undo={(id) => {
            // Refused while another row names it, as a delete is (M27 U2, D-300).
            const linking = rowsLinkingTo(db, declaration, [id], data.declarations)
            const count = linking.reduce((sum, each) => sum + [...each.counts.values()].reduce((a, b) => a + b, 0), 0)
            if (count > 0) return keptSentence(count, t)
            try {
              mutate((database) => deleteRows(database, declaration, [id], data.declarations))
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
            const reasons = inputViewRefusals(declaration, next.shape)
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
              return error instanceof Error ? error.message : String(error)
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
    /**
     * **New entry, Form | Typed** (M65 U3, D-647): both on the one draft.
     * Typed starts from the form's draft written as lines — the columns a new
     * entry asks, then whatever holds a value — and Form reads the one entry
     * typed back; with more than one typed, Form is refused in one sentence.
     */
    const day = toISODate(today())
    const entryStart = startingDraft(declaration, { asked: data.asked, carried: editing.draft })
    const typedNow = entryText?.key === key ? entryText.text : formAsText(declaration, editing.draft, entryStart, { labels: data.labels })
    const switchEntryWay = (next: 'form' | 'typed'): void => {
      setEntryWayRefusal(undefined)
      if (next === 'typed') setEntryText({ key, text: formAsText(declaration, editing.draft, entryStart, { labels: data.labels }) })
      else {
        const entries = readTyped(declaration, typedNow, { today: day, units: data.units }).entries
        if (entries.length > 1) {
          setEntryWayRefusal(t(countKey('formats.typed.oneAtATime', entries.length), { count: entries.length }))
          return
        }
        setTyped({ key, draft: entryAsDraft(declaration, editing.draft, entries[0]?.draft, undefined) })
        setEntryText(undefined)
      }
      setEntryWay(next)
    }
    /** Typed's Add on New entry: every entry judged as the form's is, then all written by one `insertRows`, or none. */
    const addTypedEntries = (drafts: readonly RowDraft[]): TypedWritten | undefined => {
      if (locked !== undefined) return { refusal: locked }
      const verdicts = drafts.map((draft) => judgeEntry(draft))
      const problems = verdicts.flatMap((verdict, at) => (verdict?.problems ?? []).map((each) => ({ entry: at, column: each.column, reason: each.reason })))
      if (problems.length > 0) return { problems }
      const rows = verdicts.flatMap((verdict) => (verdict !== undefined && 'cells' in verdict && verdict.cells !== undefined ? [verdict.cells] : []))
      if (rows.length !== drafts.length) return { refusal: t('formats.rows.notAddedBare') }
      let ids: readonly string[] = []
      try {
        mutate((database) => {
          ids = insertRows(database, declaration, rows)
        })
      } catch (error) {
        return { refusal: describeTableError(declaration, error).reason }
      }
      setTyped(undefined)
      setEntryText(undefined)
      setFailure(undefined)
      if (came?.from === 'read') {
        navigate(readPath(came.read), { state: { added: { file: came.file, line: came.line } } })
        return undefined
      }
      // One entry opens as the form's Add opens it; several go back to the list that holds them.
      const [only] = ids
      if (ids.length === 1 && only !== undefined) navigate(entryPath(declaration.name, only) + address, { replace: true, ...along })
      else back()
      return undefined
    }
    const entryTyped =
      existing !== undefined || locked !== undefined
        ? undefined
        : {
            switcher: <FormTypedSwitch way={entryWay} onWay={switchEntryWay} refusal={entryWayRefusal} />,
            body:
              entryWay === 'typed' ? (
                <TypedNewEntry
                  key={key}
                  declaration={declaration}
                  base={editing.draft}
                  today={day}
                  units={data.units}
                  links={data.links}
                  text={typedNow}
                  onText={(text) => {
                    setEntryText({ key, text })
                    setEntryWayRefusal(undefined)
                  }}
                  onAdd={addTypedEntries}
                  onCancel={back}
                />
              ) : undefined,
          }
    const view = (
      <LinkMakerContext.Provider value={linkMaker}>
      <EntryView
        typed={entryTyped}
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

  // **The foot** (M26 U2). The drafts typed or pasted and not yet written,
  // padded with empty rows so there are always a few to type into and one
  // below the last that holds anything. A blank row carries the currency and
  // unit of the last entry, as Add does (`blankDraft`), and **starts where Add
  // and quick add start** (M55 U2, D-536): the one defaults rule, drawn in its
  // cells and not counted as typed — so a row given only a title takes its
  // state, as Add's does, rather than being refused for it (M54 U1).
  const startsAt = newRowDefaults(db, declaration, filter, toISODate(today()))
  const blank: RowDraft = { ...blankDraft(declaration, data.rows[data.rows.length - 1]?.row, data.currency), ...startsAt }
  const untyped = (draft: RowDraft): boolean => isEmpty(typedOf(declaration, draft, startsAt))
  const lastTyped = foot.drafts.reduce(
    (last, draft, at) => (untyped(draft) ? last : at),
    -1,
  )
  const shownFoot = [
    ...foot.drafts,
    ...Array.from(
      { length: Math.max(0, Math.max(FOOT_ROWS, lastTyped + 2) - foot.drafts.length) },
      () => blank,
    ),
  ]

  /**
   * **What still stops the rows that were left and refused** (M29 F2). Every
   * refused batch is held until it is written, and judged again as it now
   * stands — so a cell stops being red the moment it holds what was missing,
   * the mark moves to whatever still stops it, and **a row written after a
   * refused one never wipes the refused one's sentence**, which is how a page
   * of rows typed one after another used to leave a row behind unwritten with
   * nothing saying so.
   */
  const judge = (
    drafts: readonly RowDraft[],
    groups: readonly number[],
    held: readonly number[],
    said?: { readonly group: number; readonly refusals: FootState['refusals'] },
  ): FootState['refusals'] => {
    const found: FootProblem[] = []
    for (const group of held) {
      if (said?.group === group) {
        found.push(...said.refusals)
        continue
      }
      const typed = groups
        .flatMap((each, at) => (each === group ? [at] : []))
        .filter((at) => !untyped(drafts[at] ?? blank))
      if (typed.length === 0) continue
      const refusals = stageRows(
        db,
        declaration,
        typed.map((at) => offeredOf(declaration, drafts[at] ?? blank, toISODate(today()))),
        data.declarations,
      ).refusals
      for (const each of refusals) {
        found.push({ row: typed[each.index] ?? 0, column: each.column, reason: each.reason })
      }
    }
    // Every cell at once, each said under it (M55 U5, D-545) — never the first
    // and then the next once it is put right.
    return [...found].sort((a, b) => a.row - b.row)
  }

  /** Write these foot rows as one batch, or write none of them and say why. */
  const commit = (
    drafts: readonly RowDraft[],
    groups: readonly number[],
    rows: readonly number[],
    dropped = 0,
  ): void => {
    if (drafts === spent.current) return
    const group = groups[rows[0] ?? -1]
    const others = foot.held.filter((each) => each !== group && groups.includes(each))
    const typed = rows.filter((at) => !untyped(drafts[at] ?? blank))
    if (typed.length === 0) {
      setFoot({ drafts, groups, held: others, refusals: judge(drafts, groups, others), dropped })
      return
    }
    const batch = stageRows(
      db,
      declaration,
      typed.map((at) => offeredOf(declaration, drafts[at] ?? blank, toISODate(today()))),
      data.declarations,
    )
    const refuse = (refusals: FootState['refusals']): void => {
      const held = group === undefined ? others : [...others, group]
      setFoot({
        drafts,
        groups,
        dropped,
        held,
        refusals: judge(drafts, groups, held, group === undefined ? undefined : { group, refusals }),
      })
    }
    if (batch.refusals.length > 0) {
      refuse(batch.refusals.map((each) => ({ row: typed[each.index] ?? 0, column: each.column, reason: each.reason })))
      return
    }
    // A write the batch's checks passed and the document still refused is a
    // refusal of the first row like any other, never an exception nobody sees.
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
      const said = describeTableError(declaration, error)
      refuse([{ row: typed[0] ?? 0, column: said.column, reason: said.reason }])
      return
    }
    spent.current = drafts
    const written = new Set(typed)
    const left = drafts.filter((_, at) => !written.has(at))
    const leftGroups = groups.filter((_, at) => !written.has(at))
    setFoot({
      drafts: left,
      groups: leftGroups,
      held: others,
      refusals: judge(left, leftGroups, others),
      dropped,
    })
  }

  const typeAt = (row: number, key: string, text: string): void => {
    const drafts = [...foot.drafts]
    const groups = [...foot.groups]
    while (drafts.length <= row) {
      drafts.push(blank)
      groups.push(nextGroup())
    }
    drafts[row] = withField(drafts[row] ?? blank, key, text)
    setFoot({
      ...foot,
      drafts,
      groups,
      refusals: foot.held.length === 0 ? [] : judge(drafts, groups, foot.held),
    })
  }

  // A row typed alone is its own batch; a pasted block is one batch, and a
  // fix to any row of it writes the whole block or none of it.
  const leave = (row: number): void => {
    const group = foot.groups[row]
    if (group === undefined) return
    commit(
      foot.drafts,
      foot.groups,
      foot.groups.flatMap((each, at) => (each === group ? [at] : [])),
    )
  }

  const paste = (row: number, column: number, text: string): void => {
    const laid = pasted(foot.drafts, declaration.columns, gridOf(text), row, column, blank)
    const group = nextGroup()
    const groups = laid.drafts.map((_, at) =>
      laid.touched.includes(at) ? group : (foot.groups[at] ?? nextGroup()),
    )
    commit(laid.drafts, groups, laid.touched, laid.dropped)
  }

  /**
   * Open the shape beside the sheet, or move it to another column — keeping
   * what was already changed, so two columns can be changed in one save.
   */
  const shape = (pick: (draft: FormatDraft) => { draft: FormatDraft; focus: ShapeFocus }): void => {
    const base = shaping?.draft ?? draftOf(declaration)
    const origin = shaping?.origin ?? originOf(base)
    setShaping({ ...pick(base), origin })
  }

  // **The answer, in words** (M64 U13, D-625): how many rows, and whether
  // they are right — the claims' verdict over every row, a row counted once at
  // its worst. A filter says how many of them it holds.
  const proof = data.proof
  // The claims' band is drawn once there is a claim to list (M64 U13).
  const hasClaims = declaration.identities.some((each) => each.expression.trim() !== '')
  const answer = [
    // A board and a list answer their own question first (M64 U14, D-626):
    // where each thing stands, and what is open and what is done.
    dashboard
      ? dashboardAnswer(t, dashboardBlocks(db, declaration.name).length)
      : board && data.board !== undefined
      ? boardAnswerOf(t, data.board.shape, data.board.rows)
      : list && data.list !== undefined
        ? listAnswer(t, data.list)
        : filtered && data.refusal === undefined
      ? t(countKey('formats.table.matching', data.total), { count: data.total, total: data.entries })
      : data.entries === 0
        ? t('formats.table.answerNone')
        : t(countKey('formats.table.answer', data.entries), { count: data.entries }),
    // What looks wrong without being asked (D-396) is part of *are they right?*
    ...(dashboard || data.audit.findings.length === 0
      ? []
      : [t(countKey('formats.table.lookWrong', data.audit.findings.length), { count: data.audit.findings.length })]),
    ...(data.entries === 0 || board || list || dashboard
      ? []
      : proof === undefined
        ? [t('formats.table.noClaims')]
        : proof.failed > 0
        ? [t(countKey('formats.table.fails', proof.failed), { count: proof.failed })]
        : proof.unchecked > 0
          ? [t(countKey('formats.table.uncheckedSome', proof.unchecked), { count: proof.unchecked })]
          : proof.proved > 0
            ? [t('formats.table.holds')]
            : []),
  ].join(' ')

  return (
    <div className="flex h-full">
    <div className="fc-view-enter flex min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-1.5 px-6 pt-5 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        {/* **The screen names itself with a heading** (M54 F2, WCAG 2.4.6), as
            Roadmap and Ready to start do; its table's name is machinery, never
            a person's (Words name the rule). */}
        <h1 className="m-0 text-title leading-tight font-medium">
          <Bidi>{declaration.title}</Bidi>
        </h1>
        <span className="flex flex-wrap items-center gap-2">
          {(declaration.ruleSets ?? []).map((each) => {
            const target = data.declarations.find((format) => format.name === each.target)
            // A pack's target is sorted by the pack, on its own write (D-269).
            // What it would change opens beside the rows, before it writes (D-273).
            return target === undefined || rowWriteRefusal(target) !== undefined || readOnly !== undefined ? null : (
              <Button
                key={each.name}
                variant="ghost"
                aria-pressed={applying?.set.name === each.name}
                onClick={() => setApplying(planRuleSet(db, declaration, each, target))}
              >
                {t('formats.table.applyRules', { name: each.name })}
              </Button>
            )
          })}
          {shownRollup === undefined && !dashboard && (
            <ColumnFilter
              db={db}
              declaration={declaration}
              declarations={data.declarations}
              filter={filter}
              onChange={setFilter}
            />
          )}
          {shownRollup === undefined && !dashboard && (
          // **The search is the box with the glass** (M64 F10, D-627), as the
          // entry list's is; the filter beside it is not boxed.
          <label className={`${FIELD} flex w-48 items-center gap-2 px-2 text-ink-secondary focus-within:border-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-accent`}>
          <ActionGlyph name="search" size={14} />
          <input
            ref={searchField}
            className="w-full min-w-0 border-0 bg-transparent p-0 text-body text-ink outline-none placeholder:text-ink-secondary"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('formats.rows.search')}
            aria-label={t('formats.rows.search')}
            title={t('formats.rows.searchHint')}
          />
          </label>
          )}
          {locked === undefined && (
            <IconAction label={t('formats.rows.read')} onClick={() => navigate(readPath(declaration.name))}>
              <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z" />
              <path d="M14 3v5h5" />
              <path d="M12 11v6" />
              <path d="m9 14 3 3 3-3" />
            </IconAction>
          )}
          {locked === undefined && (
          <Button
            variant="primary"
            icon="add"
            onClick={() => navigate(addPath)}
          >
            {t('formats.rows.add')}
          </Button>
          )}
        </span>
        </div>
        <p className="m-0 text-lede tabular-nums" aria-live="polite">
          {answer}
        </p>
        {/* **One line that keeps its place** (M64 U6's, D-618): what the table
            is — its columns, where it is read from — or, just after a delete,
            what went and its Undo. It swaps its words and never pushes the rows
            down under the pointer. */}
        <p className="m-0 flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1 text-caption text-ink-secondary tabular-nums">
          {deletedNote ?? (
            <>
              <span>
                {t(countKey('formats.table.columns', declaration.columns.length), { count: declaration.columns.length })}
                {data.total > PAGE ? ` · ${t('formats.table.showing', { count: PAGE })}` : ''}
              </span>
              {locked === undefined && <ReadersLine readers={data.readers} />}
              {locked !== undefined && readOnly === undefined && <span>{locked}</span>}
              {/* With no claim yet, the band that lists them is one action here (M64 U13). */}
              {!dashboard && !hasClaims && readOnly === undefined && (
                <button
                  type="button"
                  className="fc-text-action"
                  data-tour="claims"
                  onClick={() => shape((draft) => ({ draft, focus: { kind: 'ADDS_UP' } }))}
                >
                  {t('formats.table.addClaim')}
                </button>
              )}
            </>
          )}
        </p>
      </header>
      {/* **The format's one tab strip** (M53 U4, U1's mockup (a)): Table, Board
          and List, then the views a format has only when it has them, then its
          rollups — what the View menu held. A view of its own is a route, so it
          can be bookmarked; a rollup is a choice on the table's. */}
      {/* **A saved view is one of its tabs** (M54 F2): marked current while
          the address is the one it saved, and then no other tab is. */}
      <nav aria-label={t('formats.rows.views')} className="flex h-8 shrink-0 items-stretch gap-4 overflow-x-auto border-b border-hairline px-6">
        {[
          {
            label: t('formats.rows.tabs.table'),
            on: !board && !list && !dashboard && shownRollup === undefined && savedHere === undefined,
            go: () => {
              setView(undefined)
              if (board || list || dashboard) navigate(formatPath(declaration.name) + address)
            },
          },
          ...(hasBoard ? [{ label: t('formats.rows.tabs.board'), on: board && savedHere === undefined, go: () => navigate(boardPath(declaration.name) + address) }] : []),
          { label: t('formats.rows.tabs.list'), on: list && savedHere === undefined, go: () => navigate(listPath(declaration.name) + address) },
          ...(data.hasRoadmap ? [{ label: t('formats.rows.tabs.roadmap'), on: false, go: () => navigate(roadmapPath(declaration.name) + address) }] : []),
          ...(data.hasReady ? [{ label: t('formats.rows.tabs.ready'), on: false, go: () => navigate(readyPath(declaration.name) + address) }] : []),
          // An input view adds rows rather than showing them: the rail's, never a tab (D-535).
          ...saved
            .filter((each) => each.kind !== INPUT_KIND)
            .map((each) => ({ label: each.name, on: savedHere === each.name, go: () => undefined, saved: each })),
          ...(declaration.rollups ?? []).map((each) => ({
            label: rollupWords(each.name),
            on: shownRollup === each.name,
            // **One click** (M54 F2): from another view the rollup rides the
            // navigation, where setting it first was lost to the new route.
            go: () => {
              if (board || list || dashboard) navigate(formatPath(declaration.name) + address, { state: { rollup: each.name } })
              else setView(each.name)
            },
          })),
          // **Its dashboard, last** (M53 U7, D-521): the format still opens on Table.
          // **The format's +** (M55 U3, D-535): one place to make its views, before Dashboard's hairline.
          ...(readOnly === undefined ? [{ label: t('formats.rows.tabs.new'), on: false, go: () => undefined, plus: true }] : []),
          { label: t('formats.rows.tabs.dashboard'), on: dashboard, go: () => navigate(dashboardPath(declaration.name)), apart: true },
        ].map((tab) => (
          <Fragment key={`${'apart' in tab ? 'apart ' : 'saved' in tab ? 'saved ' : ''}${tab.label}`}>
            {'apart' in tab && <span aria-hidden className="my-2 w-px shrink-0 bg-hairline" />}
            {'plus' in tab ? (
              <FormatPlus
                input={locked === undefined}
                onPick={(pick) => {
                  if (pick === 'input') navigate(inputPath(declaration.name, undefined) + address)
                  else setMaking(pick === 'view' ? newView(declaration) : newChart(declaration))
                }}
              />
            ) : 'saved' in tab && tab.saved !== undefined ? (
              <SavedTab
                view={tab.saved}
                on={tab.on}
                onGo={() => navigate(savedViewPath(declaration.name, tab.saved.kind, tab.saved.address, tab.saved.name))}
              />
            ) : (
              <button
                type="button"
                aria-current={tab.on ? 'page' : undefined}
                onClick={tab.on ? undefined : tab.go}
                className={`${TAB_LABEL} ${tab.on ? TAB_ON : TAB_OFF}`}
              >
                <Bidi>{tab.label}</Bidi>
              </button>
            )}
          </Fragment>
        ))}
      </nav>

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
        <Centered>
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
            const base = shaping?.draft ?? draftOf(declaration)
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

      {(foot.refusals.length > 0 || foot.dropped > 0) && shownRollup === undefined && (
        <div className="fc-pop-enter shrink-0 border-t border-hairline px-6 py-2 text-caption" role="status">
          {foot.refusals.length > 0 && (
            // Each cell's sentence is under the cell (M55 U5, D-545); this line
            // counts them, and says in full what is about a row as a whole.
            <p className="text-negative" data-tour="refusal">
              <span className="font-medium">{t('formats.rows.nothingWritten')}</span>
              {cellsToPutRight(foot.refusals, t)}
              {foot.refusals
                .filter((each) => each.column === undefined)
                .map((each, at) => (
                  <span key={at}>
                    {' '}
                    <Phrase
                      text={t('formats.rows.footRow')}
                      parts={{
                        row: String(data.rows.length + 1 + each.row),
                        reason: <Bidi>{screenWords(each.reason, declaration)}</Bidi>,
                      }}
                    />
                  </span>
                ))}
            </p>
          )}
          {foot.dropped > 0 && (
            <p className="text-ink-secondary">
              {t(countKey('formats.rows.dropped', foot.dropped), { count: foot.dropped })}
            </p>
          )}
        </div>
      )}

    </div>

      {/* **Beside the rows, never under them** (M64 U13, D-625, after D-617):
          the shape being changed — a column, the claims, the order — the view
          or chart being made from the +, and what applying a rule set would
          change. One panel, replaced rather than stacked; the sheet stays where
          it was, and the column being shaped stays in sight beside it. */}
      {shaping !== undefined && shaped !== undefined ? (
        <SidePanel
          title={<Phrase text={t('formats.table.shapePanel')} parts={{ title: <Bidi>{declaration.title}</Bidi> }} />}
          onClose={() => setShaping(undefined)}
        >
          {/* Form or Typed, on one draft (M65 U7, D-656). */}
          <TypedShape
            stored={declaration}
            all={data.declarations}
            panel={{
              docked: true,
              draft: shaping.draft,
              focus: shaping.focus,
              origin: shaping.origin,
              others: data.declarations.filter((each) => each.name !== declaration.name),
              units: data.units,
              currency: {
                code: data.currency,
                onChange: (code) => mutate((database) => void setDocumentCurrency(database, code)),
              },
              entries: data.entries,
              problems: shaped.problems,
              plan: shaped.plan,
              changed: shaped.changed,
              followed: shaped.followed,
              order: shaped.order,
              onShape: (next) => setShaping((was) => (was === undefined ? was : { ...was, ...next })),
              onCancel: () => setShaping(undefined),
              // The one export a screen has had since the walk carried it (D-219).
              onCopy: () => {
                void navigator.clipboard?.writeText(write(shaped.next))
              },
              onSave: () => {
                const { next, renames } = shaped
                setShaping(undefined)
                // A column the order or a foot draft names may be gone or renamed.
                setOrder(undefined)
                setFoot(EMPTY_FOOT)
                mutate((database) => {
                  adoptFormat(database, next, Date.now(), renames)
                })
              },
            }}
          />
        </SidePanel>
      ) : making !== undefined ? (
        <SidePanel
          title={t(making.what === 'view' ? 'formats.table.viewPanel' : 'formats.table.chartPanel')}
          onClose={() => setMaking(undefined)}
        >
          {making.what === 'view' ? (
            <ViewForm
              db={db}
              formats={[declaration]}
              declarations={data.declarations}
              blocks={[]}
              document={false}
              dashboard={declaration.name}
              day={toISODate(today())}
              making={making}
              onMaking={setMaking}
              onPlace={placeMade}
              place={false}
            />
          ) : (
            <ChartForm
              db={db}
              formats={[declaration]}
              declarations={data.declarations}
              blocks={[]}
              document={false}
              dashboard={declaration.name}
              making={making}
              onMaking={setMaking}
              onPlace={placeMade}
              place={false}
            />
          )}
        </SidePanel>
      ) : applying !== undefined ? (
        <SidePanel
          title={t('formats.table.applyPanel', { name: applying.set.name })}
          onClose={() => setApplying(undefined)}
        >
          <ApplyRulesPlan
            plan={applying}
            onCancel={() => setApplying(undefined)}
            onApply={() => {
              const { set, target } = applying
              setApplying(undefined)
              mutate((database) => {
                applyRuleSet(database, declaration, set, target)
              })
            }}
          />
        </SidePanel>
      ) : null}
    </div>
  )
}

/** The rollup a dashboard's block asked its format's page to open on (M53 U7), or nothing. */
function rollupAsked(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const rollup = (state as { readonly rollup?: unknown }).rollup
  return typeof rollup === 'string' ? rollup : undefined
}


/** The time of day as the bar says a write happened: `09:41`. */
function clockNow(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/**
 * How many rows the screen draws at once.
 *
 * A cap rather than a pager, and it is honest about what it is: a row costs a
 * fold per aggregate, so an uncapped table over a format with a total on it is
 * a query count linear in the rows. The search box is the way past it, and it
 * is the filter the repository already had (`RowQuery.search`).
 */
const PAGE = 200

/**
 * How many rows a board draws (M27 U3). Higher than the sheet's cap: a board
 * folds no aggregate per row, and a lane cut short is a lane that lies about
 * what is in it — so it says so above the lanes rather than quietly.
 */
const BOARD_PAGE = 1000

/** A format's board, or nothing when it has no enum to lay lanes by. */
function boardData(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  query: RowQuery,
) {
  const shape = boardOf(declaration.columns, boardSettings(db, declaration.name))
  if (shape === undefined) return undefined
  const rows = listRows(db, declaration, { ...query, limit: BOARD_PAGE })
  const total = countRows(db, declaration, query)
  return {
    shape,
    rows,
    capped: total > rows.length ? total : undefined,
    labels: linkLabels(db, rows, declaration, declarations),
  }
}

/**
 * Which column the table is in the order of.
 *
 * **It needs a default and the default cannot be the row's id.** `listRows`
 * orders by `id` when nobody says otherwise, which is right for a repository —
 * it is the one column every declared table has — and useless on a screen,
 * because an id here is a UUID and a table in UUID order is a table in no order
 * at all. So the first text column, which is what every format written against
 * this engine has been using as a name since D-216 — and since M22 U1 the
 * language does have a word for it: `labelColumn`, the same one a link is read
 * back through. This comment used to end "without the language having a word
 * for it", which is how the fourth copy of the rule got written.
 */
function defaultOrder(declaration: FormatDeclaration): Order | undefined {
  const first = labelColumn(declaration)
  return first === undefined ? undefined : { column: first.name, descending: false }
}

/**
 * **The order the table is in: the address's, when it names a column the
 * format has** (M42 F14) — stored or worked out — and the default otherwise:
 * a bookmark kept from before a column was renamed sorts by the name, not by id.
 */
function sortOf(declaration: FormatDeclaration, order: Order | undefined): Order | undefined {
  if (order === undefined) return defaultOrder(declaration)
  const named = (each: { readonly name: string }): boolean => each.name === order.column
  return declaration.columns.some(named) || (declaration.derived ?? []).some(named) ? order : defaultOrder(declaration)
}

/** One cell, or one row, of the foot that stops a write — and why (M55 U5, D-545). */
type FootProblem = FootRefusal & { readonly reason: string }

/** " Two cells to put right, each said under it." — or nothing when every problem is a row's. */
function cellsToPutRight(refusals: readonly FootProblem[], t: Translate): string {
  const cells = refusals.filter((each) => each.column !== undefined).length
  if (cells === 0) return ''
  return ` ${t(countKey('formats.rows.cellsToPutRight', cells), { count: cells })}`
}

/** The foot's drafts, the batch each belongs to, and every refusal. */
interface FootState {
  readonly drafts: readonly RowDraft[]
  readonly groups: readonly number[]
  readonly refusals: readonly FootProblem[]
  /** The batches left and refused, by group, until they are written (M29 F2). */
  readonly held: readonly number[]
  /** Cells a paste had past the last column. */
  readonly dropped: number
}

const EMPTY_FOOT: FootState = { drafts: [], groups: [], refusals: [], held: [], dropped: 0 }

/** Empty rows at the foot, at the least. */
const FOOT_ROWS = 3

let groupCount = 0
/** A batch's name. Only ever compared for equality, inside one screen. */
function nextGroup(): number {
  groupCount += 1
  return groupCount
}

/**
 * What the formats screen hands this one when a declaration it read in names a
 * format the document already has (M29 U1): the declaration, to open as a
 * change. Location state, so nothing about it lives in the document.
 */
export interface ImportedShape {
  readonly imported: FormatDeclaration
}

/** The format's shape while it is being changed, and each column's name when it opened. */
interface Shaping {
  readonly draft: FormatDraft
  readonly focus: ShapeFocus
  readonly origin: ReadonlyMap<string, string>
}

/**
 * What applying a rule set would change, before it does (M25 E4, D-273) — the
 * same counts `apply_rules` prints on its dry run.
 */
function ApplyRulesPlan({
  plan,
  onCancel,
  onApply,
}: {
  plan: RuleSetPlan
  onCancel: () => void
  onApply: () => void
}) {
  const t = useT()
  const rows = (count: number): string => t(countKey('formats.rows.applyRows', count), { count })
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-body">
        <Phrase
          text={t('formats.rows.applyPlan')}
          parts={{
            set: (
              <span className="font-medium">
                <Bidi>{plan.set.name}</Bidi>
              </span>
            ),
            rows: rows(plan.rows),
            target: <Bidi>{plan.target.title}</Bidi>,
            changes: rows(plan.changes.length),
            unmatched: rows(plan.unmatched),
            kept: rows(plan.kept),
          }}
        />
        {plan.ties.length > 0 && <> {t('formats.rows.applyTies', { ties: rows(plan.ties.length) })}</>}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onApply} disabled={plan.changes.length === 0}>
          {t('formats.table.apply')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('formats.table.cancel')}
        </Button>
      </div>
    </div>
  )
}

/** What a row is called, as a delete names it: its first column with something in it, else its id. */
function rowName(declaration: FormatDeclaration, row: StoredRow): string {
  // Its name first — its first text column, what every list calls it by — then anything it has.
  const named = labelColumn(declaration)
  const name = named === undefined ? '' : cellText(readValue(named, row))
  if (name !== '') return name
  return (
    declaration.columns.map((column) => cellText(readValue(column, row))).find((text) => text !== '') ?? row.id
  )
}

/**
 * One row's identities, judged through the join.
 *
 * `verdictsOf` alone would be cheaper and would be wrong for any identity that
 * names a total: it would say `unchecked` on this screen for a row a
 * conversation reports as `proved`. See the head of this file.
 */
function foldedVerdicts(
  db: Parameters<typeof inputsWithAggregates>[0],
  declaration: FormatDeclaration,
  row: StoredRow,
  formats: Parameters<typeof inputsWithAggregates>[3],
  units: Parameters<typeof inputsWithAggregates>[4],
): readonly RowVerdict[] {
  if (declaration.identities.length === 0) return []
  const inputs = inputsWithAggregates(db, declaration, row, formats, units)
  return declaration.identities.map((identity) => ({
    identity,
    verdict: evaluateIdentity(identity, inputs, units),
  }))
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center px-6 text-center text-ink-secondary">
      <p className="max-w-prose">{children}</p>
    </div>
  )
}

/**
 * **What the entry's ways measure against, over the page of rows** (D-402): the
 * largest figure of each number column and worked-out figure — a percent's in
 * percent, a quantity's in the one unit it is shown in — and that one unit.
 */
function entryMeasures(
  declaration: FormatDeclaration,
  rows: readonly StoredRow[],
  worked: ReadonlyMap<string, readonly RowDerived[]>,
  units: UnitTable,
): { largest: ReadonlyMap<string, number>; oneUnit: ReadonlyMap<string, string> } {
  const largest = new Map<string, number>()
  const oneUnit = new Map<string, string>()
  const keep = (name: string, figure: number | undefined): void => {
    if (figure === undefined || !Number.isFinite(figure)) return
    largest.set(name, Math.max(largest.get(name) ?? figure, figure))
  }
  for (const column of declaration.columns) {
    if (column.type === 'quantity') {
      const read = rows.map((row) => readValue(column, row))
      const amounts = read.flatMap((value) =>
        typeof value === 'object' && value !== null && 'amount' in value ? [value] : [],
      )
      const into = oneUnitOf(column.unit, amounts.map((each) => each.unit))
      if (into === undefined) continue
      oneUnit.set(column.name, into)
      for (const each of amounts) {
        const converted = each.unit === into ? { value: each.amount } : convert(units, each.amount, each.unit, into)
        if ('value' in converted) keep(column.name, converted.value)
      }
      continue
    }
    if (!['integer', 'real', 'decimal', 'percent'].includes(column.type)) continue
    for (const row of rows) {
      const value = readValue(column, row)
      if (typeof value === 'number' || typeof value === 'string') keep(column.name, figureOf(column, String(value)))
    }
  }
  for (const derived of worked.values()) {
    for (const each of derived) {
      if (each.value.kind !== 'NUMBER') continue
      keep(each.compiled.declaration.name, isPercentFigure(each, declaration.columns) ? each.value.value * 100 : each.value.value)
    }
  }
  return { largest, oneUnit }
}

/** The rows one row's links name, as words a card or a list draws (D-402). */
function linkedRows(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  row: StoredRow,
  t: Translate,
): ReadonlyMap<string, LinkedRow> {
  const lines = entryLinked(db, declaration, declarations, row)
  const labels = new Map([...lines].map(([id, line]) => [id, linkedRowOf(line, new Map(), t).name]))
  return new Map([...lines].map(([id, line]) => [id, linkedRowOf(line, labels, t)]))
}

/** A problem with an entry, at its field — or about the row, when `column` is nothing (M55 U5, D-545). */
export interface EntryProblem {
  readonly column: string | undefined
  readonly reason: string
}

/**
 * A sentence said under its own field, without the field's name in front —
 * `milestone: no milestone is called "M9".` reads `No milestone is called "M9".`
 * there (M55 U5, D-545).
 */
function atItsField(reason: string, column: string | undefined): string {
  if (column === undefined || !reason.startsWith(`${column}: `)) return reason
  const rest = reason.slice(column.length + 2)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Every problem as one line, or nothing when there is none. */
function joined(problems: readonly EntryProblem[]): string | undefined {
  return problems.length === 0 ? undefined : problems.map((each) => each.reason).join(' ')
}

/** A refusal as the screen says it: the conversation's keys and tool names left out (M33 U2). */
function spoken(reason: string | undefined, declaration: FormatDeclaration): string | undefined {
  return reason === undefined ? undefined : screenWords(reason, declaration)
}
