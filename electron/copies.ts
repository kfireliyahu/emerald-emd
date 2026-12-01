/**
 * **A document's copies, named and swept** — the second file in `electron/` that
 * `src/` imports. Named copies, the atomic write, the earlier copies kept in
 * Emerald's own folder and the sweep that cleans it: pure naming over file names
 * and dates with a file system handed in, so the shell, the renderer's desktop
 * storage and the plugin name a copy one way. It imports nothing at run time
 * but a dependency-free hash from `src/core/`.
 */

import type * as NodeFs from 'node:fs/promises'
import type * as NodePath from 'node:path'
import { folderHash } from '../src/core/hash.ts'
import { DOCUMENT_EXTENSION, type DocumentMark } from './bridge.ts'

// --- a named copy -----------------------------------------------------

/**
 * A copy kept **before** something — a read, a large batch, or on request — named
 * for it and pruned apart from the rolling `.bak` copies, so a run of small writes
 * cannot push out the copy from before an import (D-399).
 * `memory.before-20261006T120512-reading-tasks-csv.emd` opens like any `.emd`,
 * sorts by when, and lives **in the document's folder of earlier copies, never
 * beside the document** (D-470) — a project folder may be a git repository.
 */
export const NAMED_COPY_PREFIX = 'before-'

/** How many named copies are kept per document; the oldest goes when one more is made. */
export const NAMED_COPIES_KEPT = 3

/**
 * A write of this many rows or more takes a named copy first. Below it the
 * rolling copies are enough, and a copy per small write would push out the one that matters.
 */
export const NAMED_COPY_ROWS = 100

/** `reading tasks.csv` → `reading-tasks-csv`: a word for a file name, at most 24 characters. */
export function namedCopySlug(what: string): string {
  return what
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
}

/**
 * The label between the document's stem and `.emd`: the moment first, so sorting
 * by name sorts by when. The slug may be empty — an all-Hebrew word has no ASCII to keep.
 */
export function namedCopyLabel(what: string, at: Date): string {
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
  const slug = namedCopySlug(what)
  return `${NAMED_COPY_PREFIX}${stamp}${slug === '' ? '' : `-${slug}`}`
}

/** `memory.emd` → `memory`: what a copy beside it is named after. */
export function documentStem(name: string): string {
  return name.toLowerCase().endsWith(DOCUMENT_EXTENSION) ? name.slice(0, -DOCUMENT_EXTENSION.length) : name
}

/** The file name a copy with this label has beside a document with this name. */
export function namedCopyName(documentName: string, label: string): string {
  return `${documentStem(documentName)}.${label}${DOCUMENT_EXTENSION}`
}

/**
 * This document's named copies past the newest `NAMED_COPIES_KEPT`, counting
 * `kept` — the one just made — among them, oldest by the moment in the name.
 * The shell and the plugin each remove what this returns, so they choose alike.
 */
export function namedCopiesPast(documentName: string, names: readonly string[], kept: string): readonly string[] {
  return names
    .filter((each) => isNamedCopyOf(documentName, each) && each !== kept)
    .sort()
    .reverse()
    .slice(NAMED_COPIES_KEPT - 1)
}

/** Whether `candidate` is one of this document's named copies — what pruning may remove, and nothing else. */
export function isNamedCopyOf(documentName: string, candidate: string): boolean {
  const head = `${documentStem(documentName)}.${NAMED_COPY_PREFIX}`
  return (
    candidate.startsWith(head) &&
    candidate.endsWith(DOCUMENT_EXTENSION) &&
    /^\d{8}T\d{6}(-[a-z0-9-]+)?$/.test(candidate.slice(head.length, -DOCUMENT_EXTENSION.length))
  )
}

/** The moment a named copy of this document was kept, from its name; `undefined` when `candidate` is not one. */
export function namedCopyMoment(documentName: string, candidate: string): number | undefined {
  if (!isNamedCopyOf(documentName, candidate)) return undefined
  return anyNamedCopyMoment(candidate)
}

/**
 * What a named copy came before, as its name keeps it: `reading-tasks-csv` is
 * `reading tasks csv`, an all-Hebrew slug `''`. Lossy: the file name is all there is.
 */
export function namedCopyBefore(documentName: string, candidate: string): string | undefined {
  if (!isNamedCopyOf(documentName, candidate)) return undefined
  const head = `${documentStem(documentName)}.${NAMED_COPY_PREFIX}`
  return candidate
    .slice(head.length + 'YYYYMMDDTHHMMSS'.length, -DOCUMENT_EXTENSION.length)
    .replace(/^-/, '')
    .replace(/-/g, ' ')
}

