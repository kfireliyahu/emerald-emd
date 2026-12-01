/**
 * The ledger's settings as key and value — the pack's `setting`, values JSON owned by the
 * feature that wrote them (D-034). A document keeping no ledger has none. Reads never write: a
 * missing key is `undefined`, and the caller supplies its default.
 */

import type { Database } from 'sql.js'

import { query } from '../db/database.ts'
import { declared } from '../packs/ledger/tables.ts'
import { insertRows, updateRow } from './formatRowRepository.ts'
import { objectOf } from './cells.ts'

export function readSetting(db: Database, key: string): string | undefined {
  const rows = query(db, 'SELECT value FROM fmt_setting WHERE key = ?', [key])
  const value = rows[0]?.['value']
  return value == null ? undefined : String(value)
}

export function writeSetting(db: Database, key: string, value: string, _now: number): void {
  const settings = declared(db, 'setting')
  const existing = query(db, 'SELECT id FROM fmt_setting WHERE key = ?', [key])[0]
  if (existing === undefined) insertRows(db, settings, [{ key, value }])
  else updateRow(db, settings, String(existing['id']), { value })
}

/**
 * A JSON setting, decoded by the caller.
 *
 * Defensive like every other read of this file: the document is a real SQLite
 * database the user can edit in any tool, so a value may be anything, and a
 * setting that no longer decodes falls back to its default rather than throwing.
 */
export function readJsonSetting(db: Database, key: string): Record<string, unknown> | undefined {
  return objectOf(readSetting(db, key))
}
