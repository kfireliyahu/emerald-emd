import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { column, DECLARATION_LANGUAGE, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { readViews } from '@/domain/format/document.ts'
import { selfLinks } from '@/domain/format/row.ts'
import { closingRows, readReadyState, readStalls, readStartSetting, readyOf, startOf, startQuestions } from '@/domain/format/view/ready.ts'
import { recordFormatRowsTool } from '@/plugin/tools/formats/record.ts'
import { updateFormatRowsTool } from '@/plugin/tools/formats/update.ts'
import { startHereTool } from '@/plugin/tools/startHere.ts'
import { NO_CLIENT } from '@/plugin/tools/tool.ts'
import { createDatabase, exportDatabase } from '../db/database.ts'
import { stageRows } from './formatBatchRepository.ts'
import { readyData, startCount, startHere } from './formatLinkViewRepository.ts'
import { adoptFormat } from './formatRepository.ts'
import { insertRows, listRows, updateRow } from './formatRowRepository.ts'
import { restoreViewSettings, viewSettings } from './formatViewRepository.ts'
import { tempDirSync } from '../../testing/tempDir'

/**
 * What is ready, and where a session starts (M27 U5, D-303): units planned
 * with nothing they wait on still open, and the questions a pack's views say a
 * session asks first, answered in one call.
 */

const NOW = Date.UTC(2026, 9, 1)

function format(name: string, columns: FormatDeclaration['columns']): FormatDeclaration {
  return {
    language: DECLARATION_LANGUAGE,
    name,
    title: name[0]?.toUpperCase() + name.slice(1),
    notes: '',
    columns,
    identities: [],
    aggregates: [],
    nothingMustHold: true,
  }
}

const STEP = format('step', [
  column('ref', 'text', { required: true, unique: true }),
  column('title', 'text'),
  column('state', 'enum', { values: ['planned', 'in_progress', 'built', 'dropped'], required: true }),
  column('blocks', 'links', { target: 'step' }),
])

const NOTE = format('note', [
  column('ref', 'text', { required: true, unique: true }),
  column('date', 'date', { required: true }),
  column('state', 'enum', { values: ['open', 'closed'], required: true }),
])

const TASK = format('task', [column('name', 'text', { required: true }), column('done', 'boolean')])

const VIEWS = `---
emerald: views
---

### note start
date: latest 2

### step ready
blocks: waits
state: ready planned done built dropped
title: line
`

async function withSteps() {
  const db = await createDatabase()
  for (const each of [STEP, NOTE]) expect(adoptFormat(db, each, NOW).refusals).toEqual([])
  const views = readViews(VIEWS)
  if (!views.ok) throw new Error(views.error)
  restoreViewSettings(db, views.value.views)
  const [built = '', dropped = '', going = '', planned = ''] = insertRows(db, STEP, [
    { ref: 'U1', state: 'built' },
    { ref: 'U2', state: 'dropped' },
    { ref: 'U3', state: 'in_progress' },
    { ref: 'U4', state: 'planned' },
  ])
  insertRows(db, STEP, [
    { ref: 'U10', title: 'After the built one', state: 'planned', blocks: [built] },
    { ref: 'U5', title: 'After the dropped one', state: 'planned', blocks: [dropped] },
    { ref: 'U6', state: 'planned', blocks: [built, going] },
    { ref: 'U7', state: 'planned', blocks: [planned] },
    { ref: 'U8', state: 'built', blocks: [planned] },
  ])
  insertRows(db, NOTE, [
    { ref: 'N1', date: '2026-09-01', state: 'closed' },
    { ref: 'N2', date: '2026-10-01', state: 'open' },
    { ref: 'N3', date: '2026-10-01', state: 'open' },
  ])
  return { db, ids: { built, dropped, going, planned } }
}

describe('the ready view’s words', () => {
  it('reads ready and done members, and refuses what is not one', () => {
    expect(readReadyState('ready planned done built dropped')).toEqual({
      ready: ['planned'],
      done: ['built', 'dropped'],
    })
    expect(readReadyState('ready planned, open done built')).toEqual({ ready: ['planned', 'open'], done: ['built'] })
    for (const not of ['ready planned', 'done built', 'ready done built', 'ready planned done', 'ready a done a']) {
      expect(readReadyState(not), not).toBeUndefined()
    }
  })

  it('reads is and latest, and caps latest', () => {
    expect(readStartSetting('is open')).toEqual({ kind: 'is', member: 'open' })
    expect(readStartSetting('latest 5')).toEqual({ kind: 'latest', count: 5 })
    for (const not of ['latest 0', 'latest 51', 'latest five', 'is', 'is open now', 'line']) {
      expect(readStartSetting(not), not).toBeUndefined()
    }
  })

  it('has no ready view without a link into its own rows, or with members the enum has not got', () => {
    const settings = new Map([['state', 'ready planned done built dropped']])
    expect(readyOf(STEP, settings)?.waits.name).toBe('blocks')
    expect(readyOf(NOTE, new Map([['state', 'ready open done closed']]))).toBeUndefined()
    expect(readyOf(STEP, new Map([['state', 'ready waiting done finished']]))).toBeUndefined()
    expect(readyOf(STEP, new Map())).toBeUndefined()
  })

  it('leaves out a start setting about a member its enum has not got', () => {
    expect(startOf(NOTE.columns, new Map([['state', 'is pending']]))).toBeUndefined()
    expect(startOf(NOTE.columns, new Map([['state', 'is open']]))?.is.map((each) => each.member)).toEqual(['open'])
    expect(startOf(NOTE.columns, new Map([['ref', 'latest 3']]))).toBeUndefined()
  })

  it('asks a boolean is true or is false, and nothing else of it (M36 U06)', () => {
    const settings = (word: string) => new Map([['done', `is ${word}`]])
    expect(startOf(TASK.columns, settings('false'))?.is.map((each) => [each.column.name, each.member])).toEqual([
      ['done', 'false'],
    ])
    expect(startOf(TASK.columns, settings('true'))?.is.map((each) => each.member)).toEqual(['true'])
    expect(startOf(TASK.columns, settings('yes'))).toBeUndefined()
    const [question] = startQuestions([TASK], () => new Map(), () => settings('false'))
    expect(question?.call).toBe('format_rows task match:{done:false}')
  })

  it('asks ready first, then each start view, and names the call that lists it whole', () => {
    const questions = startQuestions(
      [STEP, NOTE],
      (name) => (name === 'step' ? new Map([['state', 'ready planned done built dropped']]) : new Map()),
      (name) => (name === 'note' ? new Map([['state', 'is open'], ['date', 'latest 2']]) : new Map()),
    )
    expect(questions.map((each) => [each.format, each.kind, each.call])).toEqual([
      ['step', 'ready', undefined],
      ['note', 'start', 'format_rows note match:{state:open} order:date descending:true limit:2'],
    ])
    expect(questions[1]?.what).toBe('the 2 latest by date, state is open')
  })
})

describe('what is ready (M27 U5)', () => {
  it('is planned with nothing it waits on still open — a dropped blocker counts as done', async () => {
    const { db } = await withSteps()
    const ready = readyData(db, STEP, [STEP, NOTE])
    if (ready === undefined) throw new Error('no ready view')
    const ref = (line: { row: { cells: Readonly<Record<string, unknown>> } }) => line.row.cells['ref']
    // Name order the way a person counts: U4 before U10.
    expect(ready.ready.map(ref)).toEqual(['U4', 'U5', 'U10'])
    expect(ready.held.map((each) => [ref(each.line), each.by.map(ref)])).toEqual([
      // In progress holds a row up: only what the view says is done is done.
      ['U6', ['U3']],
      ['U7', ['U4']],
    ])
    db.close()
  })

  it('lets the held rows through on the next read once their blocker lands', async () => {
    const { db, ids } = await withSteps()
    updateRow(db, STEP, ids.planned, { state: 'built' })
    updateRow(db, STEP, ids.going, { state: 'dropped' })
    const ref = (line: { row: { cells: Readonly<Record<string, unknown>> } }) => line.row.cells['ref']
    expect(readyData(db, STEP, [STEP, NOTE])?.ready.map(ref)).toEqual(['U5', 'U6', 'U7', 'U10'])
    db.close()
  })

  it('shows a row a hand edit left naming itself as held by itself, never ready', async () => {
    const { db, ids } = await withSteps()
    updateRow(db, STEP, ids.planned, { blocks: [ids.planned] })
    const ready = readyData(db, STEP, [STEP, NOTE])
    expect(ready?.held.some((each) => each.line.row.id === ids.planned && each.by[0]?.row.id === ids.planned)).toBe(true)
    db.close()
  })

  it('answers start_here from the views, ready first, the latest by date with ties by name', async () => {
    const { db } = await withSteps()
    const answers = startHere(db, [STEP, NOTE])
    expect(answers.map((each) => [each.question.format, each.question.kind])).toEqual([
      ['step', 'ready'],
      ['note', 'start'],
    ])
    expect(answers[1]?.lines.map((each) => each.row.cells['ref'])).toEqual(['N3', 'N2'])
    expect(answers[1]?.total).toBe(3)
    expect(viewSettings(db, 'note', 'start')).toEqual(new Map([['date', 'latest 2']]))
    db.close()
  })
})

describe('a start view on a boolean (M36 U06)', () => {
  it('finds the rows at false, not the empty ones, and counts what start_here lists', async () => {
    const db = await createDatabase()
    expect(adoptFormat(db, TASK, NOW).refusals).toEqual([])
    restoreViewSettings(db, [{ format: 'task', view: 'start', column: 'done', setting: 'is false' }])
    insertRows(db, TASK, [
      { name: 'Open one', done: 0 },
      { name: 'Open two', done: 0 },
      { name: 'Finished', done: 1 },
      { name: 'Never answered' },
    ])
    const [answer] = startHere(db, [TASK])
    expect(answer?.lines.map((each) => each.row.cells['name'])).toEqual(['Open one', 'Open two'])
    expect(startCount(db, TASK)).toBe(2)
    expect(startCount(db, NOTE)).toBeUndefined()
    db.close()
  })
})

describe('a row may not name itself (M27 U5)', () => {
  it('is refused in a batch that names a row of itself by its own name', async () => {
    const { db } = await withSteps()
    const batch = stageRows(db, STEP, [{ ref: 'U9', state: 'planned', blocks: ['U9'] }])
    expect(batch.accepted).toEqual([])
    expect(batch.refusals[0]?.column).toBe('blocks')
    expect(batch.refusals[0]?.reason).toContain('names this row itself')
    db.close()
  })

  it('is the same sentence for any link into its own format, and none for another row', () => {
    expect(selfLinks(STEP, 'a', { blocks: ['b', 'a'] })).toHaveLength(1)
    expect(selfLinks(STEP, 'a', { blocks: ['b'] })).toEqual([])
    expect(selfLinks(NOTE, 'a', { ref: 'a' })).toEqual([])
  })

  it('is refused by both tools, and start_here answers in one call', async () => {
    const { db, ids } = await withSteps()
    const path = join(tempDirSync('emerald-ready-'), 'steps.emd')
    writeFileSync(path, exportDatabase(db))
    db.close()

    const edit = await updateFormatRowsTool.run(
      { path, format: 'step', edits: [{ id: ids.planned, values: { blocks: ['U4'] } }] },
      NO_CLIENT,
    )
    expect(edit).toContain('names this row itself')
    const record = await recordFormatRowsTool.run(
      { path, format: 'step', rows: [{ ref: 'U11', state: 'planned', blocks: ['U11'] }] },
      NO_CLIENT,
    )
    expect(record).toContain('names this row itself')

    const answer = await startHereTool.run({ path }, NO_CLIENT)
    expect(answer).toContain('### Ready to start — step')
    expect(answer).toContain('- U4\n- U5 · After the dropped one\n- U10 · After the built one')
    expect(answer).toContain('- U6 — waits on U3 · in_progress')
    expect(answer).toContain('### note — the 2 latest by date')
    expect(answer).toContain('Whole list: `format_rows note order:date descending:true limit:2`.')
  })
})

describe('a claim that stalled shows itself (M51 F4)', () => {
  const TAKEN = format('job', [
    column('ref', 'text', { required: true, unique: true }),
    column('state', 'enum', { values: ['planned', 'in_progress', 'built', 'dropped'], required: true }),
    column('blocks', 'links', { target: 'job' }),
    column('started', 'date'),
    column('taken_by', 'text'),
  ])
  const STALLS = `---
emerald: views
---

### job ready
blocks: waits
started: stalls 1
state: ready planned done built dropped
taken_by: line
`

  async function withJobs() {
    const db = await createDatabase()
    expect(adoptFormat(db, TAKEN, NOW).refusals).toEqual([])
    const views = readViews(STALLS)
    if (!views.ok) throw new Error(views.error)
    restoreViewSettings(db, views.value.views)
    insertRows(db, TAKEN, [
      { ref: 'J1', state: 'in_progress', started: '2026-10-16', taken_by: 'session A' },
      { ref: 'J2', state: 'in_progress', started: '2026-10-17', taken_by: 'session B' },
      { ref: 'J3', state: 'in_progress', taken_by: 'by hand' },
      { ref: 'J4', state: 'built', started: '2026-09-01' },
      { ref: 'J5', state: 'planned', started: '2026-09-01' },
    ])
    return db
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads `stalls <days>` on a ready view, and nothing else as one', () => {
    expect(readStalls('stalls 1')).toBe(1)
    expect(readStalls('stalls 0')).toBeUndefined()
    expect(readStalls('stalls')).toBeUndefined()
    expect(readStalls('stalls 1 day')).toBeUndefined()
    expect(readStalls('stalls 366')).toBeUndefined()
  })

  it('lists the rows being worked taken more than the days ago, and the undated, never planned or built', async () => {
    const db = await withJobs()
    const ref = (line: { row: { cells: Readonly<Record<string, unknown>> } }) => line.row.cells['ref']
    // Taken two days ago is stalled, yesterday is not yet, and a row with no date nobody can vouch for.
    expect(readyData(db, TAKEN, [TAKEN], {}, '2026-10-18')?.stalled.map(ref)).toEqual(['J1', 'J3'])
    // Without a day to count from, nothing is called stalled.
    expect(readyData(db, TAKEN, [TAKEN])?.stalled).toEqual([])
    db.close()
  })

  it('is a list of its own in start_here, under Ready to start, with the day each was taken', async () => {
    const db = await withJobs()
    const path = join(tempDirSync('emerald-stalled-'), 'jobs.emd')
    writeFileSync(path, exportDatabase(db))
    db.close()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 18, 12))

    const answer = await startHereTool.run({ path }, NO_CLIENT)
    expect(answer).toContain(
      'Stalled — in_progress, taken more than 1 day ago:\n' +
        '- J1 · session A · started 2026-10-16\n' +
        '- J3 · by hand · no started',
    )
    expect(answer).not.toContain('- J2 · session B · started')
  })
})

