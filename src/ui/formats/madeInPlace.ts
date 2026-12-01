import type { Database } from 'sql.js'

import { err, ok, type Result } from '@/core/result.ts'
import { inTransaction } from '@/data/db/database.ts'
import { heldAs, type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { adoptFormat } from '@/data/repositories/formatRepository.ts'
import { savedView, saveView, setDashboardBlocks } from '@/data/repositories/formatViewRepository.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { parseClockWords } from '@/domain/format/clock.ts'
import { DECLARATION_LANGUAGE, type ColumnDeclaration, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { declarationProblems } from '@/domain/format/declarationProblems.ts'
import { parseFigureRange } from '@/domain/format/figureRange.ts'
import { declarationChangeRefusal } from '@/domain/format/owner.ts'
import { parseRollup, type RollupDeclaration } from '@/domain/format/rollup.ts'
import { sameBlock, type DashboardBlock } from '@/domain/format/view/dashboard.ts'
import { savedAddress, savedNameRefusal, SAVED_ADDRESS_LONGEST } from '@/domain/format/view/saved.ts'

import { translate } from '@/i18n/catalogue.ts'
import type { Translate } from '@/i18n/current.ts'

import { summableColumns } from './dashboard.ts'
import { Format } from '@/domain/format/format.ts'

/** The refusals say their words with a `t` (M64 F36); left out, English — what a conversation reads. */
const english: Translate = (key, parts) => translate('en', key, parts)

/**
 * **A dashboard makes the view or the chart it needs in place** — M53 F2,
 * D-525, amending D-521. *Add a block* offers *New view* and *New chart*
 * beside the saved views and rollups already there, and each is made and
 * placed in one step: a saved view and its block, or a rollup declared on its
 * format and its chart's block.
 *
 * **No new write**: a view is saved by `saveView` (D-520, `arrange_views
 * view:saved`), a rollup declared by `adoptFormat` over the format with it
 * added (the format's own edit, and `extend_format rollups`), and a block placed
 * by `setDashboardBlocks` (`arrange_views view:dashboard`). Here they are judged
 * first and written together, so a refusal writes neither.
 */

/** The kinds *New view* makes: a list, a table or a board (the maintainer, 2026-10-22). */
export const MADE_KINDS = ['list', 'table', 'board'] as const

export type MadeKind = (typeof MADE_KINDS)[number]

/** A view being made: of which format, in which kind, holding which address, under which name. */
export interface ViewMade {
  readonly dashboard: string | undefined
  readonly format: string
  readonly kind: MadeKind
  readonly name: string
  /** The filter, order and columns as the address spells them — `?due=today&order:due=ascending`. */
  readonly address: string
}

/** Why a view cannot be made and placed as asked, or nothing. */
export function viewRefusal(
  db: Database,
  declaration: FormatDeclaration,
  blocks: readonly DashboardBlock[],
  made: ViewMade,
  t: Translate = english,
): string | undefined {
  const refused = savedNameRefusal(made.name)
  if (refused !== undefined) return refused
  // A name taken is refused here, never written over: *Save this view* offers
  // the replace, and a view picked from the list is placed as it stands.
  if (savedView(db, made.format, made.name) !== undefined) {
    return t('dashboards.refuse.viewTaken', { format: declaration.title, name: made.name })
  }
  if (blocks.some((each) => sameBlock(each, made))) return t('dashboards.make.taken', { name: made.name })
  if (savedAddress(made.address).length > SAVED_ADDRESS_LONGEST) {
    return t('dashboards.refuse.addressLong', { count: SAVED_ADDRESS_LONGEST })
  }
  return undefined
}

/** The block a made view is placed as. */
export function viewBlock(made: ViewMade): DashboardBlock {
  return { dashboard: made.dashboard, format: made.format, kind: 'saved', name: made.name, address: '' }
}

/**
 * **Save the view and place it, together** — the saved view (D-520), then the
 * dashboard's blocks with its own at the end. Both or neither.
 */
export function makeView(db: Database, blocks: readonly DashboardBlock[], made: ViewMade, place = true): void {
  inTransaction(db, () => {
    saveView(db, { format: made.format, name: made.name, kind: made.kind, address: made.address })
    // Made from a format's + (M55 U3), it is saved and placed nowhere.
    if (place) setDashboardBlocks(db, made.dashboard, [...blocks, viewBlock(made)])
  })
}

/* ------------------------------------------------------------- the chart */

/** A chart being made: a count or a sum, by month of which column, per which link, under which filter. */
export interface ChartMade {
  readonly dashboard: string | undefined
  readonly format: string
  /** The number or money column summed; absent is a count of the rows. */
  readonly sum: string | undefined
  /** The date column whose month a row falls in — or a month column, read as it is. */
  readonly period: string | undefined
  /** A link column the figure is per, as well as per month. */
  readonly by: string | undefined
  readonly filter: RowFilter
  /** What the person called it: `Done by month`. */
  readonly name: string
}

/** The columns a chart's month comes from: a date's month, or a month column. */
export function periodColumns(declaration: FormatDeclaration): readonly ColumnDeclaration[] {
  return declaration.columns.filter((each) => each.type === 'date' || each.type === 'month')
}

/** The links a chart's figure may be per. */
export function linkColumns(declaration: FormatDeclaration): readonly ColumnDeclaration[] {
  return declaration.columns.filter((each) => each.type === 'link')
}

/** The columns a chart's filter can hold: a rollup's filter is an enum's, a yes-or-no's or a date's window. */
export function chartFilterColumns(declaration: FormatDeclaration): readonly ColumnDeclaration[] {
  return declaration.columns.filter((each) => each.type === 'enum' || each.type === 'boolean' || each.type === 'date')
}

/**
 * The name a rollup is declared under, from what the person typed:
 * `Done by month` is `done_by_month`. A name with nothing left once folded —
 * Hebrew, say — is kept as typed, so the declaration says why it will not do.
 */
export function rollupName(words: string): string {
  const folded = words
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return folded === '' ? words.trim() : folded
}

/** The refusal when a chart has several dates its month could be of and none is chosen: said at *By month of*. */
export const PERIOD_UNSAID = english('dashboards.refuse.period')

/** `PERIOD_UNSAID` in the language `t` says. */
export function periodUnsaid(t: Translate = english): string {
  return t('dashboards.refuse.period')
}

/** A member as a rollup's filter writes it: quoted when it holds a space, a comma or a quote. */
function memberWord(value: string): string {
  return /[\s,"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value
}

/** Whether a held value is the empty cell. */
function isEmptyHeld(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

/**
 * **A filter as a rollup's `where`** — `state is done and due is within 14
 * days` — or why it cannot be one. A rollup's filter (D-260) holds an enum to
 * its members, a yes-or-no, a cell empty or not, and a date to a window around
 * today (D-472); it searches nothing and holds no range.
 */
export function chartWhere(filter: RowFilter, t: Translate = english): Result<string, string> {
  if ((filter.search?.trim() ?? '') !== '') {
    return err(t('dashboards.refuse.search'))
  }
  const parts: string[] = []
  for (const [column, value] of Object.entries(filter.match ?? {})) {
    if (typeof value === 'string' && parseClockWords(value) !== undefined) {
      parts.push(`${column} is ${value.trim().replace(/\s+/g, ' ').toLowerCase()}`)
      continue
    }
    if (typeof value === 'string' && parseFigureRange(value) !== undefined) {
      return err(t('dashboards.refuse.range', { column }))
    }
    const { values, not } = heldAs(value)
    const turned = not ? 'not ' : ''
    const empties = values.filter(isEmptyHeld)
    const members = values
      .filter((each) => !isEmptyHeld(each))
      .map((each) => (each === true || each === 1 || each === '1' ? 'true' : each === false || each === 0 || each === '0' ? 'false' : String(each)))
    if (empties.length > 0 && members.length > 0) {
      return err(t('dashboards.refuse.emptyAndValues', { column }))
    }
    if (empties.length > 0) parts.push(`${column} is ${turned}empty`)
    else if (members.length === 1) parts.push(`${column} is ${turned}${memberWord(members[0] ?? '')}`)
    else if (members.length > 1) parts.push(`${column} is ${turned}one of ${members.map(memberWord).join(', ')}`)
  }
  return ok(parts.join(' and '))
}

/** The rollup a chart declares — `count by month of done_on where state is done` — or why none. */
function chartRollup(declaration: FormatDeclaration, made: ChartMade, t: Translate = english): Result<RollupDeclaration, string> {
  if (made.sum !== undefined && !summableColumns(declaration).some((each) => each.name === made.sum)) {
    return err(t('dashboards.refuse.noSum', { format: declaration.title, column: made.sum }))
  }
  const period = periodColumns(declaration).find((each) => each.name === made.period)
  if (period === undefined) {
    return err(periodColumns(declaration).length === 0 ? t('dashboards.refuse.noPeriod', { format: declaration.title }) : periodUnsaid(t))
  }
  const where = chartWhere(made.filter, t)
  if (!where.ok) return where
  const text = [
    made.sum === undefined ? 'count' : `sum of ${made.sum}`,
    'by',
    period.type === 'date' ? `month of ${period.name}` : period.name,
    ...(made.by === undefined ? [] : ['and', made.by]),
    ...(where.value === '' ? [] : ['where', where.value]),
  ].join(' ')
  return parseRollup(rollupName(made.name), text)
}

/** A chart judged and ready to write: the format with its rollup added, and the chart's block. */
interface ChartPlan {
  readonly after: FormatDeclaration
  readonly rollup: RollupDeclaration
  readonly block: DashboardBlock
}

/**
 * **A chart, judged as the format's own edit is** — the declaration with the
 * rollup added, checked against the other formats and the units as
 * `extend_format` checks it, and a pack's format kept as the pack declared it.
 */
export function chartPlan(
  db: Database,
  declarations: readonly FormatDeclaration[],
  blocks: readonly DashboardBlock[],
  made: ChartMade,
  t: Translate = english,
): Result<ChartPlan, string> {
  const before = declarations.find((each) => each.name === made.format)
  if (before === undefined) return err(t('dashboards.said.notDeclared', { format: made.format }))
  const rollup = chartRollup(before, made, t)
  if (!rollup.ok) return rollup
  if (blocks.some((each) => each.format === before.name && each.name === rollup.value.name)) {
    return err(t('dashboards.make.taken', { name: rollup.value.name }))
  }
  const after: FormatDeclaration = {
    ...before,
    language: DECLARATION_LANGUAGE,
    rollups: [...(before.rollups ?? []), rollup.value],
  }
  const problems = declarationProblems(
    Format.of(after),
    declarations.filter((each) => each.name !== before.name).map((each) => Format.of(each)),
    listUnits(db),
  )
  if (problems.length > 0) return err(problems.map((each) => each.message).join(' '))
  const owned = declarationChangeRefusal(Format.of(before), after)
  if (owned !== undefined) return err(owned)
  return ok({
    after,
    rollup: rollup.value,
    block: { dashboard: made.dashboard, format: before.name, kind: 'rollup', name: rollup.value.name, address: '' },
  })
}

/**
 * **Declare the rollup and place its chart, together** — `adoptFormat` over
 * the format with it added, then the dashboard's blocks with its chart at the
 * end. Both or neither: a document that stopped agreeing between the plan and
 * now throws its refusal, and nothing is written.
 */
export function makeChart(db: Database, blocks: readonly DashboardBlock[], plan: ChartPlan, place = true): void {
  inTransaction(db, () => {
    const adopted = adoptFormat(db, plan.after, Date.now())
    if (adopted.refusals.length > 0) throw new Error(adopted.refusals.map((each) => each.detail).join(' '))
    if (place) setDashboardBlocks(db, plan.block.dashboard, [...blocks, plan.block])
  })
}
