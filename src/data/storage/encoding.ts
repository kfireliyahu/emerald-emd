/**
 * How a document is stored — SQLite bytes or text, chosen per file (D-246). A document is wholly
 * in memory while open, so the file is a serialization. Measured: 149KB of text against 792KB
 * of SQLite for 285 rows, but 9.5ms to rebuild against 1.1ms to open — text for a repo's memory,
 * bytes for 60k transactions. Two openers, one writer, and the sniff; the crash snapshot stays
 * binary, since it must never refuse.
 *
 * A text save is verified: `uncarried` compares the document with a freshly created one at the
 * same schema, table by table, so a table nobody listed cannot be dropped silently (D-138).
 */

import type { Database } from 'sql.js'

import { err, ok, type Result } from '@/core/result.ts'
import { listed } from '@/core/text.ts'
import { joinParts, splitParts } from '@/domain/format/document.ts'

import {
  createDatabase,
  exportDatabase,
  migrate,
  openDatabaseWithoutMigrating,
  query,
  readSchemaVersion,
  SCHEMA_VERSION,
  SchemaTooNewError,
} from '../db/database.ts'
import { applyParts, serializeDocument } from '../repositories/formatDocumentRepository.ts'

/** Which serialization a file is. A property of the file, detected on open. */
export type DocumentEncoding = 'sqlite' | 'text'

/** A document and the shape it was found in — the shape it is saved in, carried from open to save. */
export interface OpenedEncoded {
  readonly db: Database
  readonly encoding: DocumentEncoding
  /**
   * The file was at an older schema and what came back differs from disk: unsaved work, or the
   * migration is lost on close and tools that never migrate (the plugin) refuse the file.
   */
  readonly migrated: boolean
}

/** `SQLite format 3` and a NUL — the first sixteen bytes of every SQLite file. */
const SQLITE_MAGIC = [...'SQLite format 3'].map((char) => char.charCodeAt(0)).concat(0)

/**
 * The first line of a text document, and the only place it holds its schema version. A line
 * above the parts, so `splitParts` needs no knowledge of it; an HTML comment, so a rendered
 * view shows the document.
 */
const TEXT_HEADER = /^<!--\s*emerald document, schema (\d+)\s*-->$/

function textHeader(version: number): string {
  return `<!-- emerald document, schema ${String(version)} -->`
}

function startsWithMagic(bytes: Uint8Array): boolean {
  if (bytes.length < SQLITE_MAGIC.length) return false
  return SQLITE_MAGIC.every((code, at) => bytes[at] === code)
}

/** The text and the version its header declares, for a file that has one. */
function headerOf(
  bytes: Uint8Array,
): { readonly text: string; readonly version: number } | undefined {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Not valid UTF-8, so not a text document. Binary that is not SQLite lands
    // here too, which is the same answer.
    return undefined
  }

  const first = text.replace(/\r\n/g, '\n').split('\n', 1)[0] ?? ''
  const matched = TEXT_HEADER.exec(first.trim())
  if (matched === null) return undefined

  const version = Number(matched[1])
  return Number.isSafeInteger(version) ? { text, version } : undefined
}

/**
 * Open a document of either shape, migrating it — the app's door. A text document is built at
 * this build's schema with the text read in: text has no schema chain, and the header's number
 * only refuses a file from the future.
 */
export async function openEncoded(bytes: Uint8Array): Promise<OpenedEncoded> {
  const header = startsWithMagic(bytes) ? undefined : headerOf(bytes)
  if (header === undefined) {
    const db = await openDatabaseWithoutMigrating(bytes)
    const from = readSchemaVersion(db)
    migrate(db)
    return { db, encoding: 'sqlite', migrated: from < SCHEMA_VERSION }
  }

  if (header.version > SCHEMA_VERSION) throw new SchemaTooNewError(header.version, SCHEMA_VERSION)
  return {
    db: await rebuild(header.text, SCHEMA_VERSION),
    encoding: 'text',
    migrated: header.version < SCHEMA_VERSION,
  }
}

/**
 * The same file left at the version it records — everything that is not the app: a plugin a
 * schema ahead must not write a newer version back. For text, a document at the header's
 * version, so the plugin's gate can refuse it with the fix. An older one is an empty document at
 * that schema (D-378), all the gate reads.
 */
export async function openEncodedWithoutMigrating(bytes: Uint8Array): Promise<OpenedEncoded> {
  const header = startsWithMagic(bytes) ? undefined : headerOf(bytes)
  if (header === undefined) {
    return { db: await openDatabaseWithoutMigrating(bytes), encoding: 'sqlite', migrated: false }
  }

  if (header.version > SCHEMA_VERSION) throw new SchemaTooNewError(header.version, SCHEMA_VERSION)
  if (header.version < SCHEMA_VERSION) {
    return { db: await createDatabase(header.version), encoding: 'text', migrated: false }
  }
  return { db: await rebuild(header.text, header.version), encoding: 'text', migrated: false }
}

