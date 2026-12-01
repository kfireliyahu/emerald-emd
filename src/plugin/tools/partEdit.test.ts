import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createDatabase, exportDatabase } from '@/data/db/database.ts'
import { formatRowsTool } from './formats/read.ts'
import { declareFormatTool } from './formats/declare.ts'
import { recordFormatRowsTool } from './formats/record.ts'
import { updateFormatRowsTool } from './formats/update.ts'
import { storeDocumentAsTool } from './storeAs.ts'
import { NO_CLIENT } from './tool.ts'
import { tempDir } from '../../testing/tempDir'

/**
 * **Part of a field** (M66 U1, D-660): `append`, `replace`, `add` and `remove`
 * on `update_format_rows`, each judged as `values` is, in both encodings, and
 * an answer that shows the passage rather than the field twice.
 */

const NOTE = {
  format: 'note',
  title: 'Note',
  columns: [
    { name: 'name', type: 'text', required: true, unique: true },
    { name: 'kind', type: 'enum', values: ['open', 'done'], required: true },
    { name: 'body', type: 'text' },
    { name: 'outcome', type: 'text' },
    { name: 'tags', type: 'enums', values: ['red', 'green', 'blue'] },
    { name: 'blocks', type: 'links', target: 'note' },
  ],
  constraints: [{ rule: 'outcome is required only when kind is done', note: 'an open note has no outcome yet' }],
  nothing_must_hold: true,
}

async function document(encoding: 'sqlite' | 'text', body = 'First line. The old word stays.'): Promise<string> {
  const db = await createDatabase()
  const path = join(await tempDir('emerald-part-'), 'notes.emd')
  await writeFile(path, exportDatabase(db))
  db.close()
  expect(await declareFormatTool.run({ path, ...NOTE, commit: true }, NO_CLIENT)).toContain('is declared')
  const recorded = await recordFormatRowsTool.run(
    {
      path,
      format: 'note',
      rows: [
        { name: 'N1', kind: 'open' },
        { name: 'N2', kind: 'open' },
        { name: 'N3', kind: 'open', body, tags: ['red'], blocks: ['N1'] },
      ],
      commit: true,
    },
    NO_CLIENT,
  )
  expect(recorded).not.toContain('Nothing was written')
  if (encoding === 'text') await storeDocumentAsTool.run({ path, as: 'text', commit: true }, NO_CLIENT)
  return path
}

async function update(path: string, edit: Record<string, unknown>, commit = true): Promise<string> {
  return updateFormatRowsTool.run({ path, format: 'note', edits: [{ where: { name: 'N3' }, ...edit }], commit }, NO_CLIENT)
}

/** N3's columns as `format_rows` prints them. */
async function n3(path: string): Promise<string> {
  return formatRowsTool.run({ path, format: 'note', match: { name: 'N3' }, columns: ['body', 'tags', 'blocks'] }, NO_CLIENT)
}

