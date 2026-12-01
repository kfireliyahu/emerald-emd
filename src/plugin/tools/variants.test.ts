import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { createDatabase, exportDatabase } from '@/data/db/database.ts'
import { declareFormatTool } from './formats/declare.ts'
import { formatRowsTool } from './formats/read.ts'
import { formatsTool } from './formats/describe.ts'
import { recordFormatRowsTool } from './formats/record.ts'
import { storeDocumentAsTool } from './storeAs.ts'
import { NO_CLIENT } from './tool.ts'
import { tempDir } from '../../testing/tempDir'

/**
 * **Variants named, and a row written with its children in one call** (M66 U6,
 * D-657): a format with an enum `kind` and `x is required only when kind is A`
 * claims is a variant, refused through the tool either way it is broken and
 * shown per kind by `formats`; and `record_format_rows`' `nest` writes a row
 * and its child rows whole or not at all, in both encodings.
 */

const ITEM = {
  format: 'item',
  title: 'Item',
  columns: [
    { name: 'name', type: 'text', required: true, unique: true },
    { name: 'kind', type: 'enum', values: ['book', 'film'], required: true },
    { name: 'pages', type: 'integer' },
    { name: 'minutes', type: 'integer' },
  ],
  constraints: [
    { rule: 'pages is required only when kind is book', note: 'a book is counted in pages' },
    { rule: 'minutes is required only when kind is film', note: 'a film is counted in minutes' },
  ],
  nothing_must_hold: true,
}

const ORDER = {
  format: 'order',
  title: 'Order',
  columns: [
    { name: 'name', type: 'text', required: true, unique: true },
    { name: 'placed', type: 'date' },
  ],
  nothing_must_hold: true,
}

const LINE = {
  format: 'line',
  title: 'Line',
  columns: [
    { name: 'product', type: 'text', required: true },
    { name: 'count', type: 'integer', required: true, minimum: 1 },
    { name: 'order', type: 'link', target: 'order', required: true },
  ],
  nothing_must_hold: true,
}

async function document(...formats: readonly Record<string, unknown>[]): Promise<string> {
  const db = await createDatabase()
  const path = join(await tempDir('emerald-variants-'), 'things.emd')
  await writeFile(path, exportDatabase(db))
  db.close()
  for (const format of formats) {
    expect(await declareFormatTool.run({ path, ...format, commit: true }, NO_CLIENT)).toContain('is declared')
  }
  return path
}

const record = (path: string, format: string, rows: readonly unknown[], more: Record<string, unknown> = {}): Promise<string> =>
  recordFormatRowsTool.run({ path, format, rows, commit: true, ...more }, NO_CLIENT)

describe('variants (M66 U6, D-657)', () => {
  it('refuses a kind missing its own column and a kind filling another’s, through the tool', async () => {
    const path = await document(ITEM)

    const missing = await record(path, 'item', [{ name: 'A novel', kind: 'book' }])
    expect(missing).toContain('Nothing was written')
    expect(missing).toContain('pages is required only when kind is book')

    const crossed = await record(path, 'item', [{ name: 'A feature', kind: 'film', minutes: 95, pages: 300 }])
    expect(crossed).toContain('Nothing was written')
    expect(crossed).toContain('pages is required only when kind is book')

    expect(await record(path, 'item', [
      { name: 'A novel', kind: 'book', pages: 300 },
      { name: 'A feature', kind: 'film', minutes: 95 },
    ])).toContain('2 rows added')
  })

  it('names the pattern in `formats`: per kind, the columns it requires and the ones it leaves empty', async () => {
    const path = await document(ITEM)
    const shown = await formatsTool.run({ path, format: 'item' }, NO_CLIENT)
    expect(shown).toContain('Variants — a row per kind of `kind`')
    expect(shown).toContain('| When kind is | Requires | Leaves empty |')
    expect(shown).toContain('| book | `pages` | `minutes` |')
    expect(shown).toContain('| film | `minutes` | `pages` |')

    // A format with no such claim says nothing of variants.
    const plain = await document(ORDER)
    expect(await formatsTool.run({ path: plain, format: 'order' }, NO_CLIENT)).not.toContain('Variants')
  })
})

