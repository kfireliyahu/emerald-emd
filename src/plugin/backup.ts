/**
 * The copy taken before a mutating batch, and where it goes: Emerald's own
 * per-user folder (`backupsRoot` in `electron/copies.ts`), one folder per
 * document, never beside it (D-455, D-470) — File › *Earlier copies of this
 * document* lists them to restore.
 *
 * A dry run catches the change you can see is wrong; the copy catches the one
 * you recognise afterwards. `create_document` takes none: a copy of a file that
 * did not exist a moment ago restores nothing.
 */

import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, parse, resolve } from 'node:path'

import { backupsRoot, claimRollingCopy, documentBackupFolderName, recordBackupFolder, sweepBackupFolders, nodeBackupFileSystem, namedCopiesPast, namedCopyLabel, namedCopyName, newestRollingCopyFirst, rollingCopiesPast, rollingCopyMoment } from '../../electron/copies.ts'

export { BACKUPS_KEPT } from '../../electron/copies.ts'

/**
 * The folder this document's copies go to: Emerald's own, per user
 * (`EMERALD_BACKUPS_DIR` moves it, which is how the tests keep out of the real
 * one), then one folder per document.
 */
export function backupFolderFor(documentPath: string): string {
  return join(backupsRootHere(), documentBackupFolderName(resolve(documentPath), process.platform))
}

function backupsRootHere(): string {
  return backupsRoot(process.platform, process.env, homedir())
}

/** `node:fs` and `node:path`, as the sweep in `electron/copies.ts` asks for them. */
const backupFileSystem = nodeBackupFileSystem({ readdir, lstat, stat, readFile, writeFile, rm }, { join, parse })

export interface BackupResult {
  readonly path: string
  /** Older copies removed to keep the folder from growing without end. */
  readonly pruned: readonly string[]
  /**
   * Other documents' folders removed: their document is gone and their newest
   * copy is past `ORPHANED_COPIES_DAYS` (D-457). Empty for a named copy.
   */
  readonly swept?: readonly string[]
}

/**
 * Copy the document into its folder, then prune the oldest copies past
 * `BACKUPS_KEPT` by the moment in their names. Named to the millisecond, never
 * over a copy already there: two batches inside one millisecond take `-2`.
 *
 * Then (D-457) the folder records whose it is, and folders of documents that are
 * gone are swept once their newest copy is past `ORPHANED_COPIES_DAYS` — `at` is
 * the sweep's clock too. Neither can fail the copy.
 */
export async function backupDocument(documentPath: string, at: Date = new Date()): Promise<BackupResult> {
  const resolved = resolve(documentPath)
  const root = backupsRootHere()
  const folderName = documentBackupFolderName(resolved, process.platform)
  const folder = join(root, folderName)
  const name = basename(documentPath)
  await mkdir(folder, { recursive: true })
  const path = join(
    folder,
    await claimRollingCopy(name, at, (candidate) => copyExclusive(documentPath, join(folder, candidate))),
  )

  const pruned = rollingCopiesPast(name, await readdir(folder), basename(path)).map((one) => join(folder, one))
  for (const one of pruned) await unlink(one).catch(() => undefined)

  await recordBackupFolder(backupFileSystem, folder, resolved)
  const swept = await sweepBackupFolders(backupFileSystem, {
    root,
    keep: folderName,
    now: at.getTime(),
    platform: process.platform,
  })

  return { path, pruned, swept }
}

/**
 * **A copy kept before something, by name** (D-399): before a read or a batch of
 * `NAMED_COPY_ROWS` rows or more, and whenever `keep_copy` is asked — so the
 * copy from before an import outlives the rolling ones. Pruned only against its
 * own kind, the last `NAMED_COPIES_KEPT`, never a file `isNamedCopyOf` does not
 * recognise, so a copy somebody named by hand stays.
 *
 * **Oldest by the moment in its name, not its mtime**: `copyFile` keeps the
 * document's own modification time on Windows, so every copy claims the same
 * moment. Two in one second with the same slug are one: the first is kept.
 */
export async function keepNamedCopy(
  documentPath: string,
  what: string,
  at: Date = new Date(),
): Promise<BackupResult> {
  const folder = backupFolderFor(documentPath)
  const name = basename(documentPath)
  const path = join(folder, namedCopyName(name, namedCopyLabel(what, at)))
  await mkdir(folder, { recursive: true })

  try {
    await copyFile(documentPath, path, constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }

  const pruned = namedCopiesPast(name, await readdir(folder), basename(path)).map((one) => join(folder, one))
  for (const one of pruned) await unlink(one).catch(() => undefined)
  await recordBackupFolder(backupFileSystem, folder, resolve(documentPath))

  return { path, pruned }
}

/** Copy `from` to `to` unless `to` is there already; `false` when it was. */
async function copyExclusive(from: string, to: string): Promise<boolean> {
  try {
    await copyFile(from, to, constants.COPYFILE_EXCL)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

/** The names of this document's copies in its folder, oldest first — none when the folder is not there yet. */
export async function listBackups(documentPath: string): Promise<readonly string[]> {
  const name = basename(documentPath)
  try {
    return (await readdir(backupFolderFor(documentPath)))
      .filter((one) => rollingCopyMoment(name, one) !== undefined)
      .sort(newestRollingCopyFirst(name))
      .reverse()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}
