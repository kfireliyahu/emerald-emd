/**
 * Transactions in and out of SQLite: rows of the pack's `transaction` format (D-275), each
 * linked to the `statement` it was read from. A row is there or not; nothing is soft-deleted.
 */

import type { Database } from 'sql.js'

import { money, type Money } from '@/core/money.ts'
import { cleanText, normalizeMerchant } from '@/core/text.ts'
import {
  parseISODate,
  toISODate,
  toYearMonthString,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import type { Result } from '@/core/result.ts'
import { formatDecimal, parseDecimal } from '@/domain/format/decimal.ts'
import type { StoredValue } from '@/domain/format/row.ts'
import type { Direction } from '@/domain/model/importing.ts'
import { query } from '../db/database.ts'
import { declared, millisOf } from '../packs/ledger/tables.ts'
import { UNCATEGORIZED_ID, type CategorySource } from './categoryRepository.ts'
import { insertRows } from './formatRowRepository.ts'
import { spentIn, spentOn } from './monthBasis.ts'
import {
  countsCondition,
  heldCondition,
  leftOutCondition,
  movedCondition,
  pointedAtCondition,
  spendingRuleSql,
} from './movedRepository.ts'

export interface StoredTransaction {
  readonly id: string
  readonly accountId: string
  readonly transactionDate: LocalDate
  readonly chargeDate: LocalDate | undefined
  readonly billingPeriod: YearMonth | undefined
  readonly amount: Money
  readonly direction: Direction
  readonly merchantRaw: string
  readonly merchantNormalized: string
  readonly providerCategory: string | undefined
  readonly cardLast4: string | undefined
  readonly reference: string | undefined
  readonly note: string | undefined
  /**
   * "3 of 12", the group key every slice of the purchase shares, and the full purchase price
   * when the file stated one (D-007, D-035).
   */
  readonly installment:
    | {
        readonly sequence: number
        readonly total: number
        readonly groupKey: string
        readonly originalTotal: Money | undefined
      }
    | undefined
  /** The original currency amount, when the charge was converted into one. */
  readonly foreign: { readonly amount: Money; readonly exchangeRate: number | undefined } | undefined
  /** The person left this row out of every total — their answer and nothing else's. */
  readonly isExcludedFromStats: boolean
  /**
   * A bank line paying a card's bill, answered as already counted in the card's rows: out of
   * every total, and taken back with the settlement.
   */
  readonly countedOnCard: boolean
  readonly naturalKey: string
  readonly importSessionId: string | undefined
  readonly sourceRowRef: string | undefined
  readonly categoryId: string | undefined
  /** `Utilities → Electricity`, or undefined when uncategorized. */
  readonly categoryPath: string | undefined
  readonly categorySource: CategorySource
  /** Which rule assigned the category, when one did — so every assignment is explainable. */
  readonly matchedRuleId: string | undefined
  /** The holding this row's cash turned into inside its own account (a buy, or a sale back); counts in no flow. */
  readonly holdingId: string | undefined
  /**
   * How much of the holding, in millionths: a `decimal` of six places stores the figure times a
   * million (D-257). Bought positive, sold negative. A quantity, never money.
   */
  readonly quantityMicro: number | undefined
}

/** A quantity's six places: the declared `decimal` stores the figure times ten to this. */
export const QUANTITY_SCALE = 6

/** A stored quantity as a person writes it: `8.5`, `-4`, never `8.500000`. */
export function quantityText(micro: number): string {
  return formatDecimal(micro, QUANTITY_SCALE).replace(/\.?0+$/, '')
}

/** A quantity a person or a conversation wrote, as the integer stored — or why it is not one. */
export function parseQuantity(offered: string | number): Result<number, string> {
  return parseDecimal(offered, QUANTITY_SCALE)
}

/** A rate's six places (D-257): the declared `decimal` stores the figure times this. */
const RATE_SCALE = 1_000_000

/**
 * What an import writes. No category — an import never assigns one, and a manual one goes
 * through `setCategoryManually` as MANUAL (D-009) — and no `isExcludedFromStats`, which is a
 * person's judgement, never a fact a file states.
 */
export type InsertableTransaction = Omit<
  StoredTransaction,
  | 'categoryId'
  | 'categoryPath'
  | 'categorySource'
  | 'matchedRuleId'
  | 'isExcludedFromStats'
  | 'countedOnCard'
  | 'holdingId'
  | 'quantityMicro'
> &
  Partial<Pick<StoredTransaction, 'holdingId' | 'quantityMicro'>>

/** What an import commits, in one write of the pack's table: a statement's thousand rows resolve the declaration once. */
export function insertTransactions(db: Database, rows: readonly InsertableTransaction[], _now: number): void {
  if (rows.length === 0) return
  insertRows(db, declared(db, 'transaction'), rows.map(cellsOf), rows.map((row) => row.id))
}

function cellsOf(row: InsertableTransaction): Readonly<Record<string, StoredValue>> {
  const original = row.installment?.originalTotal
  const rate = row.foreign?.exchangeRate
  return {
        merchant_raw: row.merchantRaw,
        account: row.accountId,
        transaction_date: toISODate(row.transactionDate),
        charge_date: row.chargeDate === undefined ? null : toISODate(row.chargeDate),
        billing_period: row.billingPeriod === undefined ? null : toYearMonthString(row.billingPeriod),
        amount_minor: row.amount.minor,
        amount_currency: row.amount.currency,
        direction: row.direction,
        merchant_normalized: row.merchantNormalized,
        provider_category: row.providerCategory ?? null,
        card_last4: row.cardLast4 ?? null,
        reference: row.reference ?? null,
        note: row.note ?? null,
        installment_sequence: row.installment?.sequence ?? null,
        installment_total: row.installment?.total ?? null,
        installment_group_key: row.installment?.groupKey ?? null,
        // The currency is the transaction's own — see 007. A total in another
        // currency would be a conversion.
        original_total_minor: original?.minor ?? null,
        original_total_currency: original === undefined ? null : row.amount.currency,
        foreign_amount_minor: row.foreign?.amount.minor ?? null,
        foreign_amount_currency: row.foreign?.amount.currency ?? null,
        exchange_rate: rate === undefined ? null : Math.round(rate * RATE_SCALE),
        is_excluded_from_stats: 0,
        natural_key: row.naturalKey,
        statement: row.importSessionId ?? null,
        source_row_ref: row.sourceRowRef ?? null,
        category_source: 'NONE',
        holding: row.holdingId ?? null,
        quantity: row.quantityMicro ?? null,
  }
}

/** The natural keys this account already holds, for classifying an incoming file. */
export function existingNaturalKeys(db: Database, accountId: string): ReadonlySet<string> {
  const rows = query(
    db,
    'SELECT natural_key FROM fmt_transaction WHERE account = ?',
    [accountId],
  )
  return new Set(rows.map((row) => String(row['natural_key'])))
}

/** An account that already holds rows a file is about to write, and how many. */
export interface RowsHeld {
  readonly accountId: string
  readonly accountName: string
  readonly last4: string | undefined
  readonly rows: number
}

/**
 * Which other accounts already hold these rows. The natural key is the file's row, not its
 * layout's, so two readers of one account produce the same keys — but the unique index is
 * `(account, natural_key)` and cannot see the same rows going to a second account. Same key and
 * same direction, so a transfer between one's own accounts is never an overlap. Most rows first.
 */
export function accountsHoldingRows(
  db: Database,
  rows: readonly { readonly key: string; readonly direction: Direction }[],
  except: string | undefined,
): readonly RowsHeld[] {
  const wanted = new Map(rows.map((row) => [row.key, row.direction]))
  const keys = [...wanted.keys()]
  const counts = new Map<string, RowsHeld>()
  for (let start = 0; start < keys.length; start += 500) {
    const chunk = keys.slice(start, start + 500)
    const found = query(
      db,
      `SELECT t.account, t.natural_key, t.direction, a.name, a.last4
         FROM fmt_transaction t JOIN fmt_account a ON a.id = t.account
        WHERE t.natural_key IN (${chunk.map(() => '?').join(', ')})`,
      chunk,
    )
    for (const row of found) {
      const accountId = String(row['account'])
      if (accountId === except || wanted.get(String(row['natural_key'])) !== row['direction']) continue
      counts.set(accountId, {
        accountId,
        accountName: String(row['name']),
        last4: row['last4'] === null || row['last4'] === undefined ? undefined : String(row['last4']),
        rows: (counts.get(accountId)?.rows ?? 0) + 1,
      })
    }
  }
  return [...counts.values()].sort((a, b) => b.rows - a.rows)
}

/**
 * What the user has narrowed the ledger to; an absent field is no opinion, so `{}` is all of
 * it. Filtered in SQL: the footer totals the filter, not the page, and 60k rows stay out of JS.
 */
export interface TransactionFilter {
  /**
   * Inclusive bounds on the charge date, falling back to the transaction date — the monthly
   * totals' basis (D-006), so a month's rows and its total agree.
   */
  readonly from?: LocalDate | undefined
  readonly to?: LocalDate | undefined
  readonly accountId?: string | undefined
  readonly categoryId?: string | undefined
  /** Overrides `categoryId`: the rows with no category, and the ones parked on the system one. */
  readonly uncategorized?: boolean | undefined
  /**
   * Read `categoryId` as a parent: its rows and its subcategories'. Off in the ledger's picker,
   * which lists parent and children apart; on when a summary drills into a rolled-up row, or
   * the ledger would show a fraction of the figure clicked (D-088).
   */
  readonly includeSubcategories?: boolean | undefined
  /** Matched against the merchant as written, the normalized merchant, and the provider's label. */
  readonly search?: string | undefined
  /**
   * By magnitude, so "at least ₪200" catches a ₪200 refund as well as a charge. Only in the
   * bound's own currency: there is no rate to compare agorot with cents (D-003).
   */
  readonly min?: Money | undefined
  readonly max?: Money | undefined
  /** Only these rows — for a read that chose them elsewhere (Home's biggest charges) but shows them as the ledger does. */
  readonly ids?: readonly string[] | undefined
}

/** The month/date basis, the statistics' own (D-607), so a month opened from Home lists what Home counted. */
const DATE_BASIS = spentOn('t')

interface Where {
  readonly sql: string
  readonly params: (string | number | null)[]
}

/**
 * The filter as a `WHERE` fragment over `fmt_transaction t` — exported so re-apply scopes
 * itself with the ledger's own vocabulary rather than a second one.
 */
export function buildTransactionWhere(filter: TransactionFilter): Where {
  const clauses = ['1 = 1']
  const params: (string | number | null)[] = []

  if (filter.from !== undefined) {
    clauses.push(`${DATE_BASIS} >= ?`)
    params.push(toISODate(filter.from))
  }
  if (filter.to !== undefined) {
    clauses.push(`${DATE_BASIS} <= ?`)
    params.push(toISODate(filter.to))
  }
  if (filter.accountId !== undefined) {
    clauses.push('t.account = ?')
    params.push(filter.accountId)
  }

  if (filter.uncategorized === true) {
    clauses.push('(t.category IS NULL OR t.category = ?)')
    params.push(UNCATEGORIZED_ID)
  } else if (filter.categoryId !== undefined && filter.includeSubcategories === true) {
    // A parent means it and everything under it: two levels of descent cover the three-level
    // tree (D-348).
    clauses.push(
      '(t.category = ? OR t.category IN' +
        ' (SELECT id FROM fmt_category WHERE parent = ?' +
        ' OR parent IN (SELECT id FROM fmt_category WHERE parent = ?)))',
    )
    params.push(filter.categoryId, filter.categoryId, filter.categoryId)
  } else if (filter.categoryId !== undefined) {
    clauses.push('t.category = ?')
    params.push(filter.categoryId)
  }

  const needle = filter.search === undefined ? '' : cleanText(filter.search)
  if (needle !== '') {
    // Three columns: `merchant_normalized` has the branch number stripped, `merchant_raw` has
    // not, and the name a person remembers may be either.
    clauses.push(
      `(t.merchant_raw LIKE ? ESCAPE '\\'` +
        ` OR t.merchant_normalized LIKE ? ESCAPE '\\'` +
        ` OR t.provider_category LIKE ? ESCAPE '\\')`,
    )
    params.push(contains(needle), contains(normalizeMerchant(needle)), contains(needle))
  }

  if (filter.min !== undefined) {
    clauses.push('t.amount_currency = ? AND ABS(t.amount_minor) >= ?')
    params.push(filter.min.currency, Math.abs(filter.min.minor))
  }
  if (filter.max !== undefined) {
    clauses.push('t.amount_currency = ? AND ABS(t.amount_minor) <= ?')
    params.push(filter.max.currency, Math.abs(filter.max.minor))
  }
  if (filter.ids !== undefined) {
    clauses.push(filter.ids.length === 0 ? '0 = 1' : `t.id IN (${filter.ids.map(() => '?').join(', ')})`)
    params.push(...filter.ids)
  }

  return { sql: clauses.join(' AND '), params }
}

/** A LIKE needle with the wildcards the user typed treated as literal text. */
function contains(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

/** A sortable column of the ledger, named as the screen names it. */
export type SortColumn = 'DATE' | 'CHARGED' | 'MERCHANT' | 'CATEGORY' | 'AMOUNT'

export interface TransactionSort {
  readonly column: SortColumn
  readonly direction: 'ASC' | 'DESC'
}

export const DEFAULT_SORT: TransactionSort = { column: 'DATE', direction: 'DESC' }

/**
 * What each column sorts by, in SQL (D-032): the list is capped at 500, so a sort afterwards
 * would order the page, not the ledger. `MERCHANT` sorts on the normalized name, so
 * `שופרסל דיל 344` and `שופרסל דיל 812` sit together.
 */
const SORT_EXPRESSION: Readonly<Record<SortColumn, string>> = {
  DATE: DATE_BASIS,
  CHARGED: 't.charge_date',
  MERCHANT: 't.merchant_normalized',
  CATEGORY: 'category_path',
  AMOUNT: 't.amount_minor',
}

export function listTransactions(
  db: Database,
  filter: TransactionFilter = {},
  limit = 500,
  sort: TransactionSort = DEFAULT_SORT,
): readonly StoredTransaction[] {
  const where = buildTransactionWhere(filter)
  const by = SORT_EXPRESSION[sort.column]
  const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC'

  const rows = query(
    db,
    `SELECT t.*, COALESCE(g.name || ' → ' || p.name || ' → ' || c.name, p.name || ' → ' || c.name, c.name) AS category_path
       FROM fmt_transaction t
       LEFT JOIN fmt_category c ON c.id = t.category
       LEFT JOIN fmt_category p ON p.id = c.parent
       LEFT JOIN fmt_category g ON g.id = p.parent
      WHERE ${where.sql}
      ORDER BY ${by} ${direction}, ${DATE_BASIS} DESC, t.transaction_date DESC, t.rowid DESC
      LIMIT ?`,
    [...where.params, limit],
  )
  return rows.map(toDomain)
}

/** Every id the filter matches, uncapped — what "select all" selects; ids only, since 60k rows is not needed. */
export function listTransactionIds(
  db: Database,
  filter: TransactionFilter = {},
): readonly string[] {
  const where = buildTransactionWhere(filter)
  return query(db, `SELECT t.id FROM fmt_transaction t WHERE ${where.sql}`, where.params).map((row) =>
    String(row['id']),
  )
}

interface CurrencyTotal {
  readonly currency: string
  readonly outflowMinor: number
  readonly inflowMinor: number
}

interface TransactionSummary {
  /** Every row the filter matches, including the ones beyond the list's limit. */
  readonly count: number
  /** How many of those are excluded from statistics, and so absent from the totals. */
  readonly excluded: number
  /**
   * How many a declared format links — money moved to something the person owns (D-309) —
   * counted, not summed, as the statistics count them.
   */
  readonly moved: number
  /** Rows naming a holding — cash turning into a holding in one account: counted, summed in neither total. */
  readonly held: number
  readonly totals: readonly CurrencyTotal[]
  /** What went out in the rows left out of the totals, per currency: shown beside them, summed in none. */
  readonly leftOut: readonly { readonly currency: string; readonly outflowMinor: number }[]
}

/**
 * What the filter adds up to, uncapped — "everything at Shufersal this year" is not its first
 * 500 rows. Excluded rows are counted, not summed, as in every total.
 */
export function summarizeTransactions(
  db: Database,
  filter: TransactionFilter = {},
): TransactionSummary {
  const where = buildTransactionWhere(filter)
  const moved = movedCondition(db, 't')
  const held = heldCondition('t')
  const counts = countsCondition('t')
  const left = leftOutCondition('t')
  // What went out is the ledger's declared rule for spending.
  const spent = `${spendingRuleSql(db, 't')} AND NOT ${pointedAtCondition(db, 't')}`
  const rows = query(
    db,
    `SELECT t.amount_currency AS currency,
            COUNT(*) AS n,
            SUM(CASE WHEN ${left} THEN 1 ELSE 0 END) AS excluded,
            SUM(CASE WHEN ${counts} AND ${moved} THEN 1 ELSE 0 END) AS moved,
            SUM(CASE WHEN ${counts} AND ${held} THEN 1 ELSE 0 END) AS held,
            SUM(CASE WHEN ${spent} AND t.amount_minor < 0
                     THEN -t.amount_minor ELSE 0 END) AS outflow,
            SUM(CASE WHEN ${counts} AND NOT ${moved} AND NOT ${held} AND t.amount_minor > 0
                     THEN t.amount_minor ELSE 0 END) AS inflow,
            SUM(CASE WHEN ${left} AND t.amount_minor < 0
                     THEN -t.amount_minor ELSE 0 END) AS left_out
       FROM fmt_transaction t
      WHERE ${where.sql}
      GROUP BY t.amount_currency
      ORDER BY n DESC`,
    where.params,
  )

  return {
    count: rows.reduce((total, row) => total + Number(row['n'] ?? 0), 0),
    excluded: rows.reduce((total, row) => total + Number(row['excluded'] ?? 0), 0),
    moved: rows.reduce((total, row) => total + Number(row['moved'] ?? 0), 0),
    held: rows.reduce((total, row) => total + Number(row['held'] ?? 0), 0),
    totals: rows.map((row) => ({
      currency: String(row['currency']),
      outflowMinor: Number(row['outflow'] ?? 0),
      inflowMinor: Number(row['inflow'] ?? 0),
    })),
    leftOut: rows.map((row) => ({
      currency: String(row['currency']),
      outflowMinor: Number(row['left_out'] ?? 0),
    })),
  }
}

export function countTransactions(db: Database): number {
  const rows = query(db, 'SELECT COUNT(*) AS n FROM fmt_transaction')
  return Number(rows[0]?.['n'] ?? 0)
}

interface MonthlyTotal {
  readonly period: string
  readonly outflowMinor: number
  readonly inflowMinor: number
  readonly currency: string
  readonly count: number
}

/** Totals per month by charge date, falling back to transaction date — what left the bank (D-006). */
export function monthlyTotals(db: Database): readonly MonthlyTotal[] {
  // Money moved to something owned is not spent (D-309): the month keeps its
  // rows, and the totals leave them out the way the statistics do.
  // A row that names a holding stayed in its account, and is neither.
  const moved = movedCondition(db)
  const held = heldCondition()
  // What went out is the ledger's declared rule for spending.
  const spent = `${spendingRuleSql(db)} AND NOT ${pointedAtCondition(db)}`
  const rows = query(
    db,
    `SELECT ${spentIn()} AS period,
            amount_currency AS currency,
            COUNT(*) AS n,
            SUM(CASE WHEN amount_minor < 0 AND ${spent} THEN -amount_minor ELSE 0 END) AS outflow,
            SUM(CASE WHEN amount_minor > 0 AND NOT ${moved} AND NOT ${held} THEN amount_minor ELSE 0 END) AS inflow
       FROM fmt_transaction
      WHERE ${countsCondition()}
      GROUP BY period, amount_currency
      ORDER BY period DESC`,
  )

  return rows.map((row) => ({
    period: String(row['period']),
    currency: String(row['currency']),
    count: Number(row['n']),
    outflowMinor: Number(row['outflow'] ?? 0),
    inflowMinor: Number(row['inflow'] ?? 0),
  }))
}

/**
 * Where a row came from — file, sheet and the mapping that read it ("row 47 of
 * cal-2026-07.xlsx"). Undefined for a row with no session, which only a test writes.
 */
interface TransactionProvenance {
  readonly fileName: string
  readonly sheetName: string | undefined
  readonly mappingName: string | undefined
  /** When the import was committed, as an instant. */
  readonly importedAt: number | undefined
}

export interface TransactionDetail extends StoredTransaction {
  readonly accountName: string
  readonly provenance: TransactionProvenance | undefined
  /**
   * The name of the rule that assigned the category. Undefined when none did, or when the rule
   * is deleted — the transaction keeps the id, as a record of what happened.
   */
  readonly matchedRuleName: string | undefined
}

/**
 * One transaction with everything the detail panel shows. Every joined column is aliased:
 * `getAsObject` keys by name, so `a.name` beside `c.name` would keep whichever came last.
 */
export function findTransactionById(db: Database, id: string): TransactionDetail | undefined {
  const rows = query(
    db,
    `SELECT t.*,
            COALESCE(g.name || ' → ' || p.name || ' → ' || c.name, p.name || ' → ' || c.name, c.name) AS category_path,
            a.name AS account_name,
            s.file_name AS session_file_name,
            s.sheet_name AS session_sheet_name,
            s.committed AS session_committed,
            m.name AS mapping_name,
            CASE WHEN r.origin = 'BUILT_IN' THEN NULL ELSE r.name END AS matched_rule_name
       FROM fmt_transaction t
       JOIN fmt_account a ON a.id = t.account
       LEFT JOIN fmt_category c ON c.id = t.category
       LEFT JOIN fmt_category p ON p.id = c.parent
       LEFT JOIN fmt_category g ON g.id = p.parent
       LEFT JOIN fmt_statement s ON s.id = t.statement
       LEFT JOIN fmt_import_mapping m ON m.id = s.mapping
       -- A built-in's row is named by its rule-pack id (M25 U2), so its name
       -- is left to the rule set, which reads the pack's own; a rule deleted
       -- since is removed, and the panel says so.
       LEFT JOIN fmt_category_rule r ON r.id = t.matched_rule
      WHERE t.id = ?`,
    [id],
  )

  const row = rows[0]
  if (row === undefined) return undefined

  const fileName = row['session_file_name']
  return {
    ...toDomain(row),
    accountName: String(row['account_name']),
    provenance:
      fileName == null
        ? undefined
        : {
            fileName: String(fileName),
            sheetName: row['session_sheet_name'] == null ? undefined : String(row['session_sheet_name']),
            mappingName: row['mapping_name'] == null ? undefined : String(row['mapping_name']),
            importedAt: millisOf(row['session_committed']),
          },
    matchedRuleName:
      row['matched_rule_name'] == null ? undefined : String(row['matched_rule_name']),
  }
}

/** The user's own words on a row. Empty clears it, never stores `''`. */
export function setTransactionNote(
  db: Database,
  id: string,
  note: string | undefined,
  _now: number,
): void {
  const trimmed = note?.trim() ?? ''
  db.run('UPDATE fmt_transaction SET note = ? WHERE id = ?', [trimmed === '' ? null : trimmed, id])
}

/**
 * Keep a row in the ledger but out of the statistics — the person's answer only. A settlement
 * writes `counted_on_card` instead, so taking it back never undoes this. The row stays visible.
 */
export function setExcludedFromStats(
  db: Database,
  id: string,
  excluded: boolean,
  _now: number,
): void {
  db.run('UPDATE fmt_transaction SET is_excluded_from_stats = ? WHERE id = ?', [excluded ? 1 : 0, id])
}

/**
 * A settlement's answer about its bank line: counted on the card, so out of every total, or
 * not. Written only by `cardSettlementRepository`, beside the link.
 */
export function setCountedOnCard(db: Database, id: string, counted: boolean): void {
  db.run('UPDATE fmt_transaction SET counted_on_card = ? WHERE id = ?', [counted ? 1 : null, id])
}

function toDomain(row: Record<string, unknown>): StoredTransaction {
  const text = (key: string): string | undefined => {
    const value = row[key]
    return value === null || value === undefined ? undefined : String(value)
  }

  const transactionDate = parseISODate(String(row['transaction_date']))
  if (transactionDate === undefined) {
    throw new Error(`Stored transaction ${String(row['id'])} has an unreadable date`)
  }

  const chargeDateText = text('charge_date')
  const sequence = row['installment_sequence']
  const total = row['installment_total']
  const originalTotalMinor = row['original_total_minor']
  const foreignMinor = row['foreign_amount_minor']
  const foreignCurrency = row['foreign_amount_currency']
  const rate = row['exchange_rate']

  const currency = String(row['amount_currency'])

  return {
    id: String(row['id']),
    accountId: String(row['account']),
    transactionDate,
    chargeDate: chargeDateText === undefined ? undefined : parseISODate(chargeDateText),
    billingPeriod: toYearMonth(text('billing_period')),
    amount: money(Number(row['amount_minor']), currency),
    direction: String(row['direction']) as Direction,
    merchantRaw: String(row['merchant_raw']),
    merchantNormalized: String(row['merchant_normalized']),
    providerCategory: text('provider_category'),
    cardLast4: text('card_last4'),
    reference: text('reference'),
    note: text('note'),
    installment:
      typeof sequence === 'number' && typeof total === 'number'
        ? {
            sequence,
            total,
            // Empty rather than undefined for a row imported before 007: the
            // slice is still a slice, it just has no group to belong to.
            groupKey: text('installment_group_key') ?? '',
            originalTotal:
              typeof originalTotalMinor === 'number'
                ? money(originalTotalMinor, currency)
                : undefined,
          }
        : undefined,
    // Both or neither, as with the printed total: an amount with no currency is
    // not a smaller fact, it is an unreadable one.
    foreign:
      typeof foreignMinor === 'number' && foreignCurrency != null
        ? {
            amount: money(foreignMinor, String(foreignCurrency)),
            exchangeRate: typeof rate === 'number' ? rate / RATE_SCALE : undefined,
          }
        : undefined,
    isExcludedFromStats: Number(row['is_excluded_from_stats'] ?? 0) === 1,
    countedOnCard: Number(row['counted_on_card'] ?? 0) === 1,
    naturalKey: String(row['natural_key']),
    importSessionId: text('statement'),
    sourceRowRef: text('source_row_ref'),
    categoryId: text('category'),
    categoryPath: text('category_path'),
    categorySource: (text('category_source') ?? 'NONE') as CategorySource,
    matchedRuleId: text('matched_rule'),
    holdingId: text('holding'),
    quantityMicro: typeof row['quantity'] === 'number' ? row['quantity'] : undefined,
  }
}

/** `2026-08` back into calendar parts. */
function toYearMonth(value: string | undefined): YearMonth | undefined {
  if (value === undefined) return undefined
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (match?.[1] === undefined || match[2] === undefined) return undefined
  return { year: Number(match[1]), month: Number(match[2]) }
}
