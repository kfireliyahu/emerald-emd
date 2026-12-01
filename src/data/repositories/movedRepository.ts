/**
 * Money moved to something you own is not spent (D-309): a transaction a row of a declared
 * format links is moved, whatever its category — and so is one in a category on the Money moved
 * tab (D-316, `MOVED_KINDS`). Only a link a person declared counts: the ledger's own formats link
 * transactions for bookkeeping (overrides, settlements, debt payments), so a column the pack
 * declared is no reason, one somebody added is. A `links` column counts like a `link`.
 *
 * This says which rows; statistics leaves them out of "went out" and adds them to "saved".
 */

import type { Database } from 'sql.js'

import {
  isLinkType,
  MEMBER_COLUMNS,
  memberTableNameFor,
  tableNameFor,
  type ColumnDeclaration,
  type FormatDeclaration,
} from '@/domain/format/declaration.ts'
import { rollupFilterSql } from '@/domain/format/ddl.ts'
import { quoteIdentifier } from '@/domain/format/sqlText.ts'
import { query } from '../db/database.ts'
import { declared } from '../packs/ledger/tables.ts'
import type { CategoryKind } from './categoryRepository.ts'
import { listFormats } from './formatRepository.ts'
import { spentOn } from './monthBasis.ts'
import { Format } from '@/domain/format/format.ts'

/**
 * **A category on the Money moved tab is moved, not spent** (D-316).
 *
 * The Categories screen's *Money moved* tab is every category whose kind is TRANSFER or SAVING.
 * DEBT_PAYMENT is not on it: part of a loan payment is interest, which is spent. The tab and the
 * totals read this one list, so what the screen shows as moved is what
 * Home counts as moved. A row in such a category is moved exactly as a row a
 * declared format links is (D-309), and one that is both is moved once: it is
 * one row in one `OR` test, not two sums. A row excluded from statistics (a
 * card bill the ledger already leaves out) is never moved.
 */
const MOVED_KINDS: readonly CategoryKind[] = ['TRANSFER', 'SAVING']

export const isMovedKind = (kind: CategoryKind): boolean => MOVED_KINDS.includes(kind)

/** The format whose rows are moved when linked — the ledger's own. */
const MOVED_TARGET = 'transaction'

/** A column that says "this transaction went to something I own". */
function movesMoney(declaration: FormatDeclaration, column: ColumnDeclaration): boolean {
  if (!isLinkType(column.type) || column.target !== MOVED_TARGET) return false
  return declaration.owner === undefined || !declaration.owner.columns.includes(column.name)
}

/**
 * SQL selecting the id of every moved transaction, or `undefined` when no
 * declared format can name one — which is every document that has not declared
 * one, so the queries that read this stay exactly what they were.
 */
function movedTransactionsSql(db: Database): string | undefined {
  const selects: string[] = []
  for (const declaration of listFormats(db)) {
    for (const column of declaration.columns) {
      if (!movesMoney(declaration.declaration, column)) continue
      if (column.type === 'links') {
        selects.push(
          `SELECT ${quoteIdentifier(MEMBER_COLUMNS.member)} FROM ${quoteIdentifier(memberTableNameFor(declaration, column))}`,
        )
      } else {
        const name = quoteIdentifier(column.name)
        selects.push(
          `SELECT ${name} FROM ${quoteIdentifier(tableNameFor(declaration))} WHERE ${name} IS NOT NULL`,
        )
      }
    }
  }
  return selects.length === 0 ? undefined : selects.join(' UNION ')
}

/**
 * A row naming a holding stayed in its account — cash becoming that holding or back — so it
 * counts in no flow, whatever its category or links: the money left spending at the transfer.
 * So does every row of an account with holdings (D-356, D-358): its interest, bonus or fee is
 * growth or loss of its cash, never income or spending. True against the given table alias.
 */
export function heldCondition(alias = ''): string {
  const prefix = alias === '' ? '' : `${alias}.`
  return `(${prefix}holding IS NOT NULL OR ${prefix}account IN (${HOLDING_ACCOUNTS}))`
}

const HOLDING_ACCOUNTS = "SELECT id FROM fmt_account WHERE kind = 'HOLDINGS'"

/** The ids of both ends of every answered transfer (D-356). */
const PAIRED_SQL = `SELECT out_transaction FROM fmt_transfer_pair WHERE user_decision = 'PAIRED'
          UNION SELECT in_transaction FROM fmt_transfer_pair WHERE user_decision = 'PAIRED'`

/**
 * A SQL condition true for a transaction that was moved, against the table
 * alias given. Never true for a held row (`heldCondition`),
 * so it drops into any `CASE` or `WHERE` beside it.
 */
