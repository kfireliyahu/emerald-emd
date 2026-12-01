import { execFileSync } from 'node:child_process'
import { copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createDatabase } from '@/data/db/database.ts'

import { readDocument } from '../document.ts'
import type { GitRunner } from '../git.ts'
import { saveDocument } from '../../testing/documents'
import { tempDir } from '../../testing/tempDir'
import { declareFormatTool } from './formats/declare.ts'
import { deleteFormatRowsTool } from './formats/deleteRows.ts'
import { formatRowsTool } from './formats/read.ts'
import { formatsTool } from './formats/describe.ts'
import { recordFormatRowsTool } from './formats/record.ts'
import { updateFormatRowsTool } from './formats/update.ts'
import { changesSince } from './since.ts'
import { storeDocumentAsTool } from './storeAs.ts'
import { NO_CLIENT } from './tool.ts'

/**
 * **The rows changed since a point** (M66 U4, D-663): `formats since:` — the last
 * git commit, or an earlier copy by its path — per format, added, changed with
 * the columns that changed, and removed, matched by a unique column.
 */

const NOTE = {
  format: 'note',
  title: 'Note',
  columns: [
    { name: 'name', type: 'text', required: true, unique: true },
    { name: 'kind', type: 'enum', values: ['open', 'done'], required: true },
    { name: 'body', type: 'text' },
    { name: 'tags', type: 'enums', values: ['red', 'green', 'blue'] },
  ],
  nothing_must_hold: true,
}

const TASK = {
  format: 'task',
  title: 'Task',
  columns: [
    { name: 'ref', type: 'text', required: true, unique: true },
    { name: 'state', type: 'enum', values: ['planned', 'built'], required: true },
    { name: 'about', type: 'link', target: 'note' },
  ],
  nothing_must_hold: true,
}

/** No unique column: matched by whole rows. */
const TALLY = {
  format: 'tally',
  title: 'Tally',
  columns: [
    { name: 'what', type: 'text', required: true },
    { name: 'many', type: 'integer' },
  ],
  nothing_must_hold: true,
}

const LONG = `${'The first part of a long note stays as it is. '.repeat(4)}The middle word is old. ${'And the end stays too. '.repeat(4)}`

async function write(path: string, format: string, rows: readonly Record<string, unknown>[]): Promise<void> {
  expect(await recordFormatRowsTool.run({ path, format, rows, commit: true }, NO_CLIENT)).not.toContain('Nothing was written')
}

async function document(encoding: 'sqlite' | 'text', notes = 3): Promise<string> {
  const db = await createDatabase()
  const path = join(await tempDir('emerald-since-'), 'work.emd')
  await saveDocument(path, db)
  for (const format of [NOTE, TASK, TALLY]) {
    expect(await declareFormatTool.run({ path, ...format, commit: true }, NO_CLIENT)).toContain('is declared')
  }
  await write(path, 'note', [
    { name: 'N1', kind: 'open', body: LONG, tags: ['red'] },
    ...Array.from({ length: notes - 1 }, (_, at) => ({ name: `N${String(at + 2)}`, kind: 'open' })),
  ])
  await write(path, 'task', [
    { ref: 'T1', state: 'planned', about: 'N1' },
    { ref: 'T2', state: 'planned' },
  ])
  await write(path, 'tally', [
    { what: 'cups', many: 2 },
    { what: 'plates', many: 5 },
  ])
  if (encoding === 'text') await storeDocumentAsTool.run({ path, as: 'text', commit: true }, NO_CLIENT)
  return path
}

/** A copy of the document as it is now, beside it. */
async function keptCopy(path: string): Promise<string> {
  const copy = path.replace(/\.emd$/, '.before.emd')
  await copyFile(path, copy)
  return copy
}

/** Add, change and remove across two formats, and change a row of the one with no unique column. */
async function work(path: string): Promise<void> {
  await write(path, 'note', [{ name: 'N9', kind: 'done' }])
  const updated = await updateFormatRowsTool.run(
    {
      path,
      format: 'note',
      edits: [{ where: { name: 'N1' }, values: { kind: 'done' }, replace: { body: { from: 'old', to: 'new' } }, add: { tags: ['blue'] } }],
      commit: true,
    },
    NO_CLIENT,
  )
  expect(updated).toContain('changed')
  await updateFormatRowsTool.run({ path, format: 'task', edits: [{ where: { ref: 'T1' }, values: { state: 'built' } }], commit: true }, NO_CLIENT)
  const t2 = /\| ([0-9a-f-]{36}) \| T2 \|/.exec(await formatRowsTool.run({ path, format: 'task', match: { ref: 'T2' }, columns: ['ref'] }, NO_CLIENT))?.[1]
  expect(await deleteFormatRowsTool.run({ path, format: 'task', ids: [t2], commit: true }, NO_CLIENT)).not.toMatch(/refus/i)
  await updateFormatRowsTool.run({ path, format: 'tally', edits: [{ where: { what: 'cups' }, values: { many: 3 } }], commit: true }, NO_CLIENT)
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  })
}

