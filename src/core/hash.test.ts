import { describe, expect, it } from 'vitest'

import { fingerprint64, folderHash, idHash } from './hash.ts'

/** The values each hash wrote before M67 U8 moved them here: they are stored, so they never change. */
describe('the three FNV-1a hashes', () => {
  it.each([
    ['', '811c9dc5', '811c9dc501000193', '811c9dc5'],
    ['household.emd', '88ad4232', '88ad423292317e2c', '88ad4232'],
    ['f:homeקניות.emd', 'f78ce024', '6ebe06c7555d7259', '6ebe06c7'],
    ['0\u0000seed·x', '7f564aa3', '7f564aa3525d84e1', '7f564aa3'],
  ])('hashes %j as it always has', (text, id, fingerprint, folder) => {
    expect(idHash(text)).toBe(id)
    expect(fingerprint64(text)).toBe(fingerprint)
    expect(folderHash(text)).toBe(folder)
  })
})
