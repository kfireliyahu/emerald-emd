/**
 * The import mapping and what it produces. The mapping is the user's; the app
 * only guesses at it (D-013).
 */

import type { CurrencyCode, Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'
import type { ColumnRoleId } from './columnRoles.ts'

/**
 * What a column means. Unmapped columns stay in the row's raw cells, so a
 * mapping can be improved and the file re-imported.
 *
 * `date` is the purchase, `chargeDate` when it hit the account — a bank's value
 * date (תאריך ערך) included. `debit` and `credit` are the bank pair (חובה /
 * זכות), read only under `SEPARATE_DEBIT_CREDIT`.
 */

export const COLUMN_ROLES = [
  'date',
  'amount',
  'merchant',
  'debit',
  'credit',
  'chargeDate',
  'currency',
  'originalAmount',
  'originalCurrency',
  'exchangeRate',
  'providerCategory',
  'installmentText',
  'installmentSequence',
  'installmentTotal',
  'cardLast4',
  'reference',
  'balance',
  'note',
] as const

export type ColumnRole = (typeof COLUMN_ROLES)[number]

const REQUIRED_ROLES = ['date', 'amount', 'merchant'] as const satisfies readonly ColumnRole[]

/**
 * The same three, with the amount split in two. Both halves are required: only
 * חובה would read every charge and silently drop every deposit.
 */
const REQUIRED_ROLES_SPLIT = [
  'date',
  'debit',
  'credit',
  'merchant',
] as const satisfies readonly ColumnRole[]

/**
 * How to read the sign of an amount. `SEPARATE_DEBIT_CREDIT` is the bank's:
 * money out and money in in two columns, each a magnitude (D-060).
 */
export const AMOUNT_CONVENTIONS = [
  'SIGNED_SINGLE',
  'POSITIVE_IS_CHARGE',
  'SEPARATE_DEBIT_CREDIT',
] as const

/** Derived from the list, which the plugin offers. */
export type AmountConvention = (typeof AMOUNT_CONVENTIONS)[number]

/**
 * Which roles a mapping must assign before it can parse. The convention
 * decides, not the roles, so the parse and the missing-roles check agree.
 */
export function requiredRolesFor(convention: AmountConvention): readonly ColumnRole[] {
  return convention === 'SEPARATE_DEBIT_CREDIT' ? REQUIRED_ROLES_SPLIT : REQUIRED_ROLES
}

/** Which component of a numeric date string comes first. Guessed per column from the values. */
export type DateOrder = 'DMY' | 'MDY' | 'YMD'

/**
 * A mapping in the shape the mapper screen edits it; the stored one adds
 * identity, naming, a header signature and usage counters.
 */
export interface DraftMapping {
  readonly sheetName: string
  readonly headerRowIndex: number
  readonly dataStartRowIndex: number
  /**
   * Column index → role; a column absent is ignored. A `ColumnRoleId`, since a
   * document may add roles (D-208, D-213); `applyMapping` asks only for roles it
   * knows, so an unknown one is never read (D-211).
   */
  readonly columnRoles: ReadonlyMap<number, ColumnRoleId>
  readonly amountConvention: AmountConvention
  /** Per date-bearing role, how to read a numeric date string. */
  readonly dateOrders: ReadonlyMap<ColumnRole, DateOrder>
  /** The currency when no `currency` column states one per row. */
  readonly defaultCurrency: CurrencyCode
}

export type Direction = 'OUTFLOW' | 'INFLOW' | 'TRANSFER'

export interface DraftInstallment {
  readonly sequence: number
  readonly total: number
  /** The full purchase price, a magnitude. Absent when the file states only the slice. */
  readonly originalTotal?: Money | undefined
  /**
   * Shared by every slice of one purchase, derived from the row (D-007,
   * `installmentGroupKey`) — no provider ships a purchase identifier.
   */
  readonly groupKey: string
}

export interface DraftForeignAmount {
  readonly originalAmount: Money
  readonly exchangeRate?: number | undefined
}

/** A parsed row, before it has an account, a category or an id; staged as a `StagedRow`. */
export interface DraftTransaction {
  readonly transactionDate: LocalDate
  readonly chargeDate?: LocalDate | undefined
  readonly amount: Money
  readonly direction: Direction
  readonly merchantRaw: string
  readonly merchantNormalized: string
  readonly providerCategory?: string | undefined
  readonly cardLast4?: string | undefined
  readonly reference?: string | undefined
  readonly note?: string | undefined
  readonly installment?: DraftInstallment | undefined
  readonly foreign?: DraftForeignAmount | undefined
  /** Sheet name and row number, so the review screen can say where this came from. */
  readonly sourceRowRef: string
  /** The holding the row's cash turns into inside its account, and how much in millionths. */
  readonly holdingId?: string | undefined
  readonly quantityMicro?: number | undefined
}

/** A failure scoped to one row. One bad row never aborts the rest of the file. */
export interface RowError {
  readonly role: ColumnRole | undefined
  readonly message: string
}

// --- Staging ---------------------------------------------------------------

/**
 * What one row of a file turned out to be. `DUPLICATE_SIMILAR` and `UPDATED`
 * are never produced: the natural key holds the amount, so an amended row reads
 * as new. They are declared because the schema's CHECK knows them.
 */
export type StagedRowStatus =
  | 'NEW'
  | 'DUPLICATE_EXACT'
  | 'DUPLICATE_SIMILAR'
  | 'UPDATED'
  | 'PARSE_ERROR'
  | 'SKIPPED'

/** What the user said about a row. `PENDING` for everything, confident rows included. */
export type UserDecision = 'PENDING' | 'ACCEPT' | 'SKIP' | 'EDIT'

/** Statuses that can become a transaction. Everything else is a row to look at, not to commit. */
const COMMITTABLE_STATUSES = ['NEW'] as const satisfies readonly StagedRowStatus[]

export function isCommittable(status: StagedRowStatus): boolean {
  return (COMMITTABLE_STATUSES as readonly StagedRowStatus[]).includes(status)
}

/**
 * A row in the staging area: what the file said, what the app made of it, what
 * the user decided. `transaction` is undefined exactly when the row did not parse.
 */
export interface StagedRow {
  readonly id: string
  readonly sessionId: string
  /** 0-based index into the sheet. Add one for the number the spreadsheet shows. */
  readonly rowIndex: number
  /** The row as the file displayed it, so an error stays readable after the fact. */
  readonly rawCells: readonly string[]
  readonly status: StagedRowStatus
  readonly decision: UserDecision
  readonly errorMessage: string | undefined
  /** The rules engine's guess, written at staging. Becomes a `RULE` assignment on commit. */
  readonly suggestedCategoryId: string | undefined
  /** Which rule made that guess, carried so what lands is what the user saw (D-038). */
  readonly suggestedRuleId: string | undefined
  /** What the user picked in the review screen. Becomes a `MANUAL` assignment on commit. */
  readonly chosenCategoryId: string | undefined
  readonly transaction: DraftTransaction | undefined
  readonly naturalKey: string | undefined
  /** Derived at staging and carried, so what the user reviewed is what lands. */
  readonly billingPeriod: YearMonth | undefined
}
