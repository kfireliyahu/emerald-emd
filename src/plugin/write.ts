/**
 * The write path: creating a document, and saving one back.
 *
 * - **The document is replaced atomically**: a temp file beside it renamed over
 *   it, so a crash half-way leaves the original rather than a truncated SQLite
 *   file. It is the user's only copy (D-021).
 * - **Nothing is saved unless the work succeeded**: the mutation runs inside
 *   `inTransaction`, and the export happens only after it returns.
 */

import { open } from 'node:fs/promises'

import { err, ok, type Result } from '@/core/result.ts'
import {
  SCHEMA_VERSION,
  createDatabase,
  inTransaction,
} from '@/data/db/database.ts'
import { keepPack, type PackDescription } from '@/data/packs/packs.ts'
import { listFormats, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { exportEncoded, type DocumentEncoding } from '@/data/storage/encoding.ts'

import {
  noLedgerRefusal,
  openDocument,
  openDocumentForWriting,
  readDocument,
  refusalText,
  type DocumentProblem,
  type Document,
} from './document.ts'
import { collecting, firstTime, unsay } from './once.ts'
import { BACKUPS_KEPT, type BackupResult } from './backup.ts'
import { documentStore, type DocumentStore } from './store.ts'
import { NAMED_COPIES_KEPT, NAMED_COPY_ROWS, ORPHANED_COPIES_DAYS } from '../../electron/copies.ts'
import type { Language } from '@/i18n/language.ts'
import { commitArg, requireString, type Args } from './tools/tool.ts'
import { errorText } from '@/core/errorText.ts'

export { LOCK_STALE_MS, lockPathFor } from './store.ts'

/**
 * Put the document back through the call's store, **in the encoding the file
 * already had** (D-246) — never a default, which would be an opinion about
 * somebody else's file — given the version it was opened at.
 *
 * **Returns the store's refusal** (a document changed since it was read) as a
 * problem the caller renders, never thrown.
 */
async function saveDocument(
  store: DocumentStore,
  document: Document,
): Promise<DocumentProblem | undefined> {
  const encoded = await exportEncoded(document.db, document.encoding)
  // Thrown rather than returned: the work has already committed in memory, and
  // a refusal must abort the save rather than be a value somebody forgets to read.
  if (!encoded.ok) throw new Error(encoded.error)
  return putBack(store, document, encoded.value)
}

/** The bytes to the store, and its refusal as a problem. */
async function putBack(
  store: DocumentStore,
  document: Document,
  bytes: Uint8Array,
): Promise<DocumentProblem | undefined> {
  const written = await store.write(document.path, bytes, document.version)
  return written.ok ? undefined : { code: 'WRITE_REFUSED', message: written.error }
}

/**
 * Create a brand-new document at this build's schema.
 *
 * **Refuses a path that already exists**, with the `wx` open flag rather than a
 * check first, which would leave a window in which somebody's document gets
 * overwritten. There is deliberately no force flag.
 */
export async function createDocumentFile(
  path: string,
  /** The packs it starts with, in the order they are kept (D-405). */
  packs: readonly PackDescription[],
  /**
   * How the new file is stored (D-246): SQLite bytes unless asked. `emerald-mcp init` asks for
   * text when the document goes inside the repository, so it is committed and diffs.
   */
  encoding: DocumentEncoding = 'sqlite',
  /** The language a pack's seeded names are in — the ledger's categories (D-587). */
  language: Language = 'en',
): Promise<Result<number, DocumentProblem>> {
  const db = await createDatabase()
  // Each pack is kept before the first byte is written, as the Packs screen
  // would keep it on the open document — declared, converted and seeded.
  for (const pack of packs) {
    const kept = keepPack(db, pack, Date.now(), language)
    if (!kept.ok) {
      db.close()
      return err({ code: 'UNREADABLE', message: `Could not create ${path}: ${kept.error}` })
    }
  }
  const encoded = await exportEncoded(db, encoding)
  db.close()
  if (!encoded.ok) return err({ code: 'UNREADABLE', message: `Could not create ${path}: ${encoded.error}` })
  const bytes = encoded.value

  try {
    const handle = await open(path, 'wx')
    try {
      await handle.writeFile(bytes)
    } finally {
      await handle.close()
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST') {
      return err({
        code: 'ALREADY_EXISTS',
        message:
          `${path} already exists, and this tool will not overwrite a document. ` +
          'Choose another path, or ask `document_info` what is in the one that is there.',
      })
    }
    return err({
      code: 'UNREADABLE',
      message: `Could not create ${path}: ${errorText(error)}`,
    })
  }

  // `createDatabase` migrates to this build's schema by construction, so it is not read back.
  return ok(SCHEMA_VERSION)
}

/**
 * Open a document for writing, gate it, run the work, and save if it succeeded.
 *
 * A separate function from `readDocument` rather than a flag on it: **leaving
 * read-only should be visible in a diff** (D-094), by which helper a tool calls.
 *
 * **The pack is installed before the work, under the lock** (D-378), so the work
 * never meets an older shape; the backup, taken after the gate, is still the bytes on disk.
 */
export async function writeDocument(
  path: string,
  work: (document: Document) => string,
  options: { readonly afterGate?: (document: Document) => Promise<void> } = {},
): Promise<string> {
  return (await writeThrough(path, work, options)).text
}

/** What a write said, and whether anything was written — a refusal takes no note of a copy after it. */
interface Written {
  readonly text: string
  readonly written: boolean
}

function writeThrough(
  path: string,
  work: (document: Document) => string,
  options: { readonly afterGate?: (document: Document) => Promise<void> },
): Promise<Written> {
  // **One writer at a time, from read to rename**: otherwise two processes each
  // change their copy and the second rename silently undoes the first. The local
  // store holds a lock beside the file; a store whose write is conditional refuses instead.
  const store = documentStore()
  return store.exclusive(path, () => writeHeld(store, path, work, options))
}

async function writeHeld(
  store: DocumentStore,
  path: string,
  work: (document: Document) => string,
  options: { readonly afterGate?: (document: Document) => Promise<void> },
): Promise<Written> {
  const opened = await openDocumentForWriting(path)
  if (!opened.ok) return { text: refusalText(path, opened.error), written: false }

  const document = opened.value
  try {
    // Between the gate and the mutation, the only correct place for a backup: a
    // refused document leaves no copy, and one after the write copies the wrong
    // thing. The open document is handed over because whether a copy is wanted
    // can depend on what is in it (D-110); the bytes copied are still the disk's.
    await options.afterGate?.(document)
    const { value: answer, marked } = collecting(() => inTransaction(document.db, () => work(document)))
    // A refused write changed nothing, so its answer is false; and a note in it
    // was not said, so the retry says it.
    const refused = await saveDocument(store, document)
    if (refused !== undefined) {
      unsay(marked)
      return { text: refusalText(path, refused), written: false }
    }
    return { text: answer, written: true }
  } catch (error) {
    // Rolled back already; a ledger tool on a document with none says so.
    const refused = noLedgerRefusal(path, document.db, error)
    if (refused !== undefined) return { text: refused, written: false }
    throw error
  } finally {
    document.db.close()
  }
}

/**
 * Write, taking a copy first — but only when the document has something to
 * lose (D-110): one in its first run holds nothing older than the conversation.
 *
 * No dry run on purpose: these writes are additive or reversible by their own
 * tool, so the copy is what stands behind them.
 */
export async function writeWithBackup(
  path: string,
  needsBackup: (document: Document) => boolean,
  work: (document: Document) => string,
): Promise<string> {
  let backup: BackupResult | undefined
  const copies = documentStore().copies

  const { text: answer, written } = await writeThrough(path, work, {
    afterGate: async (document) => {
      // A store that keeps no copies of its own takes none here (D-562).
      if (copies === undefined || !needsBackup(document)) return
      try {
        backup = await copies.before(path)
      } catch (error) {
        throw new Error(
          'Refusing to write: the backup failed ' +
            `(${errorText(error)}). Nothing was changed.` +
            copiesAreIn(path),
        )
      }
    },
  })

  const note = backup === undefined || !written ? undefined : backupNoteOnce(path, backup)
  return note === undefined ? answer : [answer, '', note].join('\n')
}

/**
 * **Where the copies go, said once per document per run** (D-661): the copy is
 * still taken every time, but a session of forty writes need not read the same
 * paragraph forty times. A sweep of a gone document's copies is said whenever it
 * happens; `keep_copy`, a named copy and a refusal always name the folder.
 */
function backupNoteOnce(path: string, backup: BackupResult): string | undefined {
  if (firstTime('copies', path)) return backupNote(backup)
  const swept = sweptNote(backup)
  return swept === '' ? undefined : swept.trimStart()
}

/** What a refusal ends with: where this document's earlier copies are, so a failed write still says. */
function copiesAreIn(path: string): string {
  const copies = documentStore().copies
  if (copies === undefined) return ''
  return ` Its earlier copies are in \`${copies.folder(path)}\` (File › Earlier copies of this document).`
}

function backupNote(backup: BackupResult): string {
  return (
    `The document was copied to \`${backup.path}\` first, in Emerald's own folder of earlier copies — ` +
    `the app's File › Earlier copies of this document lists them to restore. The last ${BACKUPS_KEPT} are kept; ` +
    (backup.pruned.length === 0
      ? 'nothing was pruned.'
      : `${backup.pruned.length} older one(s) were pruned.`) +
    sweptNote(backup)
  )
}

/** ` The copies of 2 document(s) gone for more than … were removed.`, or nothing. */
function sweptNote(backup: BackupResult): string {
  return backup.swept === undefined || backup.swept.length === 0
    ? ''
    : ` The copies of ${backup.swept.length} document(s) gone for more than ${ORPHANED_COPIES_DAYS} days were removed.`
}

// --- the shape every mutating tool has -------------------------------------

/**
 * A change, computed before it is made: `plan` runs against a **read-only**
 * document, `describe` turns it into the diff, `apply` makes it — so the dry run
 * and the write cannot drift into two code paths that disagree.
 */
export interface Mutation<T> {
  plan(document: Document): T
  describe(plan: T): string
  apply(document: Document, plan: T): string
  /**
   * Whether this plan will write nothing at all (D-217). Said in advance, the
   * copy is skipped — otherwise a refused commit reads "Nothing was written"
   * followed by "The document was copied to …".
   */
  refuses?(plan: T): boolean
  /**
   * What this plan comes before, and how many rows it writes (D-399): a plan of
   * `NAMED_COPY_ROWS` rows or more also takes a **named** copy, pruned apart from
   * the rolling ones so it outlives them. Left out, no named copy is taken.
   */
  copyBefore?(plan: T): CopyBefore | undefined
}

/**
 * **A write tool's `run`, written once**: the path, whether it commits, and its
 * mutation built from the rest of the arguments. `commits` is `commitArg` (a dry
 * run unless `commit: true`) or `writesNow` (a write unless `commit: false`, D-573).
 */
export function writeRun<T>(
  build: (args: Args) => Mutation<T> | Promise<Mutation<T>>,
  commits: (args: Args) => boolean = commitArg,
): (args: Args) => Promise<string> {
  return async (args) => {
    const path = requireString(args, 'path')
    const commit = commits(args)
    return mutatingCall(path, commit, await build(args))
  }
}

/** Whether no format of this document — a pack's included — holds a single row. */
function holdsNoRows(document: Document): boolean {
  return listFormats(document.db).every((format) => rowCountOf(document.db, format.declaration) === 0)
}

/** `{ what: 'reading tasks.csv', rows: 300 }` — what the copy is named for, and the size that decides it. */
interface CopyBefore {
  readonly what: string
  readonly rows: number
}

/**
 * Run a mutating tool: **a dry run unless told otherwise** (D-092, D-098). The
 * gate is a second explicit call with `commit: true` after showing the user — a
 * gate on batch size and target, not a permissions system.
 *
 * - **The dry run is read-only by the engine**: `readDocument` opens with
 *   `PRAGMA query_only`, so a `plan` that wrote would fail loudly (D-094).
 * - **A dry run that will refuse does not invite a commit** (D-220).
 * - **The plan is computed again at commit time**, inside the transaction: the
 *   document may have changed, and a stale plan applied blind is the failure a
 *   dry run exists to prevent. The committed answer says what actually happened.
 */
export async function mutatingCall<T>(
  path: string,
  commit: boolean,
  mutation: Mutation<T>,
): Promise<string> {
  if (!commit) {
    return readDocument(path, (document) => {
      const plan = mutation.plan(document)
      const described = mutation.describe(plan)
      if (mutation.refuses?.(plan) === true) return described
      return [
        described,
        '',
        '**Nothing has been written.** This was a dry run — show the user what is above, and ' +
          'call this tool again with `commit: true` if they agree.',
      ].join('\n')
    })
  }

  let backup: BackupResult | undefined
  let named: { readonly copy: BackupResult; readonly what: string } | undefined
  const copies = documentStore().copies

  const { text: answer, written } = await writeThrough(
    path,
    (document) => mutation.apply(document, mutation.plan(document)),
    {
      afterGate: async (document) => {
        // A second plan, asked only: will anything be written, and is it large
        // enough for a named copy (D-399)? A store that keeps no copies takes neither.
        if (copies === undefined) return
        const asked = mutation.refuses !== undefined || mutation.copyBefore !== undefined
        const plan = asked ? mutation.plan(document) : undefined
        if (plan !== undefined && mutation.refuses?.(plan) === true) return

        try {
          backup = await copies.before(path)
        } catch (error) {
          // Thrown rather than warned past: a batch with no way back is what the copy exists for.
          throw new Error(
            'Refusing to write: the backup failed ' +
              `(${errorText(error)}). Nothing was changed.` +
              copiesAreIn(path),
          )
        }

        const before = plan === undefined ? undefined : mutation.copyBefore?.(plan)
        if (before === undefined) return
        // And before the first rows of all, whatever their number: the empty
        // starting file — formats declared, nothing in them — would otherwise roll away.
        const first = before.rows > 0 && holdsNoRows(document)
        if (before.rows < NAMED_COPY_ROWS && !first) return
        try {
          named = { copy: await copies.named(path, before.what), what: before.what }
        } catch (error) {
          throw new Error(
            'Refusing to write: the copy from before it failed ' +
              `(${errorText(error)}). Nothing was changed.` +
              copiesAreIn(path),
          )
        }
      },
    },
  )

  // A refused write says only that: no copy is news after nothing was written.
  if (!written) return answer
  const note = backup === undefined ? undefined : backupNoteOnce(path, backup)
  return [
    answer,
    ...(named === undefined ? [] : ['', namedNote(named.copy, named.what)]),
    ...(note === undefined ? [] : ['', note]),
  ].join('\n')
}

/** The sentence a named copy is reported in — before the rolling one's, because it is the one a person comes back for. */
function namedNote(copy: BackupResult, what: string): string {
  return (
    `**A copy from before ${what} is at \`${copy.path}\`.** It opens like any document. ` +
    `Named copies sit with the rolling ones in Emerald's folder (File › Earlier copies of this document), ` +
    `pruned apart from them, the last ${NAMED_COPIES_KEPT}; ` +
    (copy.pruned.length === 0 ? 'none was removed.' : `${copy.pruned.length} older one(s) were removed.`)
  )
}

/** What a dry run ends with: nothing written, and how to write it. */
const DRY_RUN =
  '**Nothing has been written.** This was a dry run — show the user what is above, and ' +
  'call this tool again with `commit: true` if they agree.'

const STORED_AS: Record<DocumentEncoding, string> = { text: 'text', sqlite: 'SQLite bytes' }

/**
 * **The document written again as text or as SQLite bytes** (D-246). Refused in
 * `exportEncoded`'s words when text would not carry it — a ledger, or links whose
 * target's names repeat (D-245). Backed up first; a dry run until `commit`.
 */
export async function storeDocumentAs(path: string, encoding: DocumentEncoding, commit: boolean): Promise<string> {
  const said = STORED_AS[encoding]
  const answer = async (document: Document, write?: (bytes: Uint8Array) => Promise<string>): Promise<string> => {
    if (document.encoding === encoding) return `${path} is already stored as ${said}. Nothing to do.`
    const encoded = await exportEncoded(document.db, encoding)
    if (!encoded.ok) return encoded.error
    const size = `${String(Math.max(1, Math.round(encoded.value.length / 1024)))} KB`
    if (write === undefined) {
      return `${path} is stored as ${STORED_AS[document.encoding]}; it would be written as ${said}, ${size}, with the same formats, rows and units.\n\n${DRY_RUN}`
    }
    const note = await write(encoded.value)
    return `${path} is stored as ${said} now, ${size}. Every write from here keeps it that way.${note === '' ? '' : `\n\n${note}`}`
  }
  if (!commit) return readDocument(path, (document) => answer(document))

  const store = documentStore()
  return store.exclusive(path, async () => {
    const opened = await openDocumentForWriting(path)
    if (!opened.ok) return refusalText(path, opened.error)
    const document = opened.value
    try {
      let refused: DocumentProblem | undefined
      const said = await answer(document, async (bytes) => {
        let backup: BackupResult | undefined
        try {
          backup = await store.copies?.before(path)
        } catch (error) {
          throw new Error(
            `Refusing to write: the backup failed (${errorText(error)}). Nothing was changed.` +
              copiesAreIn(path),
          )
        }
        refused = await putBack(store, document, bytes)
        return backup === undefined || refused !== undefined ? '' : (backupNoteOnce(path, backup) ?? '')
      })
      // The sentence above says it is stored that way now; a refused write did not make it so.
      return refused === undefined ? said : refusalText(path, refused)
    } finally {
      document.db.close()
    }
  })
}

/**
 * Keep a named copy now, because somebody asked. Gated like a read — a file that
 * is not a document is refused — and taken under the writers' lock, so it is
 * never a document half-way through somebody else's rename.
 */
export async function keepCopyNow(path: string, what: string): Promise<string> {
  const store = documentStore()
  return store.exclusive(path, async () => {
    const opened = await openDocument(path)
    if (!opened.ok) return refusalText(path, opened.error)
    opened.value.db.close()
    // A store that keeps no copies of its own has its own earlier versions (D-562).
    if (store.copies === undefined) {
      return `${path} keeps its earlier versions where it is stored, so no copy was made here. Nothing was changed.`
    }
    return namedNote(await store.copies.named(path, what), what)
  })
}