describe('rows changed since a point (M66 U4, D-663)', () => {
  for (const encoding of ['sqlite', 'text'] as const) {
    it(`says what was added, changed and removed across two formats, stored as ${encoding}`, async () => {
      const path = await document(encoding)
      const copy = await keptCopy(path)
      await work(path)

      const answer = await formatsTool.run({ path, since: copy }, NO_CLIENT)
      expect(answer).toContain(`Since ${copy}: 2 rows added, 2 changed and 2 removed, in 3 formats.`)
      expect(answer).toContain('**note** (matched by `name`): 1 added, 1 changed, 0 removed.')
      expect(answer).toMatch(/- N9 \([0-9a-f-]+\)/)
      // A short value whole, a list by what it gained, and a long text by the passage that changed.
      expect(answer).toContain('kind: open → done')
      expect(answer).toContain('tags: 1 listed → added blue')
      expect(answer).toMatch(/body: …[^→]*The middle word is old\.[^→]* → …[^→]*The middle word is new\./)
      expect(answer).not.toContain(LONG.trim())
      expect(answer).toContain('**task** (matched by `ref`): 0 added, 1 changed, 1 removed.')
      expect(answer).toContain('state: planned → built')
      expect(answer).toMatch(/Removed:\n- T2/)
      // A link compares by what the row it names is called, so renewed ids are no change.
      expect(answer).not.toContain('about:')

      // Nothing since the copy is said in one line.
      expect(await formatsTool.run({ path, since: path, format: 'task' }, NO_CLIENT)).toBe(
        `Nothing changed in task since ${path}: every row of 1 format is as it was.`,
      )
    })
  }

  it('matches a format with no unique column by whole rows, and says so', async () => {
    const path = await document('sqlite')
    const copy = await keptCopy(path)
    await work(path)
    const answer = await formatsTool.run({ path, since: copy, format: 'tally' }, NO_CLIENT)
    expect(answer).toContain(
      '**tally** (no unique column, so rows are matched whole: a changed row shows as one removed and one added): 1 added, 0 changed, 1 removed.',
    )
    expect(answer).toMatch(/Added:\n- cups \([0-9a-f-]+\)/)
    expect(answer).toMatch(/Removed:\n- cups/)
    expect(answer).not.toContain('plates')
  })

  it('scales with the changes, not the rows', async () => {
    const path = await document('text', 120)
    const copy = await keptCopy(path)
    await write(path, 'note', [{ name: 'N500', kind: 'open' }])
    const answer = await formatsTool.run({ path, since: copy }, NO_CLIENT)
    expect(answer).toContain('1 row added, 0 changed and 0 removed, in 1 format.')
    expect(answer).toContain('2 other formats unchanged.')
    expect(answer).not.toContain('N42')
    expect(answer.length).toBeLessThan(400)
  })

  for (const encoding of ['sqlite', 'text'] as const) {
    it(`compares with the last git commit, stored as ${encoding}`, async () => {
      const path = await document(encoding)
      const folder = join(path, '..')
      git(folder, 'init', '-q')
      git(folder, 'add', 'work.emd')
      git(folder, 'commit', '-q', '-m', 'first')
      const commit = git(folder, 'rev-parse', '--short', 'HEAD').trim()
      await work(path)

      const answer = await formatsTool.run({ path, since: 'commit' }, NO_CLIENT)
      expect(answer).toMatch(new RegExp(`^Since the last commit, ${commit} \\(\\d{4}-\\d{2}-\\d{2}\\): 2 rows added, 2 changed and 2 removed`))
      expect(answer).toContain('state: planned → built')
      // Read, never written: the repository still has the file as changed.
      expect(git(folder, 'status', '--porcelain')).toContain('work.emd')
    })
  }

  it('says when there is no repository, or the file was never committed, and names the other way', async () => {
    const path = await document('sqlite')
    const none = await formatsTool.run({ path, since: 'commit' }, NO_CLIENT)
    expect(none).toContain(`${path} is not in a git repository, so it has no last commit to compare with.`)
    expect(none).toContain('Name an earlier copy instead: `since` with its absolute path')
    expect(none).toContain('`keep_copy` makes one now')

    const folder = join(path, '..')
    git(folder, 'init', '-q')
    expect(await formatsTool.run({ path, since: 'commit' }, NO_CLIENT)).toContain('with no commit yet')
    await writeFile(join(folder, 'other.txt'), 'x')
    git(folder, 'add', 'other.txt')
    git(folder, 'commit', '-q', '-m', 'first')
    expect(await formatsTool.run({ path, since: 'commit' }, NO_CLIENT)).toMatch(/is not in its repository’s last commit \([0-9a-f]+\) — it was never committed\. Name an earlier copy/)
  })

  it('says when git is not installed', async () => {
    const path = await document('sqlite')
    const missing: GitRunner = () => Promise.resolve({ ok: false, missing: true, stderr: '' })
    const answer = await readDocument(path, (now) => changesSince(now, 'commit', undefined, missing))
    expect(answer).toContain(`git is not installed here, so ${path} has no last commit to compare with. Name an earlier copy instead`)
  })

  it('says when the earlier copy cannot be read', async () => {
    const path = await document('sqlite')
    const answer = await formatsTool.run({ path, since: join(path, '..', 'nowhere.emd') }, NO_CLIENT)
    expect(answer).toContain('The earlier version could not be read.')
  })
})
