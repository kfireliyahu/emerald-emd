import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ParsedDocument, ParsedRow } from '@/domain/format/document.ts'
import { SCHEMA_VERSION, createDatabase } from '../../db/database.ts'
import { exportEncoded } from '../../storage/encoding.ts'
import { archiveHistory, parseDocumentText, renderDocument } from './archive.ts'
import { installDevelopmentPack } from './pack.ts'

const NOW = Date.UTC(2026, 11, 1)
const MEMORY = fileURLToPath(new URL('../../../../docs/memory.emd', import.meta.url))
const ARCHIVE = fileURLToPath(new URL('../../../../docs/memory-archive.emd', import.meta.url))

function row(cells: ParsedRow['cells'], links: ParsedRow['links'] = {}): ParsedRow {
  return { cells, links }
}

function milestone(ref: string, state: string, position: number): ParsedRow {
  return row({ ref, title: `${ref} title`, goal: 'A goal.', state, position })
}

function unit(ref: string, milestoneRef: string, extra: ParsedRow['cells'] = {}, links: ParsedRow['links'] = {}): ParsedRow {
  return row(
    { ref, scope: 'engine', title: `${ref} title`, state: 'built', landed: '2026-11-01', commit: 'abc1234', ...extra },
    { milestone: milestoneRef, ...links },
  )
}

function review(text: string, unitRef: string, state: string): ParsedRow {
  return row({ do: text, should: 'It works.', state }, { unit: unitRef })
}

/** A document keeping the development pack, holding exactly these rows. */
async function documentWith(rows: Readonly<Record<string, readonly ParsedRow[]>>): Promise<string> {
  const db = await createDatabase()
  const installed = installDevelopmentPack(db, NOW)
  if (!installed.ok) throw new Error(installed.error)
  const bytes = await exportEncoded(db, 'text')
  db.close()
  if (!bytes.ok) throw new Error(bytes.error)
  const parsed = parseDocumentText(new TextDecoder().decode(bytes.value))
  if (!parsed.ok) throw new Error(parsed.error)
  const document: ParsedDocument = {
    ...parsed.value,
    formats: parsed.value.formats.map((format) => ({
      declaration: format.declaration,
      rows: rows[format.declaration.name] ?? format.rows,
    })),
  }
  const text = await renderDocument(document)
  if (!text.ok) throw new Error(text.error)
  return text.value
}

function rowsOf(text: string, format: string): readonly ParsedRow[] {
  const parsed = parseDocumentText(text)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.value.formats.find((each) => each.declaration.name === format)?.rows ?? []
}

function byRef(text: string, format: string, ref: string): ParsedRow | undefined {
  return rowsOf(text, format).find((each) => each.cells['ref'] === ref)
}

async function sample(m2: string = 'planned'): Promise<string> {
  return documentWith({
    decision: [
      row({ ref: 'D-1', date: '2026-11-01', milestone: 'M1', scope: 'engine', title: 'A thing.', question: 'Q?', answer: 'A.', state: 'live' }),
    ],
    milestone: [milestone('M1', 'closed', 1), milestone('M2', m2, 2)],
    unit: [
      unit('M1 U1', 'M1', { brief: 'Build the first thing.', report: 'It was built.', files: 'src/a.ts' }, { decision: 'D-1' }),
      unit('M1 U2', 'M1', { brief: 'And the second.' }, { blocks: ['M1 U1'] }),
      unit('M1 U3', 'M1', { state: 'planned', brief: 'Refiled, still to build.' }),
      unit('M2 U1', 'M2', { brief: 'Not yet history.', report: 'Built, not closed.' }),
    ],
    review_entry: [
      review('Open the first thing', 'M1 U1', 'fault'),
      review('Look again', 'M1 U1', 'open'),
      review('Try the second milestone', 'M2 U1', 'accepted'),
    ],
    inbox: [
      row({ subject: 'M1 U1 built, to land', from: 'a worktree', sent_on: '2026-11-01', state: 'applied', body: 'The landing.' }, { became_unit: 'M1 U1' }),
      row({ subject: 'Something new', from: 'a session', sent_on: '2026-11-02', state: 'new', body: 'Read me.' }),
    ],
  })
}