const ANY_NAMED_COPY = /\.before-(\d{8}T\d{6})(?:-[a-z0-9-]+)?\.emd$/

/** The moment of a named copy of any document, from its name; `undefined` when it is not one. */
export function anyNamedCopyMoment(candidate: string): number | undefined {
  const found = ANY_NAMED_COPY.exec(candidate)
  return found?.[1] === undefined ? undefined : readStamp(found[1])?.at
}

/** Whether two marks say the file changed; the shell's watcher and the page's disk check ask it alike. */
export function marksDiffer(a: DocumentMark, b: DocumentMark): boolean {
  return a.lastModified !== b.lastModified || a.size !== b.size
}

/** What an atomic write needs from `node:fs/promises` and the process — handed in, so this file stays pure. */
export interface AtomicWriter {
  readonly pid: number
  writeFile(path: string, bytes: Uint8Array): Promise<void>
  rename(from: string, to: string): Promise<void>
  unlink(path: string): Promise<void>
  /** A pause between renames a held file refused; a timer when left out. */
  wait?(ms: number): Promise<void>
}

/**
 * **How often a rename refused by another program's hold is tried**: six times,
 * a fifth of a second apart. Windows refuses to rename over a file another
 * process has open, and the app holding a document a conversation writes is the ordinary case.
 */
export const RENAME_TRIES = 6
const RENAME_PAUSE_MS = 200

/** The codes a held file is refused with — on Windows, by whoever has it open. */
const HELD_CODES: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY'])

async function renameOver(io: AtomicWriter, from: string, to: string): Promise<void> {
  const wait = io.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  for (let tried = 1; ; tried += 1) {
    try {
      await io.rename(from, to)
      return
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (typeof code !== 'string' || !HELD_CODES.has(code)) throw error
      if (tried >= RENAME_TRIES) {
        throw new Error(
          `${to} is held open by another program — the Emerald app, when the document is open there — and ` +
            `could not be replaced after ${String(RENAME_TRIES)} tries over a second (${code}). The document ` +
            'is as it was; close it there, or let its own save finish, and try again.',
        )
      }
      await wait(RENAME_PAUSE_MS)
    }
  }
}

/**
 * Write a document atomically: to a scratch name beside it, then renamed over it,
 * so a reader sees the old bytes or the new, never half. The shell's save and
 * every writing MCP tool go through it. The scratch name carries the pid, so two
 * processes cannot collide; a failure removes it, and cleaning up never replaces
 * the error that matters.
 */
export async function writeAtomically(io: AtomicWriter, path: string, bytes: Uint8Array): Promise<void> {
  const temporary = `${path}.saving-${String(io.pid)}`
  try {
    await io.writeFile(temporary, bytes)
    await renameOver(io, temporary, path)
  } catch (error) {
    await io.unlink(temporary).catch(() => undefined)
    throw error
  }
}

// --- earlier copies, in Emerald's own folder --------------------------

/**
 * **Copies taken before a write live in Emerald's own per-user folder, not beside
 * the document** (D-455), and the File menu lists them to restore. Named copies
 * go there too, pruned only against their own kind. The plugin and the shell
 * both write and prune them, so they must agree on the folder, names and which go.
 */

/** How many timestamped copies are kept per document; the oldest goes when one more is made. */
export const BACKUPS_KEPT = 5

/** Points the whole folder somewhere else — how a test keeps out of the real one. */
export const BACKUPS_ROOT_VARIABLE = 'EMERALD_BACKUPS_DIR'

const ROLLING_COPY_SUFFIX = '.bak'

/**
 * Emerald's folder of earlier copies for this user: local, never roaming, and in
 * plain Node terms because the plugin runs without Electron (whose `userData` roams on Windows).
 *
 * - Windows: `%LOCALAPPDATA%\Emerald\Backups`
 * - macOS: `~/Library/Application Support/Emerald/Backups`
 * - Linux: `$XDG_STATE_HOME/emerald/backups`, else `~/.local/state/emerald/backups`
 */
