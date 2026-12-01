/**
 * **Where a document's bytes live, behind one seam** (D-560): the file on this
 * machine (`localFileStore`), or a cloud drive's. A store reads bytes with a
 * version token, writes them back given it — and a conditional store refuses a
 * document changed since — runs one read-change-write exclusively, and may keep
 * copies; one that keeps none takes none (D-562). A store moves bytes, never reads them.
 *
 * **Which store is the call's, not a setting** (`withDocumentStore`): a hosted
 * endpoint serves many people at once, which a flag held by the process could not.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'

import { err, ok, type Result } from '@/core/result.ts'

import { backupDocument, backupFolderFor, keepNamedCopy, type BackupResult } from './backup.ts'
import { writeAtomically } from '../../electron/copies.ts'
import { errorText } from '@/core/errorText.ts'

/** A document's bytes as they were read, and the token a write gives back. */
interface StoredDocument {
  readonly bytes: Uint8Array
  /** What was read, as the store tells versions apart — opaque to everything but the store that made it. */
  readonly version: string
}

/** Earlier copies of a document, kept by the store before a write (D-098, D-399, D-455). */
interface EarlierCopies {
  /** The rolling copy, taken before a write. */
  before(path: string): Promise<BackupResult>
  /** A copy named for what it came before (`keep_copy`, and before a large batch). */
  named(path: string, what: string): Promise<BackupResult>
  /** Where this document's copies are, for a refusal to say. */
  folder(path: string): string
}

export interface DocumentStore {
  /** The document's bytes and their version, or why they could not be read. */
  read(path: string): Promise<Result<StoredDocument, string>>
  /**
   * Put `bytes` back as the document, **given the version that was read**. A
   * refusal is the sentence the person reads — nothing was written.
   */
  write(path: string, bytes: Uint8Array, version: string): Promise<Result<void, string>>
  /** Run a read-change-write with no other writer between its read and its write. */
  exclusive<T>(path: string, work: () => Promise<T>): Promise<T>
  /** Absent for a store that keeps no copies of its own. */
  readonly copies?: EarlierCopies
}

// --- the file on this machine ----------------------------------------------

/** How long a writer waits for another to finish before refusing. */
const LOCK_WAIT_MS = 10_000
/**
 * A lock older than this is a writer that died holding it. A write is one
 * open, one transaction and one rename — well under a second on memory.emd —
 * so a minute is a crash and not a slow write.
 */
export const LOCK_STALE_MS = 60_000

/** The lock beside a document: `memory.emd` → `memory.emd.lock`. */
export function lockPathFor(path: string): string {
  return `${path}.lock`
}

/**
 * Run `work` holding `<path>.lock`, made with the `wx` flag so taking it is
 * one atomic step rather than a check and a write. **It serializes the plugin's
 * writers and nothing else**: the app does not take it, and does not need to —
 * its save checks the file's mark first (D-092) and refuses to overwrite a
 * change it has not seen.
 */
async function holdingLock<T>(path: string, work: () => Promise<T>): Promise<T> {
  const lock = lockPathFor(path)
  const deadline = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try {
      const handle = await open(lock, 'wx')
      try {
        await handle.writeFile(`${String(process.pid)} ${new Date().toISOString()}\n`)
      } finally {
        await handle.close()
      }
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const held = await stat(lock).catch(() => undefined)
      if (held !== undefined && Date.now() - held.mtimeMs > LOCK_STALE_MS) {
        await unlink(lock).catch(() => undefined)
        continue
      }
      if (Date.now() > deadline) {
        throw new Error(
          `Another writer has held ${lock} for over ${String(LOCK_WAIT_MS / 1000)} seconds. ` +
            'Nothing was changed; try again in a moment.',
        )
      }
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 30))
    }
  }
  try {
    return await work()
  } finally {
    await unlink(lock).catch(() => undefined)
  }
}

/**
 * **The file at `path`.** Written atomically — a temp file beside it renamed
 * over it, so a crash half-way leaves the original rather than a truncated
 * SQLite file (D-021) — one plugin writer at a time by the lock beside it, with
 * copies in Emerald's own folder (`backup.ts`).
 *
 * **Its write never refuses on the version** (mtime and size): under the lock no
 * other plugin writer can come between, and the app's own save checks the file's mark.
 */
export const localFileStore: DocumentStore = {
  async read(path) {
    try {
      const bytes = await readFile(path)
      const info = await stat(path).catch(() => undefined)
      return ok({ bytes, version: info === undefined ? '' : `${String(info.mtimeMs)}:${String(info.size)}` })
    } catch (error) {
      return err(errorText(error))
    }
  },
  async write(path, bytes) {
    // A failure leaves no scratch file and the original untouched, and is thrown:
    // a disk that will not take the bytes is this server's trouble, not a refusal.
    await writeAtomically({ pid: process.pid, writeFile, rename, unlink }, path, bytes)
    return ok(undefined)
  },
  exclusive: holdingLock,
  copies: {
    before: (path) => backupDocument(path),
    named: (path, what) => keepNamedCopy(path, what),
    folder: backupFolderFor,
  },
}

// --- which store a call uses -------------------------------------------------

const current = new AsyncLocalStorage<DocumentStore>()

/** The store this call reaches its document through: the one it runs with, else the local file. */
export function documentStore(): DocumentStore {
  return current.getStore() ?? localFileStore
}

/** Run `work` — a tool call, and everything it opens — with `store` as its document's. */
export function withDocumentStore<T>(store: DocumentStore, work: () => T): T {
  return current.run(store, work)
}
