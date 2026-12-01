/**
 * The two reading vocabularies, as data rather than as `const` arrays.
 * - `COLUMN_ROLES` and `DEPOSIT_COLUMN_ROLES` are a seed; a document carries its
 *   own rows, and a person may add one (D-212, D-208).
 * - The list is still closed when a model is asked: built from the document's rows
 *   at task time (D-114).
 * - A seeded role has compiled meaning; an added role is named, not stored (D-211).
 *   Readers narrow with `isStatementRole` / `isDepositRole`, so an added role never
 *   reaches an exhaustive switch.
 */

import { COLUMN_ROLES, type ColumnRole } from './importing.ts'
import { DEPOSIT_COLUMN_ROLES, type DepositColumnRole } from './templates.ts'

/**
 * Which reading a role belongs to: the two tables these documents print. A role
 * is unique within its vocabulary (the broker ones left with investments, D-283).
 */
export const ROLE_VOCABULARIES = ['STATEMENT', 'DEPOSIT'] as const

export type RoleVocabulary = (typeof ROLE_VOCABULARIES)[number]

/**
 * A role as a mapping stores it. `string`, not a union: a mapping may name a
 * role somebody added, which no build can know. Narrow before using the cell.
 */
export type ColumnRoleId = string

/** Where a row came from, and therefore whether any code understands it. */
type ColumnRoleOrigin = 'SEEDED' | 'USER'

/** One row of `column_role`. */
export interface ColumnRoleRow {
  readonly vocabulary: RoleVocabulary
  readonly role: ColumnRoleId
  readonly origin: ColumnRoleOrigin
  /** The order roles are offered in, and the order they enter the grammar. */
  readonly position: number
}

/** What migration 031 seeds, by vocabulary — a test compares the seeded rows against it. */
export const SEEDED_ROLES = {
  STATEMENT: COLUMN_ROLES,
  DEPOSIT: DEPOSIT_COLUMN_ROLES,
} as const satisfies Readonly<Record<RoleVocabulary, readonly string[]>>

const STATEMENT_SET: ReadonlySet<string> = new Set(COLUMN_ROLES)
const DEPOSIT_SET: ReadonlySet<string> = new Set(DEPOSIT_COLUMN_ROLES)

/** Is this a role this build understands? One per vocabulary, each narrowing to its own union. */
export const isStatementRole = (role: ColumnRoleId): role is ColumnRole =>
  STATEMENT_SET.has(role)

export const isDepositRole = (role: ColumnRoleId): role is DepositColumnRole =>
  DEPOSIT_SET.has(role)


/**
 * What a typed role must look like: a lowerCamelCase identifier, like the
 * seeded ones. It goes into a grammar's `enum`, and a string the decoder must
 * escape is what truncated `סה"כ ברוטו` at its gershayim (D-137).
 */
const ROLE_PATTERN = /^[a-z][A-Za-z0-9]{0,31}$/

/** Why this role may not be added — the sentence a form prints — or `undefined` if it may. */
export function roleRejection(
  role: string,
  existing: readonly ColumnRoleRow[],
): string | undefined {
  const trimmed = role.trim()
  if (trimmed === '') return 'A role needs a name.'
  if (!ROLE_PATTERN.test(trimmed)) {
    return 'Use a short name like cost or settlementDate — letters and digits, starting lowercase.'
  }
  if (existing.some((row) => row.role === trimmed)) {
    return `This reading already has a role called ${trimmed}.`
  }
  return undefined
}
