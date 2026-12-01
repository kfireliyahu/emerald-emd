/**
 * The document on disk, the main-process half of `src/data/storage/desktop.ts`.
 * - **A write is a rename, not a truncate**: a crash mid-save leaves the old document.
 * - **The watcher watches the directory, not the file**: a rename replaces the inode,
 *   and a per-file watch follows the old one or goes quiet.
 * - **No ambient authority over the disk**: a path is usable only once a dialog the
 *   user answered handed it out, so a renderer bug cannot read `~/.ssh`.
 */

import { constants, watch, watchFile, unwatchFile, type FSWatcher } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'

import { DOCUMENT_EXTENSION, type DocumentFile, type DocumentMark, type DocumentMarkReading } from './bridge.ts'
import { NAMED_COPY_PREFIX, claimRollingCopy, documentBackupFolderName, marksDiffer, measureBackupsFolder, namedCopiesPast, namedCopyBefore, namedCopyMoment, namedCopyName, newestEarlierCopyFirst, rollingCopiesPast, rollingCopyMoment, recordBackupFolder, sweepBackupFolders, writeAtomically, nodeBackupFileSystem, type BackupsFolder, type EarlierCopy } from './copies.ts'
import { errorText } from '../src/core/errorText.ts'

/**
 * Coalesces one save's burst of events into one question: long enough for a
 * chunked writer, short enough that the conflict bar beats the next typed line.
 */
const SETTLE_MS = 150

/** The fallback watch's interval, used only where `fs.watch` cannot run. */
const POLL_MS = 2_000

/**
 * Windows appends the filter's extension to a save dialog's answer; macOS and
 * Linux hand back what was typed, which would carry no file association.
 */
export function withDocumentExtension(path: string): string {
  return extname(path) === '' ? `${path}${DOCUMENT_EXTENSION}` : path
}

/**
 * The document the operating system launched us with, if any: an argument on
 * Windows and Linux (macOS sends `open-file`), and on a second launch, forwarded
 * as `second-instance`. The rest of `argv` is ours — the executable, `.` in the
 * dev loop, Chromium's switches, the version argument.
 */
export function documentFromArguments(argv: readonly string[]): string | undefined {
  return argv
    .slice(1)
    .find(
      (argument) =>
        !argument.startsWith('-') && argument.toLowerCase().endsWith(DOCUMENT_EXTENSION),
    )
}

/**
 * The paths the user has pointed at, this run. Compared after `resolve`, so
 * `x/../finances.emd` is the same grant as `finances.emd`, not a way around it.
 */
interface PathGrants {
  /** Records the path and returns it resolved, which is the form to keep. */
  grant(path: string): string
  isGranted(path: string): boolean
}

export function createPathGrants(): PathGrants {
  const granted = new Set<string>()
  return {
    grant(path: string): string {
      const full = resolve(path)
      granted.add(full)
      return full
    },
    isGranted(path: string): boolean {
      return granted.has(resolve(path))
    },
  }
}

export async function readDocument(path: string): Promise<DocumentFile> {
  const bytes = await readFile(path)
  return { path, name: basename(path), bytes: new Uint8Array(bytes) }
}

/**
 * Write atomically and say what is on disk afterwards. The pid in the scratch
 * name matters despite the single-instance lock: the plugin writes the same files.
 */
export async function writeDocument(path: string, bytes: Uint8Array): Promise<DocumentMark> {
  await writeAtomically({ pid: process.pid, writeFile, rename, unlink }, path, bytes)
  return markDocument(path)
}

/**
 * Where a copy is kept: `finances.emd` labelled `pre-import` is `finances.pre-import.emd`,
 * in the document's folder of earlier copies, never beside it. The label is a
 * word, never a path, so the copy cannot land anywhere else.
 */
export function backupPathFor(root: string, path: string, label: string): string {
  // Sixty: a named copy's label carries its moment and a slug.
  if (!/^[A-Za-z0-9-]{1,60}$/.test(label)) throw new Error('A backup is labelled with a word.')
  return join(earlierCopiesFolder(root, path), namedCopyName(basename(path), label))
}

