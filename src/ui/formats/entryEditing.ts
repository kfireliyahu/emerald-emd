/**
 * **The entry the route names, and the draft judged** — the bodies of the
 * format screen's two entry memos, moved out of screens/FormatRows.tsx as plain
 * functions (M67 U18, D-725): the screen keeps its `useMemo`s, keyed on the
 * document's `revision`, and calls these from them.
 */

import type { Database } from 'sql.js'
import { toISODate } from '@/core/time.ts'
import { aggregatesOf, danglingLinks, inputsFor } from '@/data/repositories/formatJoinRepository.ts'
import { derivedOf } from '@/data/repositories/formatDerivedRepository.ts'
import { type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { entryLinks } from '@/data/repositories/formatLinkViewRepository.ts'
import { readRow, repeatedValues, tableRefusals } from '@/data/repositories/formatRowRepository.ts'
import { withRules } from '@/data/repositories/formatRuleRepository.ts'
import { inputsWithTotals } from '@/domain/format/aggregate.ts'
import { isLinkType } from '@/domain/format/declaration.ts'
import { Format } from '@/domain/format/format.ts'
import { evaluateIdentity } from '@/domain/format/identity.ts'
import {
  brokenConstraints,
  coerceProblems,
  coerceRow,
  coerceValue,
  identityInputsOf,
  selfLinks,
  type RowVerdict,
  type StoredRow,
} from '@/domain/format/row.ts'
import { blankDraft, draftOfRow, isEmpty, offeredOf, type RowDraft } from '@/domain/format/rowDraft.ts'
import { entryNeedsEach, entryOrder } from '@/domain/format/view/entry.ts'
import { type Translate } from '@/i18n/current.ts'
import { atItsField, type EntryProblem, joined, linkedRows, spoken } from '@/ui/formats/entryMeasures.ts'
import { type LinkedRow } from '@/ui/formats/LinkViews.tsx'
import { newRowDefaults, typedOf } from '@/ui/formats/savedView.ts'
import { type SheetData } from '@/ui/formats/sheetData.ts'
import { type entryCame, NEW_ENTRY } from '@/ui/nav.ts'
import { today } from '@/ui/today.ts'

/** What has been typed on an entry page and not written, by the entry it is for. */
export interface Typed {
  readonly key: string
  readonly draft: RowDraft
}

/**
 * **The entry the route names** (M26 U6), as a draft: what was typed on its
 * page if anything was, and otherwise the stored row — or, for `new`, a blank
 * one carrying the last entry's currency and unit, as the foot does. An id
 * this format has no row for is `MISSING`, and the page goes back to the sheet.
 */
export function entryEditingOf(
  db: Database,
  data: SheetData,
  entry: string,
  typed: Typed | undefined,
  filter: RowFilter,
  t: Translate,
  came: ReturnType<typeof entryCame>,
) {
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
              ...blankDraft(Format.of(declaration), data.rows[data.rows.length - 1]?.row, data.currency),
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
    draft: typed?.key === key ? typed.draft : draftOfRow(Format.of(declaration), row),
    stored: draftOfRow(Format.of(declaration), row),
    // Read for this row, not looked up among the ones the sheet drew: a row
    // past the cap or outside a search has its totals too.
    aggregates: aggregatesOf(db, declaration, row, data.formats, data.units),
    derived: derivedOf(db, declaration, [row], data.formats, data.units, toISODate(today())).get(row.id) ?? [],
    // What names it, one hop — the page's, before the two were one (D-401).
    named: entryLinks(db, declaration, data.declarations, row.id),
    // What its own links name, for a card or a list to draw (D-402).
    linked: linkedRows(db, declaration, data.declarations, row, t),
  }
}

/** The entry being edited, or `MISSING`, or nothing when the route names no entry. */
export type EntryEditing = ReturnType<typeof entryEditingOf>

/**
 * The draft, coerced — on every keystroke, because a refusal is useful while
 * it is being caused rather than after.
 *
 * The verdicts come off the same cells that would be stored, so what the panel
 * says the row proves is what the row will prove.
 */
export function judgeDraft(
  db: Database,
  data: SheetData,
  editing: EntryEditing | undefined,
  filter: RowFilter,
  draft: RowDraft,
  fresh?: RowDraft,
) {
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
  const offered = offeredOf(Format.of(declaration), draft, day)
  const touched = existing === undefined ? typedOf(declaration, draft, fresh ?? newRowDefaults(db, declaration, filter, day)) : offered
  if (isEmpty(touched)) {
    if (problems.length === 0) say(undefined, 'Nothing has been filled in yet.')
    return { ...none, problems, problem: joined(problems) }
  }
  const typed = coerceRow(Format.of(declaration), offered, data.units)
  if (!typed.ok) {
    for (const each of coerceProblems(Format.of(declaration), offered, data.units)) say(each.column, each.reason)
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
  for (const reason of brokenConstraints(Format.of(declaration), coerced.value)) say(undefined, reason)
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
  const inputs = inputsWithTotals(hopped ?? identityInputsOf(Format.of(declaration), staged), aggregates)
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
