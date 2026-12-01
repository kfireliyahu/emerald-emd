import { describe, expect, it } from 'vitest'

// @ts-expect-error — a plain .mjs script with no declarations; `importCycles()` returns string[][].
import { importCycles } from '../scripts/import-cycles.mjs'

/**
 * **No module imports itself round a loop** (M67 U9, DUP-25). Twenty cycles were found and broken —
 * seventeen among the ledger's repositories, two in the engine's declaration, one among the entry's
 * views — and a new one fails here, naming the files around it. Break it by moving the shared piece
 * below both, never with an `import type` that only hides a value.
 */
describe('the import graph', () => {
  it('has no cycle among the modules that load at run time', () => {
    const cycles = (importCycles() as string[][]).map((cycle) => [...cycle, cycle[0]].join(' → '))
    expect(cycles).toEqual([])
  })
})
