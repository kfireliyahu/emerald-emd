import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { HOOK_CACHE_VARIABLE, keepSeen, seenFolder, seenRows } from './seen.ts'

describe("the inbox hook's cache in a test run", () => {
  // The run's temp folder is checked empty on close (src/testing/globalSetup.ts);
  // a hook run by a test kept its cache there and failed every run that passed.
  it('is a folder of the test file’s own, never the shared one in temp', async () => {
    // src/testing/setup.ts names the variable rather than importing it.
    expect(HOOK_CACHE_VARIABLE).toBe('EMERALD_HOOK_CACHE')
    expect(seenFolder()).not.toBe(join(tmpdir(), 'emerald-hooks'))
    const stamp = { mtimeMs: 1, size: 2 }
    await keepSeen('/a/memory.emd', 'inbox', stamp, ['m1'])
    expect(await seenRows('/a/memory.emd', 'inbox', stamp)).toEqual(['m1'])
    expect(await readdir(tmpdir())).not.toContain('emerald-hooks')
  })
})
