/**
 * The pack's own declarations, by name, for its repositories. Writes go through `insertRows`,
 * `updateRow` and `deleteRows`, never a bare `UPDATE`, or seed release and removal records are
 * skipped (D-264); reads are plain SQL on the `fmt_` tables (D-265).
 */

import type { Database } from 'sql.js'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { listFormats, readFormat } from '../../repositories/formatRepository.ts'
import type { Format } from '@/domain/format/format.ts'

export class LedgerMissingError extends Error {
  constructor(readonly format: string) {
    super(`This document does not keep a ledger — it declares no ${format}.`)
    this.name = 'LedgerMissingError'
  }
}

/** The document's declaration of one of the pack's formats. */
export function declared(db: Database, format: string): FormatDeclaration {
  const declaration = readFormat(db, format)?.declaration
  if (declaration === undefined) throw new LedgerMissingError(format)
  return declaration
}

/** Every declaration the document has — what a delete checks links against. */
export function allDeclared(db: Database): readonly Format[] {
  return listFormats(db)
}

/** An instant column's spelling of a moment in milliseconds. */
export function instantOf(at: number): string {
  return new Date(at).toISOString()
}

/** Milliseconds from an instant column, or undefined for none. */
export function millisOf(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const at = Date.parse(value)
  return Number.isNaN(at) ? undefined : at
}
