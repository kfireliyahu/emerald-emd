/**
 * **What this server's run has already said** (M52 F2, M66 U2, D-661).
 *
 * The server process is the conversation: a host starts one per session and
 * talks to it until the session ends. A note that explains the document rather
 * than the write — where its copies go, that a text document's ids end with the
 * call — is news the first time and noise the fortieth, and a long session read
 * each one thousands of times. So a note is said **once per document per run**,
 * keyed by what it is about: the ids note by the document *and its encoding*,
 * so a document stored the other way since is told again.
 *
 * A process serving several documents tells each one, since a model reading the
 * second has not been told about it. A write the store refused takes back what
 * its work said here (`unsay`), so the retry says it.
 */

import { resolve } from 'node:path'

const said = new Set<string>()

/** The keys `firstTime` marked while `collecting` ran, so a refused write can take them back. */
let marked: string[] | undefined

/** `true` the first time this run asks about `topic` for the document at `path`, and `false` after. */
export function firstTime(topic: string, path: string): boolean {
  const key = `${topic}\u0000${resolve(path)}`
  if (said.has(key)) return false
  said.add(key)
  marked?.push(key)
  return true
}

/** Runs synchronous `work`, and returns what it marked as said with its value. */
export function collecting<T>(work: () => T): { readonly value: T; readonly marked: readonly string[] } {
  const outer = marked
  const mine: string[] = []
  marked = mine
  try {
    return { value: work(), marked: mine }
  } catch (error) {
    // A work that threw gave no answer, so nothing it marked was said.
    unsay(mine.splice(0))
    throw error
  } finally {
    marked = outer
    outer?.push(...mine)
  }
}

/** Forgets that these were said: the answer that said them was never given. */
export function unsay(keys: readonly string[]): void {
  for (const key of keys) said.delete(key)
}