describe('archiveHistory (M67 U2, D-664)', () => {
  it('moves a closed milestone’s unit texts and leaves the row whole, decision and links included', async () => {
    const moved = await archiveHistory(await sample(), undefined, '2026-12-01')
    if (!moved.ok) throw new Error(moved.error)
    const { main, archive } = moved.value

    const live = byRef(main, 'unit', 'M1 U1')
    expect(live?.cells['brief']).toBeFalsy()
    expect(live?.cells['report']).toBeFalsy()
    expect(live?.cells).toMatchObject({ state: 'built', commit: 'abc1234', files: 'src/a.ts' })
    expect(live?.links).toMatchObject({ milestone: 'M1', decision: 'D-1' })
    expect(byRef(main, 'unit', 'M1 U2')?.links['blocks']).toEqual(['M1 U1'])
    expect(byRef(main, 'unit', 'M2 U1')?.cells['brief']).toBe('Not yet history.')
    expect(byRef(main, 'unit', 'M1 U3')?.cells['brief']).toBe('Refiled, still to build.')
    expect(byRef(archive, 'unit', 'M1 U3')).toBeUndefined()

    const kept = byRef(archive, 'unit', 'M1 U1')
    expect(kept?.cells).toMatchObject({ brief: 'Build the first thing.', report: 'It was built.', commit: 'abc1234' })
    expect(kept?.cells['files']).toBeFalsy()
    expect(kept?.links).toEqual({ milestone: 'M1' })
    expect(byRef(archive, 'unit', 'M2 U1')).toBeUndefined()
    expect(rowsOf(archive, 'milestone').map((each) => each.cells['ref'])).toEqual(['M1'])
    expect(rowsOf(archive, 'decision')).toEqual([])
    expect(moved.value.moved).toEqual({ units: 2, reviewEntries: 1, findings: 0, inboxBodies: 1 })
  })

  it('moves settled review entries of a closed milestone whole, and an applied inbox row’s body', async () => {
    const moved = await archiveHistory(await sample(), undefined, '2026-12-01')
    if (!moved.ok) throw new Error(moved.error)
    const { main, archive } = moved.value

    expect(rowsOf(main, 'review_entry').map((each) => each.cells['do']).sort()).toEqual(['Look again', 'Try the second milestone'])
    expect(rowsOf(archive, 'review_entry')).toMatchObject([review('Open the first thing', 'M1 U1', 'fault')])

    const inbox = rowsOf(main, 'inbox')
    expect(inbox.find((each) => each.cells['state'] === 'applied')?.cells['body']).toBeFalsy()
    expect(inbox.find((each) => each.cells['state'] === 'applied')?.links['became_unit']).toBe('M1 U1')
    expect(inbox.find((each) => each.cells['state'] === 'new')?.cells['body']).toBe('Read me.')
    expect(rowsOf(archive, 'inbox').map((each) => each.cells['body'])).toEqual(['The landing.'])
  })

  it('moves nothing twice, and a second save of either document is the same text', async () => {
    const first = await archiveHistory(await sample(), undefined, '2026-12-01')
    if (!first.ok) throw new Error(first.error)
    const second = await archiveHistory(first.value.main, first.value.archive, '2026-12-02')
    if (!second.ok) throw new Error(second.error)
    expect(second.value.moved).toEqual({ units: 0, reviewEntries: 0, findings: 0, inboxBodies: 0 })
    expect(second.value.main).toBe(first.value.main)
    expect(second.value.archive).toBe(first.value.archive)
  })

  it('adds the next milestone to close, keeping what the archive already holds', async () => {
    const first = await archiveHistory(await sample(), undefined, '2026-12-01')
    if (!first.ok) throw new Error(first.error)
    const closing = first.value.main.replace(/^(### M2\n(?:[^\n]+\n)*?)state: planned$/m, '$1state: closed')
    expect(closing).not.toBe(first.value.main)

    const second = await archiveHistory(closing, first.value.archive, '2026-12-02')
    if (!second.ok) throw new Error(second.error)
    expect(second.value.moved).toEqual({ units: 1, reviewEntries: 1, findings: 0, inboxBodies: 0 })
    expect(byRef(second.value.archive, 'unit', 'M1 U1')?.cells['brief']).toBe('Build the first thing.')
    expect(byRef(second.value.archive, 'unit', 'M2 U1')?.cells['report']).toBe('Built, not closed.')
    expect(rowsOf(second.value.archive, 'milestone').map((each) => each.cells['ref']).sort()).toEqual(['M1', 'M2'])
  })

  it('refuses a document at another schema rather than migrating it', () => {
    const parsed = parseDocumentText(`<!-- emerald document, schema ${String(SCHEMA_VERSION - 1)} -->\n`)
    expect(parsed.ok).toBe(false)
  })
})

describe('docs/memory-archive.emd', () => {
  it('is at this build’s schema, declares what docs/memory.emd declares, and holds no decision', () => {
    const archive = parseDocumentText(readFileSync(ARCHIVE, 'utf8'))
    if (!archive.ok) throw new Error(archive.error)
    const main = parseDocumentText(readFileSync(MEMORY, 'utf8'))
    if (!main.ok) throw new Error(main.error)
    expect(archive.value.formats.map((each) => each.declaration.name)).toEqual(main.value.formats.map((each) => each.declaration.name))
    expect(archive.value.formats.find((each) => each.declaration.name === 'decision')?.rows).toEqual([])
  })
})
