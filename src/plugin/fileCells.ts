/**
 * **Whether a `file` cell's file is there**: `scans/a.pdf · missing`. Looked for
 * on every read, never on a write; a gone file is a cell that says so, never a
 * refusal. An app's address is not looked for, nor a value on another machine —
 * looking would reach the network.
 */

import { existsSync } from 'node:fs'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { fileWhere, parseFile } from '@/domain/format/file.ts'
import type { StoredRow } from '@/domain/format/row.ts'

/** Each `file` value of these rows whose file is not there, as `missing`. */
export function fileLabels(declaration: FormatDeclaration, rows: readonly StoredRow[], holder: string): Map<string, string> {
  const labels = new Map<string, string>()
  const columns = declaration.columns.filter((column) => column.type === 'file')
  for (const row of rows) {
    for (const column of columns) {
      const value = row.cells[column.name]
      if (typeof value !== 'string' || labels.has(value) || !parseFile(value).ok) continue
      const where = fileWhere(value, holder)
      if (where.kind === 'path' && where.path !== undefined && !existsSync(where.path)) labels.set(value, 'missing')
    }
  }
  return labels
}
