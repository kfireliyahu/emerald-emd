/**
 * **What the inbox hook saw last, so an unchanged document is not opened again**
 * (M67 U6, D-703).
 *
 * The `UserPromptSubmit` hook opened `docs/memory.emd` before every prompt —
 * about 0.9 s on 1.7 MB, 2.1 to 2.5 s on 3 MB — to print, almost always,
 * nothing: the session had been told every row already. So it keeps the marks
 * of the rows it matched (`told.ts`'s, by what each says) with the document's
 * modified time and size, and the next run that finds both unchanged answers
 * from them. A run that would print a row in full still opens the document,
 * because the row's text is not kept here.
 *
 * Kept in the system's temporary folder, one small file per document: it is a
 * host's cache, never the project's, and losing it costs one open. Two hooks
 * writing at once can lose one's write, which costs the same.
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { writeWhole } from './statusCache.ts'

/** A document as the file system last showed it. */
export interface Stamp {
  readonly mtimeMs: number
  readonly size: number
}

interface Seen extends Stamp {
  /** The marks of the rows the question matched. */
  readonly marks: readonly string[]
}

/** Points the caches somewhere else — how every test file keeps out of the real folder (`src/testing/setup.ts`). */
export const HOOK_CACHE_VARIABLE = 'EMERALD_HOOK_CACHE'

/** The folder the caches live in. */
export function seenFolder(): string {
  return process.env[HOOK_CACHE_VARIABLE] ?? join(tmpdir(), 'emerald-hooks')
}

function seenPathFor(document: string): string {
  return join(seenFolder(), `${createHash('sha256').update(document).digest('hex').slice(0, 24)}.json`)
}

/** The document's modified time and size now, or nothing when it is not there. */
export async function stampNow(document: string): Promise<Stamp | undefined> {
  const found = await stat(document).catch(() => undefined)
  return found === undefined ? undefined : { mtimeMs: found.mtimeMs, size: found.size }
}

/** The marks a question matched last, when the document is as it was then; nothing otherwise. */
export async function seenRows(document: string, question: string, now: Stamp): Promise<readonly string[] | undefined> {
  const text = await readFile(seenPathFor(document), 'utf8').catch(() => undefined)
  if (text === undefined) return undefined
  try {
    const found = (JSON.parse(text) as Record<string, Seen | undefined>)[question]
    if (found === undefined || found.mtimeMs !== now.mtimeMs || found.size !== now.size || !Array.isArray(found.marks)) return undefined
    return found.marks.filter((each): each is string => typeof each === 'string')
  } catch {
    return undefined
  }
}

/** Keeps what a question matched against the stamp taken before the document was read. Never throws. */
export async function keepSeen(document: string, question: string, stamp: Stamp, marks: readonly string[]): Promise<void> {
  await mkdir(seenFolder(), { recursive: true }).catch(() => undefined)
  const path = seenPathFor(document)
  let all: Record<string, Seen> = {}
  try {
    all = JSON.parse(await readFile(path, 'utf8')) as Record<string, Seen>
  } catch {
    // a first run, or a cache somebody cut short
  }
  await writeWhole(path, `${JSON.stringify({ ...all, [question]: { ...stamp, marks } })}\n`)
}
