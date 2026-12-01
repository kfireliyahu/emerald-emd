// The one way a test makes a document on disk and reads it back (M67 U11,
// DUP-19). Before this, nine test files each kept a private empty-document
// maker, eighteen a private `reopen`, and some eighty sites wrote a database to
// a temp path by hand.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Database } from 'sql.js'

import { createDatabase } from '@/data/db/database.ts'
import { createLedgerDatabase } from '@/data/packs/ledger/testing.ts'
import { adoptFormat } from '@/data/repositories/formatRepository.ts'
import { insertRows } from '@/data/repositories/formatRowRepository.ts'
import { exportEncoded, openEncoded, type DocumentEncoding } from '@/data/storage/encoding.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { StoredValue } from '@/domain/format/row.ts'

import { tempDir } from './tempDir'

/** Where a new document goes and how it is stored: bytes unless asked for text. */
export interface DocumentFileOptions {
  /** The file's name in its fresh folder; `doc.emd` when not given. */
  readonly name?: string
  /** The fresh folder's prefix under the temp folder. */
  readonly prefix?: string
  readonly encoding?: DocumentEncoding
}

/** Writes the database to `path`, as SQLite bytes or as text, and leaves it open. */
export async function writeDocument(path: string, db: Database, encoding: DocumentEncoding = 'sqlite'): Promise<void> {
  const bytes = await exportEncoded(db, encoding)
  if (!bytes.ok) throw new Error(bytes.error)
  await writeFile(path, bytes.value)
}

/** `writeDocument`, then closes the database — what a test does once it has built one. */
export async function saveDocument(path: string, db: Database, encoding: DocumentEncoding = 'sqlite'): Promise<void> {
  await writeDocument(path, db, encoding)
  db.close()
}

/** Saves the database into a fresh temp folder, removed after the test file, and closes it. Returns the path. */
export async function documentFile(db: Database, options: DocumentFileOptions = {}): Promise<string> {
  const path = join(await tempDir(options.prefix ?? 'emerald-document-'), options.name ?? 'doc.emd')
  await saveDocument(path, db, options.encoding)
  return path
}

/** A document of the engine's tables alone, on disk. */
export async function emptyDocument(options: DocumentFileOptions = {}): Promise<string> {
  return documentFile(await createDatabase(), options)
}

/** A document with the ledger pack installed and nothing in it, on disk. */
export async function ledgerDocument(options: DocumentFileOptions = {}): Promise<string> {
  return documentFile(await createLedgerDatabase(), options)
}

/**
 * A document declaring each format, with its table made, and the rows given
 * under a format's name written into it, on disk. A refusal throws.
 */
export async function declaredDocument(
  declarations: readonly FormatDeclaration[],
  rows: Readonly<Record<string, readonly Readonly<Record<string, StoredValue>>[]>> = {},
  options: DocumentFileOptions & { readonly now?: number } = {},
): Promise<string> {
  const db = await createDatabase()
  for (const declaration of declarations) {
    const adopted = adoptFormat(db, declaration, options.now ?? Date.UTC(2026, 8, 15))
    if (adopted.refusals.length > 0) throw new Error(`${declaration.name}: ${JSON.stringify(adopted.refusals)}`)
    const written = rows[declaration.name]
    if (written !== undefined) insertRows(db, declaration, written)
  }
  return documentFile(db, options)
}

/** The document as it is on disk now, in whichever encoding it is stored — for checking what a write actually did. */
export async function reopen(path: string): Promise<Database> {
  return (await openEncoded(new Uint8Array(await readFile(path)))).db
}
