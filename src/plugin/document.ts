/**
 * Opening a `.emd`, and the schema gate every tool passes through (D-092).
 *
 * **The plugin never migrates**: one schema ahead of the user's app, it would
 * write a newer `schema_version` back and the app would refuse its own document.
 * **It does bring the packs up to date** (D-378) — declarations and rows the
 * reconciler adopts, as the app does on every open — in the copy in memory; a
 * read never saves it, a write saves it with its change. Bytes come through the
 * call's store (`store.ts`), and nothing is held open past the call.
 */

import type { Database } from 'sql.js'

import { err, ok, type Result } from '@/core/result.ts'
import { SCHEMA_VERSION, inTransaction, readSchemaVersion, setQueryOnly } from '@/data/db/database.ts'
import { documentHasLedger, ledgerFormatNames } from '@/data/packs/ledger/pack.ts'
import { LedgerMissingError } from '@/data/packs/ledger/tables.ts'
import { bringUpToDate } from '@/data/packs/packs.ts'
import { keepChangeMarks } from '@/data/repositories/formatRepository.ts'
import {
  openEncodedWithoutMigrating,
  type DocumentEncoding,
} from '@/data/storage/encoding.ts'


import { resolve, type Resolved } from './formatLookup.ts'
import { documentStore } from './store.ts'
import { requireString, type Args } from './tools/tool.ts'
import { errorText } from '@/core/errorText.ts'
import type { Format } from '@/domain/format/format.ts'

/** The plugin's own version, which is not the schema version. */
export const PLUGIN_VERSION = '0.5.0'

/**
 * **The open document, for the length of one call** (D-667): its path and
 * database together, so a `db` cannot be another document's. Built only by the
 * opens below, and closed by whoever opened it.
 */
export class Document {
  constructor(
    readonly path: string,
    readonly schemaVersion: number,
    readonly db: Database,
    /**
     * SQLite bytes or text (D-246), so **a write puts the document back the way
     * it was found** — saving text as bytes would undo a person's choice.
     */
    readonly encoding: DocumentEncoding,
    /** The store's token for the bytes opened: a store that keeps versions refuses a stale one. */
    readonly version: string,
  ) {}

  /**
   * A declared, readable, settled format by name, or the sentence that refuses it.
   * `declared` is the document's formats when the caller has them already.
   */
  format(name: string, declared?: readonly Format[]): Resolved {
    return resolve(this, name, declared)
  }
}

/** Why the plugin will not serve a document: the model reads the message, code branches on the code. */
export interface DocumentProblem {
  readonly code:
    | 'UNREADABLE'
    | 'NOT_A_DOCUMENT'
    | 'SCHEMA_BEHIND'
    | 'SCHEMA_AHEAD'
    /** `create_document` was pointed at a path that is already something. */
    | 'ALREADY_EXISTS'
    /** The document keeps a ledger this build's pack would not install onto (D-378). */
    | 'PACK_REFUSED'
    /** The store would not take the write — the document changed since it was read. */
    | 'WRITE_REFUSED'
  readonly message: string
  /** Absent when the file could not be read far enough to have one. */
  readonly fileSchemaVersion?: number
}

/**
 * The gate, as a function of one number so both directions are testable. Each
 * refuses with its own advice: an old document is fixed by the app, an old
 * plugin by rebuilding it.
 */
export function assessSchema(fileSchemaVersion: number, path: string): DocumentProblem | undefined {
  if (fileSchemaVersion === SCHEMA_VERSION) return undefined

  if (fileSchemaVersion === 0) {
    return {
      code: 'NOT_A_DOCUMENT',
      message:
        `${path} is a readable SQLite database but records no schema version, ` +
        'so it is not an Emerald document.',
      fileSchemaVersion,
    }
  }

  if (fileSchemaVersion < SCHEMA_VERSION) {
    return {
      code: 'SCHEMA_BEHIND',
      message:
        `${path} is at schema version ${fileSchemaVersion}; this plugin build understands ` +
        `version ${SCHEMA_VERSION}. Open the document in the Emerald app once — ` +
        'the app will migrate it and save it — then ask again. The plugin will not migrate it: ' +
        'migrating a document from out here is how you end up with a file the app itself can ' +
        'no longer open.',
      fileSchemaVersion,
    }
  }

  return {
    code: 'SCHEMA_AHEAD',
    message:
      `${path} is at schema version ${fileSchemaVersion}, which is newer than the ` +
      `version ${SCHEMA_VERSION} this plugin build understands. Rebuild the plugin from a ` +
      'current checkout (`npm run build:plugin`) rather than reading the document with this one.',
    fileSchemaVersion,
  }
}

/**
 * Read a `.emd` read-only, or the reason it will not be served. The caller owns
 * the returned `db` and must `close()` it.
 */
export async function openDocument(path: string): Promise<Result<Document, DocumentProblem>> {
  const opened = await openGated(path)
  if (opened.ok) {
    // Read-only by the engine rather than by intention (D-094).
    setQueryOnly(opened.value.db, true)
  }
  return opened
}

/**
 * The same document, opened so that it can be changed — a separate name so
 * **the moment a caller stops being read-only is legible in a diff**. Writes go
 * through `writeDocument` in `write.ts`, which adds the atomic save.
 */
export async function openDocumentForWriting(
  path: string,
): Promise<Result<Document, DocumentProblem>> {
  const opened = await openGated(path)
  if (opened.ok) setQueryOnly(opened.value.db, false)
  return opened
}

