/**
 * **A document's copies, named and swept** — the second file in `electron/` that `src/` imports
 * (M67 U9, DUP-31), split from `bridge.ts` so the contract holds only the contract.
 *
 * A named copy (M34 U6, D-399), the atomic write beside it, the earlier copies kept in Emerald's own
 * folder (M45 U4, D-455) and the sweep that cleans that folder up (M45 F3, D-457): pure naming over
 * file names and dates, and a file system handed in, so the shell, the renderer's desktop storage and
 * the plugin's backups name a copy one way. Like `bridge.ts` it imports nothing at run time but a
 * dependency-free hash from `src/core/`.
 */

import type * as NodeFs from 'node:fs/promises'
import type * as NodePath from 'node:path'
import { folderHash } from '../src/core/hash.ts'
import { DOCUMENT_EXTENSION, type DocumentMark } from './bridge.ts'

// --- a named copy (M34 U6, D-399) ---------------------------------------------

/**
 * A copy kept **before** something — a read, a large batch, or because somebody
 * asked — named for it and kept apart from the plugin's rolling five `.bak`
 * copies, so a run of small writes cannot push the copy from before an import
 * out of the folder (D-399).
 *
 * `memory.emd` before reading `tasks.csv` on 6 October is
 * `memory.before-20261006T120512-reading-tasks-csv.emd`: an `.emd` that opens
 * like any other, sorting by when — **in the document's folder of earlier
 * copies, beside the rolling ones, never beside the document** (M48 U4, D-470,
 * amending D-455: the first big write of a session left one in a project folder
 * that was a git repository). Here rather than in
 * either half because both write one — the plugin with `copyFile`, the shell
 * from the page's bytes — and the two must name and prune them alike. Pure, so
 * the page imports it for nothing.
 */
export const NAMED_COPY_PREFIX = 'before-'

/** How many named copies are kept per document; the oldest goes when one more is made. */
export const NAMED_COPIES_KEPT = 3

/**
 * A write of this many rows or more takes a named copy first, read or batch
 * alike (D-399). Below it the rolling copies are enough: a slip of a few rows
 * is put right by hand, and a copy per small write would push the one that
 * matters out of the three.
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
 * The label a named copy carries between the document's stem and `.emd`.
 * The moment first, so a folder sorted by name is sorted by when; the slug
 * may be empty — a word that is all Hebrew has no ASCII to keep — and the
 * copy is still named for the moment it was kept.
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
 * Which of a folder's file names are this document's named copies past the newest
 * `NAMED_COPIES_KEPT`, counting `kept` — the one just made — among those kept.
 * Oldest by the moment in the name (D-399). The shell and the plugin each list the
 * folder and remove what this returns; the choosing is here so they choose alike.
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
 * `reading tasks csv`, and a slug that was all Hebrew is `''`. Lossy on purpose —
 * a file name is all there is to read it from.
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

/**
 * Whether two marks of a file say it changed: a different size or modification
 * time. The shell's watcher and the page's disk check ask it alike.
 */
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
 * **How often a rename that another program's hold refused is tried** (M47 U7):
 * six times, a fifth of a second apart — about a second. Windows refuses to
 * rename over a file another process has open, and the app holding a document
 * while a conversation writes it is the ordinary case, not a fault; two writes
 * to a document open in the app failed with `EPERM` and were retried by hand.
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
 * so a reader sees the old bytes or the new and never half of either. The shell's
 * save and every writing MCP tool go through it.
 *
 * The scratch name carries the pid, so two processes cannot collide on it. A
 * failed write or rename removes it — a stray `.saving-1234` beside somebody's
 * document is its own small betrayal of a document-based app — and cleaning up
 * never replaces the error that actually matters. A rename refused because the
 * file is held open is tried again for about a second first (`RENAME_TRIES`).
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

// --- earlier copies, in Emerald's own folder (M45 U4, D-455) ------------------

/**
 * **The copy the plugin takes before a mutating batch lives in Emerald's own
 * folder, not beside the document** (D-455, amending D-098). Timestamped copies
 * beside a document filled the person's folder with files nobody named; a
 * desktop app keeps its recovery copies in a per-user folder of its own, and the
 * app's File menu lists them to restore — which is what answers D-098's reason
 * for putting them beside the document, *a backup the user cannot find is not a
 * backup*. **Named copies (D-399) go there too** (M48 U4, D-470, reversing
 * D-455's last clause, which kept them beside the document): the same folder,
 * the same list, still named for what they came before and pruned only against
 * their own kind.
 *
 * Here, pure, because both halves write one — the plugin with `copyFile` before
 * a batch, the shell before a restore — and list or prune them, and the two must
 * agree on the folder, the names and which go.
 */

/** How many timestamped copies are kept per document; the oldest goes when one more is made. */
export const BACKUPS_KEPT = 5

/** Points the whole folder somewhere else — how a test keeps out of the real one. */
export const BACKUPS_ROOT_VARIABLE = 'EMERALD_BACKUPS_DIR'

const ROLLING_COPY_SUFFIX = '.bak'