export function movedCondition(db: Database, alias = ''): string {
  const prefix = alias === '' ? '' : `${alias}.`
  const kinds = MOVED_KINDS.map((kind) => `'${kind}'`).join(', ')
  // COALESCE: an uncategorised row is NULL here, and NOT NULL would drop it from every total.
  const byCategory = `COALESCE(${prefix}category IN (SELECT id FROM fmt_category WHERE kind IN (${kinds})), 0)`
  // The end of a transfer on an ordinary account (D-356); the end where things
  // are held is held, and `heldCondition` keeps it out of here.
  return `(NOT ${heldCondition(alias)} AND (${byCategory} OR ${pointedAtCondition(db, alias)}))`
}

/**
 * **What only code can say is moved**: a row a person's own format
 * links (D-309), and both ends of an answered transfer (D-356). Each is a row
 * pointing *at* the transaction, which a filter does not read — so these stay
 * code beside the declared `spending` rule, and nothing else does.
 */
export function pointedAtCondition(db: Database, alias = ''): string {
  const moved = movedTransactionsSql(db)
  const prefix = alias === '' ? '' : `${alias}.`
  const paired = `${prefix}id IN (${PAIRED_SQL})`
  return moved === undefined ? `(${paired})` : `(${prefix}id IN (${moved}) OR ${paired})`
}

/**
 * **A row left out of every total**: by the person
 * (`is_excluded_from_stats`, theirs alone now) or by a card settlement's answer
 * (`counted_on_card`). What a total that is not *spending* — a category's own,
 * what moved, a filter's sum — reads, since those count moved and held rows on
 * purpose. The two columns are the declared rule's first two filters.
 */
export function leftOutCondition(alias = ''): string {
  const prefix = alias === '' ? '' : `${alias}.`
  return `(${prefix}is_excluded_from_stats = 1 OR ${prefix}counted_on_card IS 1)`
}

/** A row not left out — `leftOutCondition` turned round, for a `WHERE`. */
export function countsCondition(alias = ''): string {
  return `NOT ${leftOutCondition(alias)}`
}

/**
 * **The ledger's one rule for what counts as spent, read from where it is
 * declared**: `transaction.spending`'s filters as a condition on the
 * alias given — not left out by the person or a settlement, not held, not
 * Money moved by its category. Its `direction` is left to the query, which
 * reads both ways when it asks about income too.
 *
 * What a filter cannot say — `pointedAtCondition` — and the salary a slip
 * already counts (D-317) are the caller's to add beside it.
 */
export function spendingRuleSql(db: Database, alias = ''): string {
  const transaction = declared(db, 'transaction')
  const transactionFormat = Format.of(transaction)
  const spending = (transaction.rollups ?? []).find((each) => each.name === SPENDING)
  if (spending === undefined) throw new Error(`The ledger’s transaction declares no ${SPENDING} rollup.`)
  // Only the formats a filter hops to are read, rather than every declaration.
  const targets = new Set(
    spending.where.flatMap((filter) => {
      const [link, hop] = filter.column.split('.')
      const column = transactionFormat.column(link)
      return hop === undefined || column?.target === undefined ? [] : [column.target]
    }),
  )
  const neighbours = [...targets].map((name) => declared(db, name))
  return rollupFilterSql(transactionFormat, spending, neighbours, alias === '' ? 'fmt_transaction' : alias, ['direction'])
}

/** The rollup the ledger declares its rule for spending as. */
export const SPENDING = 'spending'

/** One category's share of what moved in a span: so a wrong filing is seen. */
export interface MovedLine {
  /** Undefined for a row a declared format links that has no category. */
  readonly categoryId: string | undefined
  readonly name: string
  /** Net, in minor units: out minus back, so a withdrawal nets against it. */
  readonly netMinor: number
  readonly transactionCount: number
}

/**
 * What moved in the span the prefix names (`2026-06` or `2026`), net per
 * category, largest first. Rows excluded from statistics are not moved.
 */
export function movedLines(db: Database, prefix: string, currency: string): readonly MovedLine[] {
  const rows = query(
    db,
    `SELECT t.category AS category_id, c.name AS name, COUNT(*) AS n, SUM(-t.amount_minor) AS net
       FROM fmt_transaction t
       LEFT JOIN fmt_category c ON c.id = t.category
      WHERE ${countsCondition('t')} AND t.amount_currency = ?
        AND substr(${spentOn('t')}, 1, ?) = ? AND ${movedCondition(db, 't')}
      GROUP BY t.category
      ORDER BY ABS(net) DESC`,
    [currency, prefix.length, prefix],
  )
  return rows.map((row) => ({
    categoryId: row['category_id'] == null ? undefined : String(row['category_id']),
    name: String(row['name'] ?? 'Uncategorized'),
    netMinor: Number(row['net'] ?? 0),
    transactionCount: Number(row['n'] ?? 0),
  }))
}