describe('what a milestone still owes (M61 U1)', () => {
  const PHASE = format('phase', [
    column('ref', 'text', { required: true, unique: true }),
    column('title', 'text'),
    column('state', 'enum', { values: ['planned', 'open', 'closed'], required: true }),
    column('position', 'integer'),
  ])
  const PIECE = format('piece', [
    column('ref', 'text', { required: true, unique: true }),
    column('phase', 'link', { target: 'phase' }),
    column('state', 'enum', { values: ['planned', 'in_progress', 'built', 'dropped'], required: true }),
    column('blocks', 'links', { target: 'piece' }),
  ])
  const CHECK = format('check', [
    column('piece', 'link', { target: 'piece', required: true }),
    column('state', 'enum', { values: ['open', 'accepted', 'fault', 'dropped'], required: true }),
  ])
  const VIEWED = `---
emerald: views
---

### check start
piece: line
state: is open

### phase list
state: done closed

### phase roadmap
position: order
title: line

### piece ready
blocks: waits
state: ready planned done built dropped

### piece roadmap
phase: under
`

  async function withPhases(views = VIEWED) {
    const db = await createDatabase()
    for (const each of [PHASE, PIECE, CHECK]) expect(adoptFormat(db, each, NOW).refusals).toEqual([])
    const read = readViews(views)
    if (!read.ok) throw new Error(read.error)
    restoreViewSettings(db, read.value.views)
    const [p1 = '', p2 = '', , p4 = ''] = insertRows(db, PHASE, [
      { ref: 'P1', title: 'All built, one check open', state: 'planned', position: 1 },
      { ref: 'P2', title: 'One piece still planned', state: 'open', position: 2 },
      { ref: 'P3', title: 'Nothing under it yet', state: 'planned', position: 3 },
      { ref: 'P4', title: 'Closed already', state: 'closed', position: 4 },
    ])
    const [a = '', b = '', c = '', d = '', e = ''] = insertRows(db, PIECE, [
      { ref: 'A1', phase: p1, state: 'built' },
      { ref: 'A2', phase: p1, state: 'dropped' },
      { ref: 'B1', phase: p2, state: 'built' },
      { ref: 'B2', phase: p2, state: 'planned' },
      { ref: 'D1', phase: p4, state: 'built' },
    ])
    insertRows(db, CHECK, [
      { piece: a, state: 'open' },
      { piece: b, state: 'accepted' },
      { piece: c, state: 'open' },
      { piece: c, state: 'open' },
      { piece: d, state: 'open' },
      { piece: e, state: 'open' },
      { piece: b, state: 'fault' },
    ])
    return db
  }

  it('is a phase not done whose pieces are all done, and never one with nothing under it', () => {
    const closing = closingRows(
      ['P1', 'P2', 'P3', 'P4'],
      [
        { under: 'P1', state: 'built' },
        { under: 'P1', state: 'dropped' },
        { under: 'P2', state: 'built' },
        { under: 'P2', state: 'planned' },
        { under: 'P4', state: 'built' },
      ],
      ['built', 'dropped'],
      (id) => id,
      (id) => id === 'P4',
      (row) => [row.under],
      (row) => row.state,
    )
    expect(closing.map((each) => [each.parent, each.rows.length])).toEqual([['P1', 2]])
  })

  it('says what may close and what is still owed, from the views the document already has', async () => {
    const db = await withPhases()
    const path = join(tempDirSync('emerald-owed-'), 'phases.emd')
    writeFileSync(path, exportDatabase(db))
    db.close()
    const answer = await startHereTool.run({ path }, NO_CLIENT)
    expect(answer).toContain(
      'Ready to close — phase not closed, with every piece under it built or dropped. ' +
        'Closing one is a person’s word; this says only that nothing under it is still open:\n' +
        '- P1 · 2 pieces · 1 row still open on them\n' +
        // The natural pause asks whether something kept as prose wants a format (M61 U5).
        'Before one closes, ask the person: is there a kind of thing these pieces kept writing as prose — ' +
        'in reports, briefs or notes — that should be a format of its own?',
    )
    expect(answer).not.toContain('- P2 ·')
    expect(answer).not.toContain('- P3 ·')
    expect(answer).not.toContain('- P4 ·')
    // B2 is planned, so its open check is not owed; an accepted or a faulted check owes nothing.
    expect(answer).toContain(
      'Still owed — 3 pieces built or dropped, with 4 rows still open on them (check where state is open):\n' +
        '- P4: D1 (1)\n- P2: B1 (2)\n- P1: A1 (1)',
    )
  })

  it('still says what is owed when the phase’s list says no done, and offers nothing to close', async () => {
    const db = await withPhases(VIEWED.replace('### phase list\nstate: done closed\n', ''))
    const [answer] = startHere(db, [PHASE, PIECE, CHECK])
    expect(answer?.owed?.under).toBeUndefined()
    expect(answer?.owed?.closing).toEqual([])
    expect(answer?.owed?.owed.map((each) => [each.name, each.open, each.under])).toEqual([
      ['A1', 1, 'P1'],
      ['B1', 2, 'P2'],
      ['D1', 1, 'P4'],
    ])
    db.close()
  })

  it('counts what is under a phase still planned, one line each, and lists what is under an open one (M67 U6, D-700)', async () => {
    const db = await withPhases(VIEWED.replace('### piece ready\nblocks: waits\n', '### piece ready\nblocks: waits\nphase: folds planned\n'))
    const [p3 = ''] = listRows(db, PHASE, { match: new Map([['ref', 'P3']]) }).map((row) => row.id)
    const [c1 = ''] = insertRows(db, PIECE, [{ ref: 'C1', phase: p3, state: 'planned' }])
    insertRows(db, PIECE, [
      { ref: 'C2', phase: p3, state: 'planned', blocks: [c1] },
      { ref: 'C3', state: 'planned' },
    ])
    const [answer] = startHere(db, [PHASE, PIECE, CHECK])
    // B2 is under P2, which is open; C3 is under no phase; C1 and C2 are under P3, which is planned.
    expect(answer?.lines.map((line) => line.row.cells['ref'])).toEqual(['B2', 'C3'])
    expect(answer?.held).toEqual([])
    expect(answer?.counted).toEqual([{ name: 'P3', ready: 1, held: 1, call: 'format_rows piece match:{phase:P3, state:planned}' }])
    expect(answer?.question.what).toContain('; under a phase that is planned, one count line each')
    const path = join(tempDirSync('emerald-folds-'), 'phases.emd')
    writeFileSync(path, exportDatabase(db))
    db.close()
    const text = await startHereTool.run({ path }, NO_CLIENT)
    expect(text).toContain('Counted rather than listed, 1 line:\n- P3 · 1 ready, 1 held · `format_rows piece match:{phase:P3, state:planned}`')
    // The folding link is on each listed line, as `line` put it.
    expect(text).toContain('- B2 · P2')
  })
})