/** Read the bytes, refuse the wrong schema, and leave the mode to the caller. */
async function openGated(path: string): Promise<Result<Document, DocumentProblem>> {
  const read = await documentStore().read(path)
  if (!read.ok) return err({ code: 'UNREADABLE', message: `Cannot read ${path}: ${read.error}` })
  return openBytes(path, read.value.bytes, read.value.version)
}

/**
 * **An earlier version of a document, from its bytes** — the last commit's —
 * through the same gate and packs as the file, so the two compare as this build
 * reads them. Read-only.
 */
export async function openDocumentBytes(
  label: string,
  bytes: Uint8Array,
): Promise<Result<Document, DocumentProblem>> {
  const opened = await openBytes(label, bytes, '')
  if (opened.ok) setQueryOnly(opened.value.db, true)
  return opened
}

async function openBytes(
  path: string,
  bytes: Uint8Array,
  version: string,
): Promise<Result<Document, DocumentProblem>> {
  let db: Database
  let encoding: DocumentEncoding
  try {
    // Either encoding, detected. A text document is rebuilt at the version its
    // header records, so the refusals below read the same for both.
    ;({ db, encoding } = await openEncodedWithoutMigrating(bytes))
  } catch (error) {
    return err({
      code: 'UNREADABLE',
      message: `${path} is not an Emerald document this plugin can open: ${describe(error)}`,
    })
  }

  let schemaVersion: number
  try {
    schemaVersion = readSchemaVersion(db)
  } catch (error) {
    db.close()
    return err({ code: 'UNREADABLE', message: `Cannot read ${path}: ${describe(error)}` })
  }

  const problem = assessSchema(schemaVersion, path)
  if (problem !== undefined) {
    // Closed, so no caller holds a handle to a refused document by accident.
    db.close()
    return err(problem)
  }

  // Up to what this build's packs declare, in memory, in one transaction so a
  // refusal half-way leaves nothing half-done.
  let upToDate: ReturnType<typeof bringUpToDate>
  try {
    upToDate = inTransaction(db, () => {
      const brought = bringUpToDate(db, Date.now())
      // And the triggers that mark a format's change, so a write from here moves
      // its mark like a write in the app.
      if (brought.ok) keepChangeMarks(db)
      return brought
    })
  } catch (error) {
    db.close()
    return err({ code: 'UNREADABLE', message: `Cannot bring ${path} up to date: ${describe(error)}` })
  }
  if (!upToDate.ok) {
    db.close()
    return err({
      code: 'PACK_REFUSED',
      message:
        `${path} keeps a ledger this build's pack will not install onto: ${upToDate.error} ` +
        'Nothing was changed. The app says the same when it opens the document, and shows the ' +
        'format in the way at #/formats.',
      fileSchemaVersion: schemaVersion,
    })
  }

  return ok(new Document(path, schemaVersion, db, encoding, version))
}

/**
 * A refusal, rendered for the conversation — one renderer, since two wordings
 * for one problem read as two problems.
 */
export function refusalText(path: string, problem: DocumentProblem): string {
  // Not a question of schema, so it says nothing of one.
  if (problem.code === 'WRITE_REFUSED') {
    return [
      `REFUSED — nothing was written to ${path}.`,
      '',
      problem.message,
      '',
      `Reason code: ${problem.code}.`,
    ].join('\n')
  }
  const found =
    problem.fileSchemaVersion === undefined ? 'unknown' : String(problem.fileSchemaVersion)
  return [
    `REFUSED — this plugin will not serve ${path}.`,
    '',
    problem.message,
    '',
    `Document schema version: ${found}. Plugin understands: ${SCHEMA_VERSION}. ` +
      `Reason code: ${problem.code}.`,
  ].join('\n')
}

/**
 * Open, read, close — the shape of every read tool, so **the schema gate guards
 * every tool by construction**. Closed in a `finally`, so a tool that throws does
 * not leak a wasm heap.
 */
export async function readDocument(
  path: string,
  read: (document: Document) => string | Promise<string>,
): Promise<string> {
  const opened = await openDocument(path)
  if (!opened.ok) return refusalText(path, opened.error)

  try {
    // Awaited inside the `try`, so the document stays open while a read that
    // has to open another one — a row elsewhere — finishes.
    return await read(opened.value)
  } catch (error) {
    const refused = noLedgerRefusal(path, opened.value.db, error)
    if (refused !== undefined) return refused
    throw error
  } finally {
    opened.value.db.close()
  }
}

/** **A read tool's document**: the `path` argument, opened for this call. */
export function withDocument(
  args: Args,
  read: (document: Document) => string | Promise<string>,
): Promise<string> {
  return readDocument(requireString(args, 'path'), read)
}

/**
 * **A ledger tool asked about a document that keeps no ledger**: it reaches a
 * `fmt_` table that is not there, answered in one sentence here — the path every
 * read and write goes through — rather than a check in each ledger tool. Only
 * for a document never seeded and a table the ledger declares; anything else still fails.
 */
export function noLedgerRefusal(path: string, db: Database, error: unknown): string | undefined {
  if (!missesLedger(error)) return undefined
  if (documentHasLedger(db)) return undefined
  return (
    `${path} keeps no ledger — it holds declared formats only, so there is nothing here for a ` +
    'money tool to read or write. Nothing was changed. The `format` tools read what it does ' +
    'declare; a ledger is kept by choosing it for the document in the app.'
  )
}

function missesLedger(error: unknown): boolean {
  if (error instanceof LedgerMissingError) return true
  const table = /no such table: fmt_([a-z0-9_]+)/.exec(errorText(error))?.[1]
  if (table === undefined) return false
  return ledgerFormatNames().has(table.replace(/__derived$/, ''))
}

function describe(error: unknown): string {
  return errorText(error)
}