export function backupsRoot(
  platform: string,
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  const override = env[BACKUPS_ROOT_VARIABLE]
  if (override !== undefined && override !== '') return override
  if (platform === 'win32') {
    const local = env['LOCALAPPDATA']
    const base = local !== undefined && local !== '' ? local : `${home}\\AppData\\Local`
    return `${base}\\Emerald\\Backups`
  }
  if (platform === 'darwin') return `${home}/Library/Application Support/Emerald/Backups`
  // The XDG spec ignores a relative value, and so do we.
  const state = env['XDG_STATE_HOME']
  const base = state !== undefined && state.startsWith('/') ? state : `${home}/.local/state`
  return `${base}/emerald/backups`
}

/**
 * One document's folder in the root: its stem, so a person can tell which, and a
 * hash of its absolute path, so two `finances.emd` keep apart — `household-` and
 * eight hex digits. On Windows the path is hashed as the file system compares it,
 * either separator and any case, so `f:/home/household.emd` and `F:\home\household.emd` meet.
 */
export function documentBackupFolderName(resolvedPath: string, platform: string): string {
  const key = platform === 'win32' ? resolvedPath.replace(/\//g, '\\').toLowerCase() : resolvedPath
  const name = resolvedPath.split(/[\\/]/).pop() ?? resolvedPath
  return `${documentStem(name)}-${folderHash(key)}`
}


/**
 * `household.emd.20260823T171242.315.bak` — sortable, free of the colons Windows
 * refuses, and not an `.emd`, so nobody opens one and saves into it by accident.
 * **To the millisecond, then a counter** (`….315-2.bak`): two writes in one second
 * once left one copy. `claimRollingCopy` finds the free one. Older names stamped
 * to the second still read, as that second's first millisecond.
 */
export function rollingCopyName(documentName: string, at: Date, sequence = 1): string {
  const stamp = at.toISOString().replace(/[-:]/g, '').replace(/Z$/, '')
  return `${documentName}.${stamp}${sequence > 1 ? `-${sequence}` : ''}${ROLLING_COPY_SUFFIX}`
}

/**
 * The first free rolling-copy name for this moment: `claim` makes the copy and
 * answers `false` when the name is taken (`COPYFILE_EXCL` meeting `EEXIST`).
 */
export async function claimRollingCopy(
  documentName: string,
  at: Date,
  claim: (name: string) => Promise<boolean>,
): Promise<string> {
  for (let sequence = 1; ; sequence += 1) {
    const name = rollingCopyName(documentName, at, sequence)
    if (await claim(name)) return name
  }
}

interface RollingCopyStamp {
  readonly at: number
  readonly sequence: number
}

function readRollingCopy(documentName: string, candidate: string): RollingCopyStamp | undefined {
  const head = `${documentName}.`
  if (!candidate.startsWith(head) || !candidate.endsWith(ROLLING_COPY_SUFFIX)) return undefined
  return readStamp(candidate.slice(head.length, -ROLLING_COPY_SUFFIX.length))
}

const STAMP = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(?:\.(\d{3}))?(?:-([1-9]\d*))?/

function readStamp(text: string): RollingCopyStamp | undefined {
  const stamp = new RegExp(`^${STAMP.source}$`).exec(text)
  if (stamp === null) return undefined
  const [, year, month, day, hour, minute, second, milli, sequence] = stamp
  return {
    at: Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      Number(milli ?? 0),
    ),
    sequence: Number(sequence ?? 1),
  }
}

/** The moment a rolling copy of this document was taken, or `undefined` when `candidate` is not one. */
export function rollingCopyMoment(documentName: string, candidate: string): number | undefined {
  return readRollingCopy(documentName, candidate)?.at
}

/**
 * Newest first: by the moment in the name, then the counter — never as text,
 * where `….315-2.bak` sorts before the earlier `….315.bak`. Other names go last.
 */
export function newestRollingCopyFirst(documentName: string): (a: string, b: string) => number {
  return (a, b) => {
    const one = readRollingCopy(documentName, a)
    const two = readRollingCopy(documentName, b)
    if (one === undefined || two === undefined) return (one === undefined ? 1 : 0) - (two === undefined ? 1 : 0)
    return two.at - one.at || two.sequence - one.sequence
  }
}

/**
 * This document's rolling copies past the newest `BACKUPS_KEPT`, counting `kept`
 * among them. By the moment in the name, not the mtime, which is the document's.
 */
export function rollingCopiesPast(documentName: string, names: readonly string[], kept: string): readonly string[] {
  return names
    .filter((each) => each !== kept && rollingCopyMoment(documentName, each) !== undefined)
    .sort(newestRollingCopyFirst(documentName))
    .slice(BACKUPS_KEPT - 1)
}

