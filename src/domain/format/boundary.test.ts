import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * **The engine touches none of the pack** (D-216, D-221): `src/domain/format/`
 * imports nothing from the ledger, and nothing in the ledger imports it.
 *
 * The allowed list is short on purpose: `@/core/` is the layer below both, and
 * `../modelTask.ts` is the one file lifted out of the pack's task list so that
 * neither owns it — a type import is how the engine would quietly come to
 * depend on the pack.
 */
const ALLOWED_OUTSIDE = new Set([
  '../modelTask.ts',
  '@/core/errorText.ts',
  '@/core/hash.ts',
  '@/core/money.ts',
  '@/core/result.ts',
  '@/core/text.ts',
  '@/core/time.ts',
])

const HERE = fileURLToPath(new URL('.', import.meta.url))

const SPECIFIER = /from\s+'([^']+)'/g

describe('the engine’s edges', () => {
  it('imports nothing from the ledger pack', () => {
    for (const file of readdirSync(HERE).filter((name) => name.endsWith('.ts'))) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      for (const [, specifier] of source.matchAll(SPECIFIER)) {
        if (specifier === undefined) continue
        if (specifier.startsWith('./')) continue
        if (specifier.startsWith('node:') || specifier === 'vitest') continue
        expect(ALLOWED_OUTSIDE, `${file} imports ${specifier}`).toContain(specifier)
      }
    }
  })
})