/**
 * Keep a copy as it was, once: an existing copy is left and `undefined` comes
 * back — the `wx` flag refuses rather than checking first, which would race.
 * **A `before-…` label prunes its own kind** past `NAMED_COPIES_KEPT`, only files
 * `isNamedCopyOf` recognises; any other label is kept for good. The folder records whose it is.
 */
export async function writeBackup(
  root: string,
  path: string,
  bytes: Uint8Array,
  label: string,
): Promise<string | undefined> {
  const target = backupPathFor(root, path, label)
  const folder = dirname(target)
  await mkdir(folder, { recursive: true })
  try {
    await writeFile(target, bytes, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return undefined
    throw error
  }
  if (label.startsWith(NAMED_COPY_PREFIX)) await pruneNamedCopies(path, target)
  await recordBackupFolder(backupFileSystem, folder, resolve(path))
  return target
}

/** Remove this document's named copies past the newest `NAMED_COPIES_KEPT`, `keep` among them. */
async function pruneNamedCopies(path: string, keep: string): Promise<readonly string[]> {
  const folder = dirname(keep)
  const pruned = namedCopiesPast(basename(path), await readdir(folder), basename(keep)).map((each) => join(folder, each))
  // A copy that cannot be removed now is removed by the next one; it never fails the copy just kept.
  for (const file of pruned) await unlink(file).catch(() => undefined)
  return pruned
}

/** This document's folder of earlier copies — the plugin's too, from the same pieces in `copies.ts`. */
export function earlierCopiesFolder(root: string, path: string): string {
  return join(root, documentBackupFolderName(resolve(path), process.platform))
}

/** Rolling and named copies, newest first; none when the folder is not there. */
export async function listEarlierCopies(root: string, path: string): Promise<readonly EarlierCopy[]> {
  const folder = earlierCopiesFolder(root, path)
  const name = basename(path)
  let names: readonly string[]
  try {
    names = await readdir(folder)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const copies: EarlierCopy[] = []
  for (const each of names) {
    const rolling = rollingCopyMoment(name, each)
    const named = rolling === undefined ? namedCopyMoment(name, each) : undefined
    const at = rolling ?? named
    if (at === undefined) continue
    const size = (await stat(join(folder, each))).size
    const before = named === undefined ? undefined : namedCopyBefore(name, each)
    copies.push(before === undefined ? { name: each, at, size } : { name: each, at, size, before })
  }
  return copies.sort(newestEarlierCopyFirst(name))
}

/**
 * Put an earlier copy back, in an order that loses nothing: its bytes are read
 * first — the copy of the current file may prune the oldest — then the current
 * file is copied, then the earlier bytes are written atomically. `copy` is a name
 * `listEarlierCopies` gave, never a path; any other is refused.
 */
export async function restoreEarlierCopy(
  root: string,
  path: string,
  copy: string,
  at: Date = new Date(),
  known: readonly string[] = [],
): Promise<{ readonly safetyCopy: string; readonly mark: DocumentMark }> {
  const name = basename(path)
  if (rollingCopyMoment(name, copy) === undefined && namedCopyMoment(name, copy) === undefined) {
    throw new Error('That is not an earlier copy of this document.')
  }
  const folder = earlierCopiesFolder(root, path)
  const bytes = new Uint8Array(await readFile(join(folder, copy)))

  await mkdir(folder, { recursive: true })
  const safetyCopy = join(
    folder,
    await claimRollingCopy(name, at, async (candidate) => {
      try {
        await copyFile(path, join(folder, candidate), constants.COPYFILE_EXCL)
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
        throw error
      }
    }),
  )
  const pruned = rollingCopiesPast(name, await readdir(folder), basename(safetyCopy))
  // A copy that cannot be removed now is removed by the next one; it never fails the restore.
  for (const each of pruned) await unlink(join(folder, each)).catch(() => undefined)
  // The plugin's housekeeping too. `known` is the recents, which name a folder with no record.
  await recordBackupFolder(backupFileSystem, folder, resolve(path))
  await sweepBackupFolders(backupFileSystem, {
    root,
    keep: basename(folder),
    now: at.getTime(),
    platform: process.platform,
    known,
  })

  return { safetyCopy, mark: await writeDocument(path, bytes) }
}

/** `node:fs` and `node:path`, as the sweep in `copies.ts` asks for them. */
const backupFileSystem = nodeBackupFileSystem({ readdir, lstat, stat, readFile, writeFile, rm }, { join, parse })

/** Emerald's whole folder of earlier copies, for Help › About: where, how large, for how many documents. */
export function measureEarlierCopies(root: string): Promise<BackupsFolder> {
  return measureBackupsFolder(backupFileSystem, root)
}

async function markDocument(path: string): Promise<DocumentMark> {
  const info = await stat(path)
  // Rounded: `mtimeMs` has sub-millisecond digits on some filesystems, and the
  // renderer's `lastModified` is whole milliseconds; both halves' marks must agree.
  return { lastModified: Math.round(info.mtimeMs), size: info.size }
}

/** `markDocument`, but a file moved, renamed, deleted or locked is an answer, not a throw. */
export async function readDocumentMark(path: string): Promise<DocumentMarkReading> {
  try {
    return { kind: 'mark', mark: await markDocument(path) }
  } catch (error) {
    return { kind: 'unreadable', reason: errorText(error) }
  }
}

export interface DocumentWatcher {
  /** Watch this document, or stop watching when `undefined`. */
  watch(path: string | undefined): Promise<void>
  /** What we just wrote, so our own save is not reported back as someone else's. */
  noteOurWrite(path: string, mark: DocumentMark): void
  close(): void
}

/**
 * One watch at a time, as there is one open document. `notify` fires only when
 * the mark moved off what we last saw: our own saves are silent (`noteOurWrite`
 * moves it first), and a touch that changed nothing raises no conflict bar.
 */
export function createDocumentWatcher(notify: () => void): DocumentWatcher {
  let watched: string | undefined
  let known: DocumentMark | undefined
  let handle: FSWatcher | undefined
  let polled: string | undefined
  let timer: NodeJS.Timeout | undefined
  let closed = false

  function stop(): void {
    handle?.close()
    handle = undefined
    if (polled !== undefined) {
      unwatchFile(polled)
      polled = undefined
    }
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    watched = undefined
    known = undefined
  }

  function settle(): void {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      void compare()
    }, SETTLE_MS)
    timer.unref?.()
  }

  async function compare(): Promise<void> {
    const path = watched
    if (path === undefined || closed) return
    const reading = await readDocumentMark(path)
    // The document changed underneath the watcher itself while we were asking.
    if (watched !== path) return

    if (reading.kind === 'unreadable') {
      // Moved, renamed or deleted: the renderer is prompted to ask, and finds out itself.
      if (known === undefined) return
      known = undefined
      notify()
      return
    }

    if (known !== undefined && !marksDiffer(known, reading.mark)) return
    // Only so one change is not reported twice; the renderer compares against its own mark.
    known = reading.mark
    notify()
  }

  /**
   * `fs.watch` on the directory, filtered to one name; where it cannot run — a
   * network share, an exhausted inotify budget — `fs.watchFile` polls instead.
   */
  function start(path: string): void {
    const name = basename(path)
    try {
      const opened = watch(dirname(path), { persistent: false }, (_event, changed) => {
        if (changed === null || basename(changed.toString()) === name) settle()
      })
      opened.on('error', () => {
        opened.close()
        if (handle === opened) handle = undefined
        pollInstead(path)
      })
      handle = opened
    } catch {
      pollInstead(path)
    }
  }

  function pollInstead(path: string): void {
    if (closed || watched !== path || polled !== undefined) return
    polled = path
    watchFile(path, { persistent: false, interval: POLL_MS }, () => settle())
  }

  return {
    async watch(path: string | undefined): Promise<void> {
      stop()
      if (path === undefined || closed) return
      watched = path
      // The first event is compared with the file as watching began, not with nothing.
      const reading = await readDocumentMark(path)
      if (watched !== path) return
      known = reading.kind === 'mark' ? reading.mark : undefined
      start(path)
    },

    noteOurWrite(path: string, mark: DocumentMark): void {
      if (watched !== undefined && resolve(watched) === resolve(path)) known = mark
    },

    close(): void {
      closed = true
      stop()
    },
  }
}