/** One earlier copy, as the File menu lists it. */
export interface EarlierCopy {
  /** The file name inside the document's folder — what `restoreEarlierCopy` is handed back. */
  readonly name: string
  /** When it was taken, from its name. */
  readonly at: number
  readonly size: number
  /** A named copy's word for what it came before (`''` when all Hebrew); absent for a rolling copy. */
  readonly before?: string
}

/**
 * Newest first across both kinds: by moment, then the rolling copies' own order
 * (a named copy is stamped to the second, a rolling one to the millisecond), then by name.
 */
export function newestEarlierCopyFirst(documentName: string): (a: EarlierCopy, b: EarlierCopy) => number {
  const rolling = newestRollingCopyFirst(documentName)
  return (a, b) =>
    b.at - a.at ||
    (a.before === undefined && b.before === undefined ? rolling(a.name, b.name) : 0) ||
    (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)
}

// --- the folder cleans up after itself --------------------------------

/**
 * **A document's folder goes once the document is gone and its copies are old**
 * (D-457): each folder records whose it is, and every copy taken sweeps the others.
 * Deleting is the dangerous half, so the sweep is narrow:
 * - a real directory directly in the root, named as this code names one — never
 *   a link, so it cannot be walked out of the root;
 * - its document **known to be gone**: the record's path hashes back to the
 *   folder's name, and nothing is there while its drive is (an unplugged drive is not gone);
 * - its newest copy, rolling or named, older than `ORPHANED_COPIES_DAYS`.
 * A folder with no record is swept only when a known path (the shell's recents)
 * hashes to it and is gone. Whatever it cannot read, it leaves; and it never
 * throws, since it rides on a write.
 */

/** How long a gone document's copies are kept after the last one was taken. */
export const ORPHANED_COPIES_DAYS = 30

const DAY_MS = 86_400_000

/** The file in each document's folder that names its document's absolute path. Not a copy, and not an `.emd`. */
export const BACKUP_RECORD_NAME = 'document-path.txt'

/** What `documentBackupFolderName` makes: a stem, a dash, eight hex digits. */
const BACKUP_FOLDER_PATTERN = /^.+-[0-9a-f]{8}$/

const ANY_ROLLING_COPY = new RegExp(`\\.(${STAMP.source})\\${ROLLING_COPY_SUFFIX}$`)

/** The moment of a rolling copy of any document, from its name; `undefined` when it is not one. */
export function anyRollingCopyMoment(candidate: string): number | undefined {
  const found = ANY_ROLLING_COPY.exec(candidate)
  return found?.[1] === undefined ? undefined : readStamp(found[1])?.at
}

/** What a sweep and a record need from `node:fs/promises` and `node:path` — handed in, so this file stays pure. */
export interface BackupFileSystem {
  readdir(path: string): Promise<string[]>
  /** Never follows a link: a link is reported as one. */
  lstat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number }>
  stat(path: string): Promise<unknown>
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, text: string, options: { flag: 'wx' }): Promise<void>
  rm(path: string, options: { recursive: true; force: false }): Promise<void>
  join(...parts: string[]): string
  /** The root of a path — `F:\` or `/` — which says whether its drive is there at all. */
  rootOf(path: string): string
}

/**
 * **`node:fs` and `node:path`, as the sweep asks for them**, for the shell and the
 * plugin alike. Each hands in its own imports, so this file imports nothing that
 * runs: the renderer reads it too.
 */
export function nodeBackupFileSystem(
  fs: Pick<typeof NodeFs, 'readdir' | 'lstat' | 'stat' | 'readFile' | 'writeFile' | 'rm'>,
  path: Pick<typeof NodePath, 'join' | 'parse'>,
): BackupFileSystem {
  return {
    readdir: (at) => fs.readdir(at),
    lstat: (at) => fs.lstat(at),
    stat: (at) => fs.stat(at),
    readFile: (at, encoding) => fs.readFile(at, encoding),
    writeFile: (at, text, options) => fs.writeFile(at, text, options),
    rm: (at, options) => fs.rm(at, options),
    join: (...parts) => path.join(...parts),
    rootOf: (at) => path.parse(at).root,
  }
}