/**
 * Text into a document at `schemaVersion`, or a thrown refusal — thrown, because both openers'
 * callers already catch (`documentStore.openBytes`, the plugin's `UNREADABLE`).
 */
async function rebuild(text: string, schemaVersion: number): Promise<Database> {
  const parts = splitParts(text)
  if (!parts.ok) throw new Error(parts.error)

  const db = await createDatabase(schemaVersion)
  const applied = applyParts(db, parts.value, Date.now())
  if (!applied.ok) {
    db.close()
    throw new Error(applied.error)
  }
  return db
}

/**
 * The bytes to write in the file's own shape, or a sentence saying why this document cannot be
 * text — a `Result`, since this refusal is about the document, not a bad file.
 */
export async function exportEncoded(
  db: Database,
  encoding: DocumentEncoding,
): Promise<Result<Uint8Array, string>> {
  if (encoding === 'sqlite') return ok(exportDatabase(db))

  // The loss question first: it is the refusal a person needs even when the document is also empty.
  const left = await uncarried(db)
  if (left.length > 0) {
    return err(
      'This document cannot be saved as text: the text holds declared formats, their rows and ' +
        `the units, and ${listed(left)} ${left.length === 1 ? 'holds' : 'hold'} something it does ` +
        'not carry. Save it as SQLite bytes instead — no serializer covers the ledger yet ' +
        '(D-246).',
    )
  }

  const parts = serializeDocument(db)
  if (!parts.ok) return parts

  // A document with nothing declared has no text, and the header alone would not open again.
  if (parts.value.length === 0) {
    return err(
      'There is nothing in this document to write as text yet — the text holds declared ' +
        'formats and their rows, and this document declares none. Declare a format first, or ' +
        'save it as SQLite bytes.',
    )
  }

  const joined = joinParts(parts.value)
  if (!joined.ok) return joined

  return ok(new TextEncoder().encode(`${textHeader(readSchemaVersion(db))}\n${joined.value}`))
}

/**
 * The tables holding something the text would not carry. Tables the serializer covers are
 * skipped; the rest are compared with a freshly created document — what a text one is read
 * back into — so migration seeds match and a person's rows do not.
 */
async function uncarried(db: Database): Promise<readonly string[]> {
  const fresh = await createDatabase(readSchemaVersion(db))
  try {
    const known = new Set(tablesOf(fresh))
    const left: string[] = []
    for (const table of tablesOf(db)) {
      if (CARRIED.has(table) || table.startsWith('fmt_')) continue
      const count = rowCount(db, table)
      // A table a fresh document has not got cannot be compared, so anything at
      // all in it is something the text would lose.
      if (!known.has(table)) {
        if (count > 0) left.push(`${table} (${String(count)} rows)`)
        continue
      }
      if (contentOf(db, table) === contentOf(fresh, table)) continue
      left.push(`${table} (${String(count)} rows)`)
    }
    return left
  } finally {
    fresh.close()
  }
}

/**
 * What the text serializer writes, by table: declarations with their columns, enum values,
 * identities, aggregates and constraints, plus the units and the header's version. Grow it with
 * the serializer; a table missing from it is caught, which is the safe way to be wrong.
 */
const CARRIED: ReadonlySet<string> = new Set([
  'schema_version',
  'format',
  'format_column',
  'format_column_value',
  'format_identity',
  'format_aggregate',
  'format_constraint',
  'format_rollup',
  'format_rule_set',
  // A derived column (D-334), which the declaration's own table carries.
  'format_derived',
  'format_column_view',
  'format_graph_place',
  // An entry's inputs (D-294) and a board's lanes and cards (D-301), which the views part carries.
  'format_view_column',
  // A format's saved views (D-520), in the same part.
  'format_saved_view',
  // A dashboard's blocks (D-521), in the same part.
  'format_dashboard_block',
  'measurement_unit',
  // The document's currency (D-344), in the settings part.
  'document_setting',
  // What was read in, and which rows each read wrote (D-408) — the
  // readings part. Before it, a read into a text document could not be saved.
  'format_intake',
  'format_intake_column',
  'format_intake_row',
  'format_intake_header_cell',
  'format_reader',
])

function tablesOf(db: Database): readonly string[] {
  return query(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).map((row) => String(row['name']))
}

function rowCount(db: Database, table: string): number {
  const value = query(db, `SELECT COUNT(*) AS n FROM "${table}"`)[0]?.['n']
  return typeof value === 'number' ? value : 0
}

/** One table's whole contents, canonically, for comparison — sorted after rendering, since no key is common to all. */
function contentOf(db: Database, table: string): string {
  return query(db, `SELECT * FROM "${table}"`)
    .map((row) => JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))))
    .sort()
    .join('\n')
}