/**
 * Emerald's own folder of earlier copies, for this user on this machine: local,
 * never roaming, and computed in plain Node terms because the plugin runs
 * without Electron (and Electron's `userData` is roaming on Windows).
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
 * The one document's folder inside the root: its name, so a person can tell
 * which document it is, and a short hash of its absolute path, so two
 * `finances.emd` in different folders keep apart. `household.emd` is
 * `household-` and eight hex digits.
 *
 * The path is taken resolved; on Windows it is compared as the file system
 * compares it — either separator, any case — so the plugin handed
 * `f:/home/household.emd` and the shell handed `F:\home\household.emd` by a
 * dialog find the same folder.
 */
export function documentBackupFolderName(resolvedPath: string, platform: string): string {
  const key = platform === 'win32' ? resolvedPath.replace(/\//g, '\\').toLowerCase() : resolvedPath
  const name = resolvedPath.split(/[\\/]/).pop() ?? resolvedPath
  return `${documentStem(name)}-${folderHash(key)}`
}


/**
 * `household.emd.20260823T171242.315.bak` — sortable, to the millisecond, and
 * free of the colons Windows will not put in a file name. Not an `.emd`, so a
 * person browsing the folder does not open one and save into it by accident:
 * the way back is the app's *Earlier copies of this document*.
 *
 * **To the millisecond, and a counter past that** (M45 F2): named to the second,
 * two batches inside one second wrote one name and the second copy replaced the
 * first — seen live, two writes at 12:11:12 left one copy. A second copy in the
 * same millisecond is `….315-2.bak`, the third `-3`; `claimRollingCopy` is the
 * one way either half finds the free one. Copies named to the second before
 * that are still read, as the moment's first millisecond.
 */
export function rollingCopyName(documentName: string, at: Date, sequence = 1): string {
  const stamp = at.toISOString().replace(/[-:]/g, '').replace(/Z$/, '')
  return `${documentName}.${stamp}${sequence > 1 ? `-${sequence}` : ''}${ROLLING_COPY_SUFFIX}`
}

/**
 * Take the first free rolling-copy name for this moment: `claim` makes the copy
 * under a name and answers `false` when that name is already taken (a
 * `COPYFILE_EXCL` that met `EEXIST`), and the counter goes up until one is free.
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
 * Newest first, for `sort`: by the moment in the name, then by the counter —
 * never by the name's letters, because `….315-2.bak` sorts before `….315.bak`
 * as text and is the later of the two. Names that are not this document's
 * rolling copies go last.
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
 * Which of a folder's names are this document's rolling copies past the newest
 * `BACKUPS_KEPT`, counting `kept` — the one just made — among those kept. Newest
 * by the moment in the name rather than D-098's mtime: the folder is Emerald's
 * own, so every name in it is one this code wrote, and the name is the moment
 * the copy was taken where the mtime is the document's.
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
  /**
   * A named copy's word for what it came before (`reading tasks csv`, or `''`
   * when its slug was all Hebrew); absent for a rolling copy (M48 U4, D-470).
   */
  readonly before?: string
}

/**
 * Newest first across both kinds, for the File menu: by moment, then — inside
 * one second, where a named copy is stamped to the second and a rolling one to
 * the millisecond — the rolling copies' own order, then by name.
 */
export function newestEarlierCopyFirst(documentName: string): (a: EarlierCopy, b: EarlierCopy) => number {
  const rolling = newestRollingCopyFirst(documentName)
  return (a, b) =>
    b.at - a.at ||
    (a.before === undefined && b.before === undefined ? rolling(a.name, b.name) : 0) ||
    (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)
}

// --- the folder cleans up after itself (M45 F3, D-457) -------------------------

/**
 * **A document's folder goes once the document is gone and its copies are old**
 * (M45 F3, D-457, amending D-455). The last five copies per document cap one
 * folder; nothing capped the folders, so a renamed, moved or deleted document
 * left five copies of itself for good. So each folder says whose it is, and
 * every copy either half takes sweeps the others.
 *
 * Deleting is the dangerous half, so the sweep is narrow on purpose:
 *
 * - only a real directory directly inside the root, named as this code names
 *   one — never a link, so it cannot be walked out of the root;
 * - only when its document is **known to be gone**: its record names a path
 *   that hashes back to the folder's own name, and nothing is at that path while
 *   the drive it was on is there (a drive that is not plugged in is not a gone
 *   document);
 * - and only when its newest copy, by the moment in its name, is more than
 *   `ORPHANED_COPIES_DAYS` old — rolling or named alike (D-470).
 *
 * A folder with no record — one made before this, until the next copy into it
 * writes one — is swept only when a path this process knows (the shell's recents)
 * hashes to its name and is gone in the same sense. Anything the sweep cannot
 * read, it leaves. And it never throws: it rides on a write, and housekeeping
 * that fails is tried again by the next copy, while a write that fails is lost.
 */

/** How long a gone document's copies are kept after the last one was taken (2026-10-09). */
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
 * **`node:fs` and `node:path`, as the sweep asks for them** — once, for the shell's
 * saves and the plugin's alike (M67 U8, DUP-14). Each hands in its own imports, so
 * this file still imports nothing that runs: the renderer reads it too.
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

/**
 * Write the folder's record unless it has one: the first copy into a new folder,
 * and the next copy into a folder made before records existed. Never throws —
 * a folder without a record is only one the sweep leaves alone.
 */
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
  // A named copy counts as a copy (M48 U4, D-470): a folder of only named
  // copies goes 30 days after the newest, like any other.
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
