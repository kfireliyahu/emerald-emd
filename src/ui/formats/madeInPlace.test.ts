/**
 * **A dashboard makes the view or chart it needs in place** — M53 F2, D-525.
 *
 * The done-test on the synthetic task format: *Due today* and *Done by month*
 * made from the dashboard's *Add a block*, each in one step — a saved view and
 * its block, a rollup declared on the format and its chart's block — and the
 * view then in the rail like any other (the rail lists `savedViews`).
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import type { Database } from 'sql.js'
import { describe, expect, it } from 'vitest'

import { createDatabase } from '@/data/db/database.ts'
import { adoptFormat, listDeclarations, listFormats } from '@/data/repositories/formatRepository.ts'
import { runRollup } from '@/data/repositories/formatRollupRepository.ts'
import { insertRows } from '@/data/repositories/formatRowRepository.ts'
import { dashboardBlocks, savedViews } from '@/data/repositories/formatViewRepository.ts'
import { column, DECLARATION_LANGUAGE, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { rollupText } from '@/domain/format/rollup.ts'

import { canonicalAddress, filterAddress } from './addressFilter.ts'
import { translate } from '@/i18n/catalogue.ts'
import type { Translate } from '@/i18n/current.ts'

import { blockGone, blockTitle, blockWhat, filterWords, rollupSentence, rollupWords } from './dashboard.ts'
import { ChartForm, type ChartMaking } from './MakeBlock.tsx'
import { chartPlan, chartWhere, makeChart, makeView, PERIOD_UNSAID, rollupName, viewRefusal, type ViewMade } from './madeInPlace.ts'

const NOW = Date.UTC(2026, 9, 22)

const TASK: FormatDeclaration = {
  language: DECLARATION_LANGUAGE,
  name: 'task',
  title: 'Task',
  notes: '',
  columns: [
    column('title', 'text', { required: true }),
    column('due', 'date'),
    column('state', 'enum', { values: ['open', 'done'] }),
    column('done_on', 'date'),
    column('estimate', 'integer', { unit: 'h' }),
  ],
  identities: [],
  aggregates: [],
  nothingMustHold: true,
}

async function withTasks() {
  const db = await createDatabase()
  expect(adoptFormat(db, TASK, NOW).refusals).toEqual([])
  insertRows(db, TASK, [
    { title: 'Call the bank', due: '2026-10-22', state: 'open', estimate: 1 },
    { title: 'File the receipts', due: '2026-10-30', state: 'open', estimate: 2 },
    { title: 'Renew the lease', due: '2026-09-01', state: 'done', done_on: '2026-09-03', estimate: 3 },
    { title: 'Book the dentist', due: '2026-10-01', state: 'done', done_on: '2026-10-02', estimate: 1 },
  ])
  return db
}

const DUE_TODAY: ViewMade = {
  dashboard: 'task',
  format: 'task',
  kind: 'list',
  name: 'Due today',
  address: canonicalAddress(filterAddress({ match: { due: 'today' } }, { order: { column: 'due', descending: false } })),
}

describe('New view, in Add a block (M53 F2)', () => {
  it('saves the view and places its block in one step, and the rail lists it', async () => {
    const db = await withTasks()
    expect(viewRefusal(db, TASK, [], DUE_TODAY)).toBeUndefined()
    makeView(db, [], DUE_TODAY)

    // The rail lists a format's saved views — this one among them.
    expect(savedViews(db, 'task')).toEqual([{ format: 'task', name: 'Due today', kind: 'list', address: DUE_TODAY.address }])
    const blocks = dashboardBlocks(db, 'task')
    expect(blocks).toEqual([{ dashboard: 'task', format: 'task', kind: 'saved', name: 'Due today', address: '' }])
    expect(blockGone(db, blocks[0]!, listDeclarations(db))).toBeUndefined()
  })

  it('places it after the blocks already there, on the document’s dashboard too', async () => {
    const db = await withTasks()
    makeView(db, [], { ...DUE_TODAY, dashboard: undefined, kind: 'table', name: 'Open', address: '?state=open' })
    makeView(db, dashboardBlocks(db, undefined), { ...DUE_TODAY, dashboard: undefined })
    expect(dashboardBlocks(db, undefined).map((each) => each.name)).toEqual(['Open', 'Due today'])
  })

  it('refuses a name already taken, and writes nothing', async () => {
    const db = await withTasks()
    makeView(db, [], DUE_TODAY)
    const blocks = dashboardBlocks(db, 'task')
    expect(viewRefusal(db, TASK, blocks, { ...DUE_TODAY, kind: 'table' })).toMatch(/saved view called Due today already/)
    expect(viewRefusal(db, TASK, blocks, { ...DUE_TODAY, name: 'Table' })).toMatch(/view’s own name/)
    expect(savedViews(db, 'task')).toHaveLength(1)
  })
})

describe('New chart, in Add a block (M53 F2)', () => {
  const DONE_BY_MONTH = {
    dashboard: 'task',
    format: 'task',
    sum: undefined,
    period: 'done_on',
    by: undefined,
    filter: { match: { state: 'done' } },
    name: 'Done by month',
  }

  it('declares the rollup on its format and places its chart in one step', async () => {
    const db = await withTasks()
    const plan = chartPlan(db, listDeclarations(db), [], DONE_BY_MONTH)
    if (!plan.ok) throw new Error(plan.error)
    makeChart(db, [], plan.value)

    const task = listDeclarations(db).find((each) => each.name === 'task')!
    const rollup = (task.rollups ?? []).find((each) => each.name === 'done_by_month')!
    expect(rollupText(rollup)).toBe('count by month of done_on where state is done')
    expect(dashboardBlocks(db, 'task')).toEqual([{ dashboard: 'task', format: 'task', kind: 'rollup', name: 'done_by_month', address: '' }])
    const result = runRollup(db, task, 'done_by_month', listFormats(db), { today: '2026-10-22' })
    expect(result?.groups.map((each) => [each.period, each.rows])).toEqual([
      ['2026-09', 1],
      ['2026-10', 1],
    ])
  })

  it('sums a number column, and refuses what a rollup would refuse, writing nothing', async () => {
    const db = await withTasks()
    const summed = chartPlan(db, listDeclarations(db), [], { ...DONE_BY_MONTH, sum: 'estimate', period: 'due', filter: {}, name: 'Hours by month' })
    expect(summed.ok && rollupText(summed.value.rollup)).toBe('sum of estimate by month of due')

    const searched = chartPlan(db, listDeclarations(db), [], { ...DONE_BY_MONTH, filter: { search: 'bank' } })
    expect(searched.ok ? '' : searched.error).toMatch(/does not search/)
    const dated = chartPlan(db, listDeclarations(db), [], { ...DONE_BY_MONTH, filter: { match: { title: 'Call the bank' } } })
    expect(dated.ok ? '' : dated.error).toMatch(/title is a text/)
    const unnamed = chartPlan(db, listDeclarations(db), [], { ...DONE_BY_MONTH, name: '' })
    expect(unnamed.ok).toBe(false)
    expect(listDeclarations(db).find((each) => each.name === 'task')?.rollups ?? []).toEqual([])
    expect(dashboardBlocks(db, 'task')).toEqual([])
  })

  it('says a filter in a rollup’s words, and names it as a rollup is named', () => {
    expect(chartWhere({ match: { state: { not: ['open', 'done'] }, due: 'within 14 days' } })).toEqual({
      ok: true,
      value: 'state is not one of open, done and due is within 14 days',
    })
    expect(chartWhere({ match: { state: null } })).toEqual({ ok: true, value: 'state is empty' })
    expect(chartWhere({ match: { state: [null, 'open'] } }).ok).toBe(false)
    expect(rollupName('Done by month')).toBe('done_by_month')
    expect(rollupName('  Hours (est.) ')).toBe('hours_est')
  })
})

describe('New chart asks once and reads in words (M55 U7)', () => {
  const UNSAID: ChartMaking = { what: 'chart', format: 'task', sum: undefined, period: undefined, by: undefined, filter: {}, name: 'Landed by month' }

  function form(making: ChartMaking, db: Database): string {
    const formats = listDeclarations(db)
    return renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ChartForm, {
          db,
          formats,
          declarations: formats,
          blocks: [],
          document: false,
          dashboard: 'task',
          making,
          onMaking: () => undefined,
          onPlace: () => undefined,
        }),
      ),
    )
  }

  it('says a missing month once, at By month of, and only after an attempt', async () => {
    const db = await withTasks()
    // Two dates, so none is chosen; before Add nothing says it, and after Add one place does.
    expect(form(UNSAID, db).split(PERIOD_UNSAID)).toHaveLength(1)
    const after = form({ ...UNSAID, refused: PERIOD_UNSAID }, db)
    expect(after.split(PERIOD_UNSAID)).toHaveLength(2)
    const field = after.slice(after.indexOf('By month of'), after.indexOf('Only rows where'))
    expect(field).toContain(PERIOD_UNSAID)
    expect(field).toContain('aria-invalid="true"')
  })

  it('names its act Add, as Headline total does, and previews the chart in words', async () => {
    const db = await withTasks()
    const markup = form({ ...UNSAID, period: 'done_on' }, db)
    expect(markup).not.toMatch(/Declare and add|Save and add/)
    expect(markup).toContain('Landed by month: Count of tasks by month of done on.')
    expect(markup).not.toContain('<code>')
  })

  it('reads a rollup’s name and what it counts in words; the name stays the declaration’s', async () => {
    expect(rollupWords('landed_by_month')).toBe('Landed by month')
    expect(blockTitle({ kind: 'rollup', name: 'landed_by_month' })).toBe('Landed by month')
    expect(blockTitle({ kind: 'saved', name: 'due_soon' })).toBe('due_soon')
    const db = await withTasks()
    const plan = chartPlan(db, listDeclarations(db), [], {
      dashboard: 'task',
      format: 'task',
      sum: 'estimate',
      period: 'due',
      by: undefined,
      filter: { match: { state: 'done' } },
      name: 'Landed by month',
    })
    if (!plan.ok) throw new Error(plan.error)
    expect(plan.value.rollup.name).toBe('landed_by_month')
    expect(rollupSentence(plan.value.rollup, TASK)).toBe('Sum of estimate by month of due, where state is done')
    makeChart(db, [], plan.value)
    expect(blockWhat(db, plan.value.block, listDeclarations(db), true)).toBe('Task · Sum of estimate by month of due, where state is done')
    // The screen says it in the language now (M64 F36); the column and the rule are the document's.
    const hebrew: Translate = (key, parts) => translate('he', key, parts)
    expect(rollupSentence(plan.value.rollup, TASK, hebrew)).toBe('סכום של estimate לפי החודש של due, כאשר state is done')
    expect(filterWords({ match: { state: { not: ['done'] } }, search: 'shed' }, hebrew)).toBe('state אינו done, חיפוש ״shed״')
    expect(chartWhere({ search: 'x' }, hebrew)).toEqual({ ok: false, error: 'מסנן של תרשים לא מחפש: הגבילו עמודה לערכים שלה במקום.' })
  })
})