describe('changing part of a field (M66 U1, D-660)', () => {
  for (const encoding of ['sqlite', 'text'] as const) {
    it(`appends, replaces, adds and removes, stored as ${encoding}`, async () => {
      const path = await document(encoding)

      const appended = await update(path, { append: { body: 'A second line.' } })
      expect(appended).toContain('1 row of Note changed')
      const replaced = await update(path, { replace: { body: { from: 'old', to: 'new' } } })
      expect(replaced).toContain('The new word stays')
      expect(await update(path, { add: { tags: ['Blue'], blocks: ['N2'] }, remove: { tags: 'red' } })).toContain('1 row of Note changed')
      expect(await update(path, { remove: { blocks: 'N1' } })).toContain('removed N1')

      const shown = await n3(path)
      expect(shown).toContain('First line. The new word stays. A second line.')
      expect(shown).toMatch(/\| blue \| N2 \|/)

      // An empty field takes the text as it is, with nothing before it.
      await updateFormatRowsTool.run({ path, format: 'note', edits: [{ where: { name: 'N1' }, append: { body: 'Only this.' } }] }, NO_CLIENT)
      expect(await formatRowsTool.run({ path, format: 'note', match: { name: 'N1' }, columns: ['body'] }, NO_CLIENT)).toMatch(
        /\| Only this\. \|/,
      )
    })
  }

  it('refuses a `from` that occurs nowhere or twice, and takes a count for several', async () => {
    const path = await document('sqlite', 'one two one three')

    const nowhere = await update(path, { replace: { body: { from: 'four', to: '4' } } })
    expect(nowhere).toContain('Nothing was written')
    expect(nowhere).toContain('"four" occurs nowhere')

    const twice = await update(path, { replace: { body: { from: 'one', to: '1' } } })
    expect(twice).toContain('"one" occurs 2 times')
    expect(twice).toContain('`count: 2`')
    expect(await n3(path)).toContain('one two one three')

    expect(await update(path, { replace: { body: { from: 'one', to: '1', count: 2 } } })).toContain('(and 1 more)')
    expect(await n3(path)).toContain('1 two 1 three')
  })

  it('refuses adding a member already there and removing one that is not, saying so', async () => {
    const path = await document('sqlite')
    expect(await update(path, { add: { tags: 'red' } })).toContain('red is already in tags')
    expect(await update(path, { remove: { blocks: 'N2' } })).toContain('N2 is not in blocks')
    expect(await update(path, { add: { tags: 'purple' } })).toContain('Nothing was written')
    expect(await update(path, { add: { blocks: 'N9' } })).toContain('Nothing was written')
  })

  it('refuses the whole batch when an append breaks a constraint', async () => {
    const path = await document('sqlite')
    const answer = await updateFormatRowsTool.run(
      {
        path,
        format: 'note',
        edits: [
          { where: { name: 'N3' }, append: { body: 'Kept out.' } },
          { where: { name: 'N2' }, append: { outcome: 'An outcome on an open note.' } },
        ],
      },
      NO_CLIENT,
    )
    expect(answer).toContain('Nothing was written')
    expect(answer).toContain('#2')
    expect(await n3(path)).not.toContain('Kept out.')
  })

  it('holds a part to `expect` and to the column it can change', async () => {
    const path = await document('sqlite')
    expect(await update(path, { expect: { kind: 'done' }, append: { body: 'x' } })).toContain('not as this edit expected')
    expect(await update(path, { append: { kind: 'x' } })).toContain('kind is enum')
    expect(await update(path, { add: { body: 'x' } })).toContain('`add` takes a list column')
    expect(await update(path, { values: { body: 'x' }, append: { body: 'y' } })).toContain('changed by both `values` and `append`')
    expect(await update(path, {})).toContain('names no `values`')
    expect(await update(path, { replace: { body: { from: 'old', to: 'new' } }, append: { body: 'End.' } })).toContain('1 row of Note changed')
    expect(await n3(path)).toContain('The new word stays. End.')
  })

  it('answers with the passage, so the answer does not grow with the field', async () => {
    const sentence = 'Nothing in this sentence matters to the edit. '
    const short = await document('sqlite', `${sentence.repeat(40)}The marker is here.`)
    const long = await document('sqlite', `${sentence.repeat(400)}The marker is here.`)

    for (const commit of [false, true]) {
      const edits = { append: { body: 'Added.' } }
      const a = await update(short, edits, commit)
      const b = await update(long, edits, commit)
      expect(a).toContain('The marker is here.\\nAdded.')
      expect(Math.abs(a.length - b.length)).toBeLessThan(40)
      expect(b.length).toBeLessThan(1500)
    }
    const a = await update(short, { replace: { body: { from: 'marker', to: 'mark' } } })
    const b = await update(long, { replace: { body: { from: 'marker', to: 'mark' } } })
    expect(b).toContain('The mark is here.')
    expect(Math.abs(a.length - b.length)).toBeLessThan(40)
  })
})