/** Write the folder's record unless it has one. Never throws: a folder without one is only left alone. */
export async function recordBackupFolder(fs: BackupFileSystem, folder: string, resolvedPath: string): Promise<void> {
  await fs.writeFile(fs.join(folder, BACKUP_RECORD_NAME), `${resolvedPath}\n`, { flag: 'wx' }).catch(() => undefined)
}

type Presence = 'present' | 'absent' | 'unknown'

/** Whether a document is at `path`: `absent` only when its drive answers and the file does not. */
async function presence(fs: BackupFileSystem, path: string): Promise<Presence> {
  try {
    await fs.stat(path)
    return 'present'
  } catch (error) {
    const code = (error as { code?: unknown }).code
    if (code !== 'ENOENT' && code !== 'ENOTDIR') return 'unknown'
  }
  try {
    await fs.stat(fs.rootOf(path))
    return 'absent'
  } catch {
    return 'unknown'
  }
}

export interface BackupSweep {
  readonly root: string
  /** The folder a copy was just taken into, which is never swept. */
  readonly keep: string
  /** Now, in milliseconds — the tests' clock. */
  readonly now: number
  readonly platform: string
  /** Paths this process knows — the shell's recents — which name a folder that has no record. */
  readonly known?: readonly string[]
}

/** Sweep the root's folders of gone documents; the names removed. Never throws. */
export async function sweepBackupFolders(fs: BackupFileSystem, sweep: BackupSweep): Promise<readonly string[]> {
  let names: readonly string[]
  try {
    names = await fs.readdir(sweep.root)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of names) {
    if (name === sweep.keep || !BACKUP_FOLDER_PATTERN.test(name)) continue
    const folder = fs.join(sweep.root, name)
    try {
      if (!(await isGoneDocumentsFolder(fs, folder, name, sweep))) continue
      await fs.rm(folder, { recursive: true, force: false })
      removed.push(name)
    } catch {
      // Left for the next copy to try again.
    }
  }
  return removed
}

async function isGoneDocumentsFolder(
  fs: BackupFileSystem,
  folder: string,
  name: string,
  sweep: BackupSweep,
): Promise<boolean> {
  const self = await fs.lstat(folder)
  if (self.isSymbolicLink() || !self.isDirectory()) return false

  const inside = await fs.readdir(folder)
  // A named copy counts: a folder of only named copies goes like any other.
  const moments = inside
    .map((each) => anyRollingCopyMoment(each) ?? anyNamedCopyMoment(each))
    .filter((at): at is number => at !== undefined)
  if (moments.length === 0) return false
  if (sweep.now - Math.max(...moments) <= ORPHANED_COPIES_DAYS * DAY_MS) return false

  let documentPath: string | undefined
  if (inside.includes(BACKUP_RECORD_NAME)) {
    const record = fs.join(folder, BACKUP_RECORD_NAME)
    const kind = await fs.lstat(record)
    if (kind.isSymbolicLink() || !kind.isFile() || kind.size > 4096) return false
    const text = (await fs.readFile(record, 'utf8')).replace(/\r?\n$/, '')
    // A record that does not hash back to its own folder is not one this code wrote.
    if (text === '' || /[\r\n]/.test(text) || documentBackupFolderName(text, sweep.platform) !== name) return false
    documentPath = text
  } else {
    documentPath = sweep.known?.find((path) => documentBackupFolderName(path, sweep.platform) === name)
  }
  return documentPath !== undefined && (await presence(fs, documentPath)) === 'absent'
}

/** The whole folder, as Help › About shows it: where, how large, and for how many documents. */
export interface BackupsFolder {
  readonly path: string
  readonly bytes: number
  readonly documents: number
}

/** Add up the root's document folders, one level down, following no link. An absent root is empty. */
export async function measureBackupsFolder(fs: BackupFileSystem, root: string): Promise<BackupsFolder> {
  let bytes = 0
  let documents = 0
  let names: readonly string[]
  try {
    names = await fs.readdir(root)
  } catch {
    return { path: root, bytes, documents }
  }
  for (const name of names) {
    const folder = fs.join(root, name)
    try {
      const kind = await fs.lstat(folder)
      if (kind.isSymbolicLink() || !kind.isDirectory()) continue
      documents += 1
      for (const each of await fs.readdir(folder)) {
        const file = await fs.lstat(fs.join(folder, each))
        if (file.isFile()) bytes += file.size
      }
    } catch {
      // Gone while we looked; it is not there to count.
    }
  }
  return { path: root, bytes, documents }
}
