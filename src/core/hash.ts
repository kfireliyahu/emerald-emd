/**
 * **The three FNV-1a hashes, in one file under honest names** (M67 U8, DUP-13).
 *
 * Each is stored somewhere — in an id, in a reread row's mark, in the name of a
 * folder of earlier copies — so none may change its output, and they are three
 * different functions rather than one: merging them would orphan what each has
 * already written. None is a hash anybody verifies; each only has to spread its
 * input out. Imports nothing, so the shell may reach it (D-705).
 */

const OFFSET = 0x811c9dc5
const PRIME = 0x01000193

/** One 32-bit FNV-1a pass over UTF-16 code units, from `seed`, as eight hex digits. */
function fnv1a32(text: string, seed: number): string {
  let hash = seed
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at)
    hash = Math.imul(hash, PRIME)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * `core/id.ts`'s: 32-bit FNV-1a over bytes, where a character above U+00FF gives
 * its low byte and then its high one — so Hebrew and a `·` are not all the same
 * input. Eight hex digits.
 */
export function idHash(text: string): string {
  let hash = OFFSET
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at) & 0xff
    hash = Math.imul(hash, PRIME)
    const high = text.charCodeAt(at) >>> 8
    if (high !== 0) {
      hash ^= high
      hash = Math.imul(hash, PRIME)
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * A reread row's mark (`domain/format/reread.ts`): two 32-bit passes over code
 * units, from the offset basis and from the prime, as sixteen hex digits. Not
 * FNV's 64-bit variant — two 32-bit ones side by side.
 */
export function fingerprint64(text: string): string {
  return fnv1a32(text, OFFSET) + fnv1a32(text, PRIME)
}

/** A backup folder's suffix (`electron/bridge.ts`): plain 32-bit FNV-1a over code units, eight hex digits. */
export function folderHash(text: string): string {
  return fnv1a32(text, OFFSET)
}