describe('a row written with its children in one call (M66 U6, D-657)', () => {
  for (const encoding of ['sqlite', 'text'] as const) {
    it(`writes a parent and three children, stored as ${encoding}`, async () => {
      const path = await document(ORDER, LINE)
      if (encoding === 'text') await storeDocumentAsTool.run({ path, as: 'text', commit: true }, NO_CLIENT)

      const rows = [
        {
          name: 'First order',
          placed: '2026-11-30',
          lines: [
            { product: 'Flour', count: 2 },
            { product: 'Salt', count: 1 },
            { product: 'Yeast', count: 3 },
          ],
        },
      ]
      const preview = await record(path, 'order', rows, { nest: [{ format: 'line', as: 'lines' }], commit: false })
      expect(preview).toContain('1 row would be added to Order')
      expect(preview).toContain('with 3 rows of Line under them')
      expect(preview).toContain('- lines: 3 rows of Line')
      expect(preview).toContain('  - product: Salt · count: 1')

      const written = await record(path, 'order', rows, { nest: [{ format: 'line', as: 'lines' }] })
      expect(written).toContain('1 row added to Order')
      expect(written).toContain('with 3 rows of Line under them')

      const lines = await formatRowsTool.run({ path, format: 'line', columns: ['product', 'order'], order: 'product' }, NO_CLIENT)
      expect(lines).toContain('3 rows of Line')
      expect(lines.match(/\| First order \|/g)).toHaveLength(3)
    })
  }

  it('takes the nest as export_format_rows’ one string, the key defaulting to the child’s name', async () => {
    const path = await document(ORDER, LINE)
    const written = await record(path, 'order', [{ name: 'O1', line: [{ product: 'Flour', count: 1 }] }], { nest: ['line'] })
    expect(written).toContain('with 1 row of Line under them')
  })

  it('refuses the parent and every child when one child fails', async () => {
    const path = await document(ORDER, LINE)
    const refused = await record(
      path,
      'order',
      [
        { name: 'Fine', lines: [{ product: 'Flour', count: 1 }] },
        { name: 'Broken', lines: [{ product: 'Salt', count: 1 }, { product: 'Yeast', count: 0 }] },
      ],
      { nest: [{ format: 'line', as: 'lines' }] },
    )
    expect(refused).toContain('Nothing was written')
    expect(refused).toMatch(/\| #2 \| Its lines #2: /)
    expect(await formatRowsTool.run({ path, format: 'order' }, NO_CLIENT)).toContain('has no rows at all')
    expect(await formatRowsTool.run({ path, format: 'line' }, NO_CLIENT)).toContain('has no rows at all')
  })

  it('counts the children toward the batch limit', async () => {
    const path = await document(ORDER, LINE)
    const lines = Array.from({ length: 200 }, (_, at) => ({ product: `P${String(at)}`, count: 1 }))
    await expect(record(path, 'order', [{ name: 'Big', lines }], { nest: [{ format: 'line', as: 'lines' }] })).rejects.toThrow(
      /201 rows with their children; the ceiling is 200/,
    )
  })

  it('refuses a child naming its link back, a format that does not link here, and two links unsaid', async () => {
    const path = await document(ORDER, LINE, {
      format: 'swap',
      title: 'Swap',
      columns: [
        { name: 'note', type: 'text', required: true },
        { name: 'from_order', type: 'link', target: 'order' },
        { name: 'to_order', type: 'link', target: 'order' },
      ],
      nothing_must_hold: true,
    })
    const nest = [{ format: 'line', as: 'lines' }]
    expect(await record(path, 'order', [{ name: 'O', lines: [{ product: 'F', count: 1, order: 'O' }] }], { nest })).toContain(
      'their link back to order; leave it out',
    )
    expect(await record(path, 'line', [{ product: 'F', count: 1, order: 'x', orders: [] }], { nest: [{ format: 'order', as: 'orders' }] })).toContain(
      'order has no link to line',
    )
    const two = await record(path, 'order', [{ name: 'O', swap: [{ note: 'n' }] }], { nest: ['swap'] })
    expect(two).toContain('swap links to order through from_order and to_order')
    expect(await record(path, 'order', [{ name: 'O', swap: [{ note: 'n' }] }], { nest: ['swap.to_order as=swap'] })).toContain(
      'with 1 row of Swap under them',
    )
  })
})
