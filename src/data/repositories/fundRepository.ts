/**
 * Funds and their readings. A fund is a holding (D-389): a `FundAccount` is a `holding` row
 * with `fund_type` set, a snapshot one of its `holding_reading` rows, a deposit a
 * `reading_deposit` row of the reading that printed it. The arithmetic is `@/domain/funds.ts`'s.
 *
 * Expected contributions are never stored or written in SQL — `expectedContributionsFor` calls
 * the one domain function. Whether a reading's parts make its value is the pack's identity
 * (D-280), not code here.
 */

import type { Database } from 'sql.js'

import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import {
  parseISODate,
  parseYearMonth,
  toISODate,
  toYearMonthString,
  type LocalDate,
} from '@/core/time.ts'
import {
  depositPeriods,
  depositsByMonth,
  distinctDeposits,
  effectiveFee,
  expectedContributions,
  fundReturns,
  reconcileDeposits,
  sortSnapshots,
  validateSnapshot,
  type DepositPeriod,
  type DepositReconciliation,
  type DepositTolerance,
  type EffectiveFee,
  type FundReturns,
  type FundWithLatest,
  type MonthlyDeposit,
  type SnapshotProblem,
} from '@/domain/funds.ts'
import {
  FUND_STATUSES,
  FUND_TYPES,
  type ExpectedContribution,
  type FundAccount,
  type FundBalanceSnapshot,
  type FundDeposit,
  type FundStatus,
  type FundType,
  type ReadDeposit,
} from '@/domain/model/funds.ts'
import type { DeductionType } from '@/domain/model/paycheck.ts'
import { verdictSentence, type Verdict } from '@/domain/format/identity.ts'
import { verdictsOf, type StoredValue } from '@/domain/format/row.ts'
import { inTransaction, query } from '../db/database.ts'
import { latestOf } from '../packs/ledger/figures.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { listDeductionTypes, unlinkDeductionTypes } from './deductionTypeRepository.ts'
import { listPaychecksWithLines } from './paycheckRepository.ts'
import { unaimBuckets } from './relinkRepository.ts'
import { moneyCells, textOf as text } from './cells.ts'
import { Format } from '@/domain/format/format.ts'

export interface NewFundAccount {
  readonly name: string
  readonly fundType: FundType
  readonly institutionId?: string | undefined
  readonly policyNumber?: string | undefined
  readonly investmentTrack?: string | undefined
  readonly status?: FundStatus | undefined
  readonly employerName?: string | undefined
  readonly openedDate?: LocalDate | undefined
  readonly firstDepositDate?: LocalDate | undefined
  readonly feeOnAccumulationBasisPoints?: number | undefined
  readonly feeOnDepositBasisPoints?: number | undefined
  readonly feeNegotiatedUntil?: LocalDate | undefined
  /** A yearly return the provider agreed to, in basis points; kept apart from an assumed one (S6). */
  readonly agreedReturnBasisPoints?: number | undefined
  readonly beneficiaries?: string | undefined
  readonly notes?: string | undefined
}

type FundAccountEdit = Partial<NewFundAccount>

// The fee columns are percentages to two places, stored as the basis points
// the domain reads (D-257). A fund's fee on what it holds is the holding's
// `fee`, and a return the provider agreed to is its `CONTRACTUAL` expected one.
const FUND_SELECT = `SELECT id, name, fund_type, institution AS institution_id, policy_number,
                            investment_track, status, employer_name, opened AS opened_date,
                            first_deposit AS first_deposit_date,
                            fee AS fee_on_accumulation_bp,
                            fee_on_deposit AS fee_on_deposit_bp, fee_negotiated_until,
                            CASE WHEN expected_return_basis = 'CONTRACTUAL' THEN expected_return END
                              AS agreed_return_bp,
                            beneficiaries, note AS notes, is_archived
                       FROM fmt_holding
                      WHERE fund_type IS NOT NULL`

/**
 * Every fund, active first, dormant after — the screen's two sections. Archived is not a status
 * (a closed fund is a fact about the policy) and is left out unless asked.
 */
export function listFunds(
  db: Database,
  options?: { readonly includeArchived?: boolean },
): readonly FundAccount[] {
  const where = options?.includeArchived === true ? '' : ' AND is_archived = 0'
  return decodeFunds(
    query(
      db,
      `${FUND_SELECT}${where}
        ORDER BY CASE COALESCE(status, 'ACTIVE') WHEN 'ACTIVE' THEN 0 WHEN 'DORMANT' THEN 1 ELSE 2 END, name`,
    ),
  )
}

export function findFund(db: Database, id: string): FundAccount | undefined {
  return decodeFunds(query(db, `${FUND_SELECT} AND id = ?`, [id]))[0]
}

/**
 * Make a fund: a holding in no place, its kind `FUND`, transcribed from its
 * reports and never reachable this week (D-074, D-389).
 */
export function createFund(db: Database, input: NewFundAccount, _now: number): FundAccount {
  const [id = ''] = insertRows(db, declared(db, 'holding'), [
    { ...fundColumns(input), kind: 'FUND', provenance: 'TRANSCRIBED', is_liquid: 0, is_archived: 0 },
  ])

  const created = findFund(db, id)
  if (created === undefined) throw new Error('fund account did not survive insert')
  return created
}

/**
 * Change a fund in place. Fields left out are kept; present and `undefined` are cleared — "I do
 * not know my fee" and "my fee is zero" differ, and an expired agreement must be clearable.
 */
export function updateFund(
  db: Database,
  id: string,
  edit: FundAccountEdit,
  _now: number,
): void {
  const existing = findFund(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof FundAccountEdit>(
    key: K,
    current: FundAccountEdit[K],
  ): FundAccountEdit[K] => (key in edit ? edit[key] : current)

  updateRow(
    db,
    declared(db, 'holding'),
    id,
    fundColumns({
      name: edit.name ?? existing.name,
      fundType: edit.fundType ?? existing.fundType,
      institutionId: pick('institutionId', existing.institutionId),
      policyNumber: pick('policyNumber', existing.policyNumber),
      investmentTrack: pick('investmentTrack', existing.investmentTrack),
      status: edit.status ?? existing.status,
      employerName: pick('employerName', existing.employerName),
      openedDate: pick('openedDate', existing.openedDate),
      firstDepositDate: pick('firstDepositDate', existing.firstDepositDate),
      feeOnAccumulationBasisPoints: pick(
        'feeOnAccumulationBasisPoints',
        existing.fees.onAccumulationBasisPoints,
      ),
      feeOnDepositBasisPoints: pick('feeOnDepositBasisPoints', existing.fees.onDepositBasisPoints),
      feeNegotiatedUntil: pick('feeNegotiatedUntil', existing.feeNegotiatedUntil),
      agreedReturnBasisPoints: pick('agreedReturnBasisPoints', existing.agreedReturnBasisPoints),
      beneficiaries: pick('beneficiaries', existing.beneficiaries),
      notes: pick('notes', existing.notes),
    }),
  )
}

/** A fund as the holding's columns. The fees go in as the basis points they are stored as. */
function fundColumns(fund: NewFundAccount): Record<string, StoredValue> {
  return {
    name: fund.name,
    fund_type: fund.fundType,
    institution: fund.institutionId ?? null,
    policy_number: fund.policyNumber ?? null,
    investment_track: fund.investmentTrack ?? null,
    status: fund.status ?? 'ACTIVE',
    employer_name: fund.employerName ?? null,
    opened: dateOrNull(fund.openedDate),
    first_deposit: dateOrNull(fund.firstDepositDate),
    fee: fund.feeOnAccumulationBasisPoints ?? null,
    fee_on_deposit: fund.feeOnDepositBasisPoints ?? null,
    fee_negotiated_until: dateOrNull(fund.feeNegotiatedUntil),
    expected_return: fund.agreedReturnBasisPoints ?? null,
    expected_return_basis: fund.agreedReturnBasisPoints === undefined ? null : 'CONTRACTUAL',
    beneficiaries: fund.beneficiaries ?? null,
    note: fund.notes ?? null,
  }
}

export function setFundArchived(
  db: Database,
  id: string,
  isArchived: boolean,
  _now: number,
): void {
  updateRow(db, declared(db, 'holding'), id, { is_archived: isArchived ? 1 : 0 })
}

/**
 * Remove a fund, its readings and their deposit rows, and every deduction-type link naming it —
 * or the payslips would go on expecting contributions to a fund that is gone.
 */
export function deleteFund(db: Database, id: string, _now: number): void {
  if (findFund(db, id) === undefined) return
  const ids = (sql: string): string[] => query(db, sql, [id]).map((row) => String(row['id']))
  inTransaction(db, () => {
    const formats = allDeclared(db)
    // Children first, so no removal leaves a link naming nothing (D-263).
    deleteRows(
      db,
      declared(db, 'reading_deposit'),
      ids('SELECT id FROM fmt_reading_deposit WHERE reading IN (SELECT id FROM fmt_holding_reading WHERE holding = ?)'),
      formats.map((each) => each),
    )
    deleteRows(db, declared(db, 'holding_reading'), ids('SELECT id FROM fmt_holding_reading WHERE holding = ?'), formats.map((each) => each))
    unlinkDeductionTypes(db, 'linked_holding', id)
    unaimBuckets(db, 'target_holding', id)
    deleteRows(db, declared(db, 'holding'), [id], formats.map((each) => each))
  })
}

// --- Snapshots --------------------------------------------------------------

export interface NewSnapshot {
  readonly fundAccountId: string
  readonly asOfDate: LocalDate
  readonly totalBalance: Money
  readonly employeeComponent?: Money | undefined
  readonly employerComponent?: Money | undefined
  readonly severanceComponent?: Money | undefined
  readonly depositsSincePrevious?: Money | undefined
  readonly feesChargedSincePrevious?: Money | undefined
  readonly returnSincePrevious?: Money | undefined
  readonly note?: string | undefined
}

type SnapshotEdit = Partial<Omit<NewSnapshot, 'fundAccountId'>>

// A reading is in one currency (`validateSnapshot` refuses a mix), so the
// value's is the one every amount is decoded in.
const SNAPSHOT_SELECT = `SELECT id, holding AS fund_account_id, as_of AS as_of_date,
                                value_currency AS currency, value_minor AS total_balance_minor,
                                employee_minor, employer_minor, severance_minor, deposits_minor,
                                fees_charged_minor, return_amount_minor AS return_minor,
                                deposit_gap_acknowledged, note
                           FROM fmt_holding_reading
                          WHERE 1 = 1`

/** Every reading of one fund, oldest first — the order every window is walked in. */
export function listSnapshots(db: Database, fundAccountId: string): readonly FundBalanceSnapshot[] {
  return decodeSnapshots(
    query(db, `${SNAPSHOT_SELECT} AND holding = ? ORDER BY as_of`, [fundAccountId]),
  )
}

export function findSnapshot(db: Database, id: string): FundBalanceSnapshot | undefined {
  return decodeSnapshots(query(db, `${SNAPSHOT_SELECT} AND id = ?`, [id]))[0]
}

/**
 * A fund's current balance: the reading the holding's `reading` picks (D-272, D-381) — the
 * engine's `latest` by `as_of` — never sorted for again here.
 */
export function latestSnapshot(db: Database, fundAccountId: string): FundBalanceSnapshot | undefined {
  const balance = latestOf(db, 'holding', 'reading', fundAccountId)
  if (balance.kind !== 'VALUE' || balance.at === undefined) return undefined
  return decodeSnapshots(
    query(db, `${SNAPSHOT_SELECT} AND holding = ? AND as_of = ?`, [fundAccountId, String(balance.at)]),
  )[0]
}

export class DuplicateSnapshotError extends Error {
  constructor(readonly asOfDate: LocalDate) {
    super(
      `This fund already has a reading for ${toISODate(asOfDate)}. Edit that one rather than adding a second.`,
    )
    this.name = 'DuplicateSnapshotError'
  }
}

/**
 * Record a reading transcribed from a report. A second reading for one date is refused by name
 * before `one row per holding, as_of` would. The other invariants are `snapshotProblems`',
 * shown by the form beside the field.
 */
export function addSnapshot(db: Database, input: NewSnapshot, _now: number): FundBalanceSnapshot {
  const clash = query(
    db,
    'SELECT id FROM fmt_holding_reading WHERE holding = ? AND as_of = ?',
    [input.fundAccountId, toISODate(input.asOfDate)],
  )
  if (clash.length > 0) throw new DuplicateSnapshotError(input.asOfDate)

  const [id = ''] = insertRows(db, declared(db, 'holding_reading'), [
    {
      holding: input.fundAccountId,
      ...snapshotColumns(input),
      deposit_gap_acknowledged: 0,
    },
  ])

  const created = findSnapshot(db, id)
  if (created === undefined) throw new Error('snapshot did not survive insert')
  return created
}

/** Correct a reading — fields left out are kept, present and `undefined` cleared. */
export function updateSnapshot(db: Database, id: string, edit: SnapshotEdit, _now: number): void {
  const existing = findSnapshot(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof SnapshotEdit>(key: K, current: SnapshotEdit[K]): SnapshotEdit[K] =>
    key in edit ? edit[key] : current

  const total = edit.totalBalance ?? existing.totalBalance
  if (edit.asOfDate !== undefined) {
    const clash = query(
      db,
      `SELECT id FROM fmt_holding_reading
        WHERE holding = ? AND as_of = ? AND id <> ?`,
      [existing.fundAccountId, toISODate(edit.asOfDate), id],
    )
    if (clash.length > 0) throw new DuplicateSnapshotError(edit.asOfDate)
  }

  updateRow(db, declared(db, 'holding_reading'), id, {
    ...snapshotColumns({
      asOfDate: edit.asOfDate ?? existing.asOfDate,
      totalBalance: total,
      employeeComponent: pick('employeeComponent', existing.employeeComponent),
      employerComponent: pick('employerComponent', existing.employerComponent),
      severanceComponent: pick('severanceComponent', existing.severanceComponent),
      depositsSincePrevious: pick('depositsSincePrevious', existing.depositsSincePrevious),
      feesChargedSincePrevious: pick('feesChargedSincePrevious', existing.feesChargedSincePrevious),
      returnSincePrevious: pick('returnSincePrevious', existing.returnSincePrevious),
      note: pick('note', existing.note),
    }),
  })
}

/** A reading's figures as the pack's columns: each money column its own two cells. */
function snapshotColumns(snapshot: Omit<NewSnapshot, 'fundAccountId'>): Record<string, StoredValue> {
  return {
    as_of: toISODate(snapshot.asOfDate),
    ...moneyCells('value', snapshot.totalBalance),
    ...moneyCells('employee', snapshot.employeeComponent),
    ...moneyCells('employer', snapshot.employerComponent),
    ...moneyCells('severance', snapshot.severanceComponent),
    ...moneyCells('deposits', snapshot.depositsSincePrevious),
    ...moneyCells('fees_charged', snapshot.feesChargedSincePrevious),
    ...moneyCells('return_amount', snapshot.returnSincePrevious),
    note: snapshot.note ?? null,
  }
}

export function deleteSnapshot(db: Database, id: string, _now: number): void {
  inTransaction(db, () => {
    const formats = allDeclared(db)
    // The deposit rows go with the reading that transcribed them. They are what
    // one report said, and a report nobody is keeping has nothing left to say.
    deleteRows(db, declared(db, 'reading_deposit'), depositIdsOf(db, id), formats.map((each) => each))
    deleteRows(db, declared(db, 'holding_reading'), [id], formats.map((each) => each))
  })
}

function depositIdsOf(db: Database, snapshotId: string): string[] {
  return query(db, 'SELECT id FROM fmt_reading_deposit WHERE reading = ?', [snapshotId]).map((row) =>
    String(row['id']),
  )
}

/**
 * What stops a reading: `validateSnapshot`'s invariants, and the pack's `parts` identity
 * failing (D-280) — the verdict `format_rows` prints, so a widened tolerance applies here too.
 * A reading missing a part is unchecked and refuses nothing.
 */
interface SnapshotJudgement {
  readonly problems: readonly SnapshotProblem[]
  /** The identity's verdict on the reading, when the document declares one. */
  readonly parts: Verdict | undefined
  /** And its sentence, for a surface that prints rather than draws it. */
  readonly partsSentence: string | undefined
}

export function snapshotProblems(
  db: Database,
  snapshot: FundBalanceSnapshot,
  existing: readonly FundBalanceSnapshot[],
): SnapshotJudgement {
  const problems = [...validateSnapshot(snapshot, existing)]
  const declaration = declared(db, 'holding_reading')
  const judged = verdictsOf(Format.of(declaration), {
    id: snapshot.id,
    cells: { holding: snapshot.fundAccountId, ...snapshotColumns(snapshot) },
  }).find((each) => each.identity.name === PARTS)
  if (judged?.verdict.kind === 'FAILED' && !problems.includes('MIXED_CURRENCY')) {
    problems.push('COMPONENTS_DISAGREE')
  }
  return {
    problems,
    parts: judged?.verdict,
    partsSentence: judged === undefined ? undefined : verdictSentence(judged.identity, judged.verdict),
  }
}

/** The name the pack declares the parts-against-total identity under. */
const PARTS = 'parts'

// --- The deposit table a report prints (D-153) ------------------------------

// A row with no amount at all is never written, so one of its currencies is
// always there — and a row is in one currency.
const DEPOSIT_SELECT = `SELECT d.id, r.holding AS fund_account_id, d.reading AS snapshot_id,
                               d.employer_name, d.deposit_date, d.salary_month,
                               COALESCE(d.total_currency, d.employee_currency, d.employer_currency,
                                        d.severance_currency, d.salary_currency) AS currency,
                               d.employee_minor, d.employer_minor, d.severance_minor, d.total_minor,
                               d.salary_minor, d.note
                          FROM fmt_reading_deposit d JOIN fmt_holding_reading r ON r.id = d.reading
                         WHERE 1 = 1`

/**
 * Every deposit row of a fund, oldest salary month first, ties broken by the report's own date
 * — not the order reports were read in. `distinctDeposits` keeps the first statement of each
 * deposit, and a backfill read newest-first would otherwise cite the latest restatement.
 */
export function listFundDeposits(db: Database, fundAccountId: string): readonly FundDeposit[] {
  return decodeDeposits(
    query(
      db,
      `${DEPOSIT_SELECT} AND r.holding = ?
        ORDER BY d.salary_month, d.deposit_date, r.as_of`,
      [fundAccountId],
    ),
  )
}

/**
 * Write a reading's deposit table whole, replacing what it held: a re-read must be able to
 * remove a row that was never there. Other readings' rows are untouched; `distinctDeposits`
 * resolves overlap (D-153).
 */
export function replaceSnapshotDeposits(
  db: Database,
  snapshotId: string,
  fundAccountId: string,
  rows: readonly ReadDeposit[],
  _now: number,
): void {
  // A reading of another fund is not this fund's table to write.
  if (findSnapshot(db, snapshotId)?.fundAccountId !== fundAccountId) {
    throw new Error('That reading is not this fund’s.')
  }
  const cells: Record<string, StoredValue>[] = []
  for (const row of rows) {
    const currency =
      row.total?.currency ??
      row.employee?.currency ??
      row.employer?.currency ??
      row.severance?.currency ??
      row.salary?.currency
    // A row with no amount at all is not a deposit, and it has no currency to
    // store either. `readDepositRow` never produces one; this is the guard that
    // says so where it would otherwise be an empty string in a NOT NULL column.
    if (currency === undefined) continue

    cells.push({
      reading: snapshotId,
      employer_name: row.employerName ?? null,
      deposit_date: row.depositDate === undefined ? null : toISODate(row.depositDate),
      salary_month: row.salaryMonth === undefined ? null : toYearMonthString(row.salaryMonth),
      ...moneyCells('employee', row.employee),
      ...moneyCells('employer', row.employer),
      ...moneyCells('severance', row.severance),
      ...moneyCells('total', row.total),
      ...moneyCells('salary', row.salary),
      note: row.note ?? null,
    })
  }

  const deposits = declared(db, 'reading_deposit')
  inTransaction(db, () => {
    deleteRows(db, deposits, depositIdsOf(db, snapshotId), allDeclared(db).map((each) => each))
    insertRows(db, deposits, cells)
  })
}


function decodeDeposits(rows: readonly Record<string, unknown>[]): readonly FundDeposit[] {
  return rows.map(decodeDeposit)
}

function decodeDeposit(row: Record<string, unknown>): FundDeposit {
  const currency = String(row['currency'])
  const amount = (value: unknown): Money | undefined => {
    const minor = integer(value)
    return minor === undefined ? undefined : money(minor, currency)
  }
  const month = text(row['salary_month'])
  const paid = text(row['deposit_date'])

  return {
    id: String(row['id']),
    fundAccountId: String(row['fund_account_id']),
    snapshotId: String(row['snapshot_id']),
    employerName: text(row['employer_name']),
    // An unparseable month keeps the row: it still counts towards the fund's total, just no month.
    depositDate: paid === undefined ? undefined : parseISODate(paid),
    salaryMonth: month === undefined ? undefined : parseYearMonth(month),
    employee: amount(row['employee_minor']),
    employer: amount(row['employer_minor']),
    severance: amount(row['severance_minor']),
    total: amount(row['total_minor']),
    salary: amount(row['salary_minor']),
    note: text(row['note']),
  }
}


/**
 * Record that a deposit gap ending at this reading was chased and explained — stored, not
 * derived (D-066), and reversible, since the gap may grow afterwards.
 */
export function acknowledgeDepositGap(
  db: Database,
  snapshotId: string,
  acknowledged: boolean,
  _now: number,
): void {
  updateRow(db, declared(db, 'holding_reading'), snapshotId, {
    deposit_gap_acknowledged: acknowledged ? 1 : 0,
  })
}

// --- Reading across the two, and across the payslips ------------------------

/** Every fund with its most recent reading — what the funds screen and the totals read. */
export function listFundsWithLatest(
  db: Database,
  options?: { readonly includeArchived?: boolean },
): readonly FundWithLatest[] {
  return listFunds(db, options).map((fund) => ({
    fund,
    latest: latestSnapshot(db, fund.id),
  }))
}

/** Which deduction types feed a fund — a query, not a column, so the two directions cannot disagree (D-066). */
export function deductionTypesForFund(db: Database, fundAccountId: string): readonly DeductionType[] {
  return listDeductionTypes(db).filter((type) => type.linkedFundId === fundAccountId)
}

/**
 * What the payslips say should have reached a fund, or every fund — loaded and handed to
 * `expectedContributions`, the one implementation of the rule.
 */
export function expectedContributionsFor(
  db: Database,
  fundAccountId?: string,
): readonly ExpectedContribution[] {
  const all = expectedContributions(listPaychecksWithLines(db), listDeductionTypes(db))
  return fundAccountId === undefined
    ? all
    : all.filter((contribution) => contribution.fundAccountId === fundAccountId)
}

/**
 * The deposit check for one fund, assembled here so no caller pairs one fund's readings with
 * another's payslips or forgets the lag.
 */
export function fundDepositCheck(
  db: Database,
  fundAccountId: string,
  currency: CurrencyCode,
  options?: { readonly lagMonths?: number; readonly tolerance?: DepositTolerance },
): DepositReconciliation | undefined {
  const fund = findFund(db, fundAccountId)
  if (fund === undefined) return undefined

  return reconcileDeposits({
    status: fund.status,
    snapshots: sortSnapshots(listSnapshots(db, fundAccountId)),
    contributions: expectedContributionsFor(db, fundAccountId),
    currency,
    ...(options?.lagMonths === undefined ? {} : { lagMonths: options.lagMonths }),
    ...(options?.tolerance === undefined ? {} : { tolerance: options.tolerance }),
  })
}

/**
 * Everything the fund detail screen derives, from one load of the payslips: the
 * reconciliation, return series and per-period table take the same inputs, so they cannot
 * disagree (D-066, D-067).
 */
interface FundAnalysis {
  readonly fund: FundAccount
  readonly snapshots: readonly FundBalanceSnapshot[]
  /** The cumulative verdict — docs/packs/ledger/f13's one clear sentence. */
  readonly reconciliation: DepositReconciliation
  /** The working behind it, one row per window. */
  readonly periods: readonly DepositPeriod[]
  /**
   * The sharper working, one row per salary month, where the reports printed a deposit table
   * (D-153). Empty for a fund whose reports print only totals; the windows above still answer.
   */
  readonly months: readonly MonthlyDeposit[]
  /** The deposit rows themselves, deduplicated across overlapping reports. */
  readonly deposits: readonly FundDeposit[]
  readonly returns: FundReturns
  readonly fee: EffectiveFee
  /** Which payslip lines feed this fund. docs/packs/ledger/f13's `linkedDeductionTypeIds`, as a query. */
  readonly linkedTypes: readonly DeductionType[]
}

export function fundAnalysis(
  db: Database,
  fundAccountId: string,
  options?: {
    /** Defaults to whatever the fund's own readings are denominated in. */
    readonly currency?: CurrencyCode
    readonly lagMonths?: number
    readonly tolerance?: DepositTolerance
  },
): FundAnalysis | undefined {
  const fund = findFund(db, fundAccountId)
  if (fund === undefined) return undefined

  const snapshots = listSnapshots(db, fundAccountId)
  // A fund is denominated in whatever its readings say. Taking it from the data
  // rather than from the caller means a screen cannot ask for a total in a
  // currency the fund was never recorded in, which `sum` would throw on.
  const currency = options?.currency ?? snapshots[0]?.totalBalance.currency ?? 'ILS'
  const contributions = expectedContributionsFor(db, fundAccountId)
  const deposits = listFundDeposits(db, fundAccountId)
  const shared = {
    status: fund.status,
    snapshots,
    contributions,
    currency,
    ...(options?.lagMonths === undefined ? {} : { lagMonths: options.lagMonths }),
  }

  return {
    fund,
    snapshots,
    reconciliation: reconcileDeposits({
      ...shared,
      ...(options?.tolerance === undefined ? {} : { tolerance: options.tolerance }),
    }),
    periods: depositPeriods(shared),
    months: depositsByMonth({
      deposits,
      contributions,
      currency,
      ...(options?.tolerance === undefined ? {} : { tolerance: options.tolerance }),
    }),
    deposits: distinctDeposits(deposits),
    returns: fundReturns(shared),
    fee: effectiveFee(snapshots, fund.fees.onAccumulationBasisPoints),
    linkedTypes: deductionTypesForFund(db, fundAccountId),
  }
}

/**
 * The deposit check for every fund in one pass over the payslips, not one load per fund.
 * Archived funds are included when asked: archiving does not answer an open gap.
 */
export function fundDepositChecks(
  db: Database,
  currency: CurrencyCode,
  options?: {
    readonly includeArchived?: boolean
    readonly lagMonths?: number
    readonly tolerance?: DepositTolerance
  },
): ReadonlyMap<string, DepositReconciliation> {
  const contributions = expectedContributionsFor(db)
  const byFund = new Map<string, DepositReconciliation>()

  for (const fund of listFunds(db, { includeArchived: options?.includeArchived === true })) {
    byFund.set(
      fund.id,
      reconcileDeposits({
        status: fund.status,
        snapshots: listSnapshots(db, fund.id),
        contributions: contributions.filter(
          (contribution) => contribution.fundAccountId === fund.id,
        ),
        currency,
        ...(options?.lagMonths === undefined ? {} : { lagMonths: options.lagMonths }),
        ...(options?.tolerance === undefined ? {} : { tolerance: options.tolerance }),
      }),
    )
  }

  return byFund
}

/**
 * The months each fund's own deposit tables say fell short (D-389): a payslip paid in for a
 * salary month whose rows show less, or none of a part. Needs one report with a table, not two
 * readings, and names the month.
 */
export function fundMissingMonths(
  db: Database,
  options?: { readonly includeArchived?: boolean; readonly tolerance?: DepositTolerance },
): ReadonlyMap<string, readonly MonthlyDeposit[]> {
  const contributions = expectedContributionsFor(db)
  const out = new Map<string, readonly MonthlyDeposit[]>()
  for (const fund of listFunds(db, { includeArchived: options?.includeArchived === true })) {
    const deposits = listFundDeposits(db, fund.id)
    if (deposits.length === 0) continue
    const currency = listSnapshots(db, fund.id)[0]?.totalBalance.currency ?? 'ILS'
    const missing = depositsByMonth({
      deposits,
      contributions: contributions.filter((one) => one.fundAccountId === fund.id),
      currency,
      ...(options?.tolerance === undefined ? {} : { tolerance: options.tolerance }),
    }).filter((month) => month.status === 'MISSING')
    if (missing.length > 0) out.set(fund.id, missing)
  }
  return out
}

// --- Decoding ---------------------------------------------------------------

function dateOrNull(date: LocalDate | undefined): string | null {
  return date === undefined ? null : toISODate(date)
}

/** A money column's two cells, both empty for no amount. */

const VALID_TYPES: ReadonlySet<string> = new Set<string>(FUND_TYPES)
const VALID_STATUSES: ReadonlySet<string> = new Set<string>(FUND_STATUSES)


function decodeFunds(rows: readonly Record<string, unknown>[]): readonly FundAccount[] {
  const funds: FundAccount[] = []
  for (const row of rows) {
    const fund = decodeFund(row)
    if (fund !== undefined) funds.push(fund)
  }
  return funds
}

/** A fund type this build does not know is skipped: it has no fee benchmark and no section. */
function decodeFund(row: Record<string, unknown>): FundAccount | undefined {
  const fundType = String(row['fund_type'])
  if (!VALID_TYPES.has(fundType)) return undefined

  const status = String(row['status'] ?? 'ACTIVE')

  return {
    id: String(row['id']),
    name: String(row['name']),
    fundType: fundType as FundType,
    institutionId: text(row['institution_id']),
    policyNumber: text(row['policy_number']),
    investmentTrack: text(row['investment_track']),
    status: VALID_STATUSES.has(status) ? (status as FundStatus) : 'ACTIVE',
    employerName: text(row['employer_name']),
    openedDate: date(row['opened_date']),
    firstDepositDate: date(row['first_deposit_date']),
    fees: {
      onAccumulationBasisPoints: integer(row['fee_on_accumulation_bp']),
      onDepositBasisPoints: integer(row['fee_on_deposit_bp']),
    },
    feeNegotiatedUntil: date(row['fee_negotiated_until']),
    agreedReturnBasisPoints: integer(row['agreed_return_bp']),
    beneficiaries: text(row['beneficiaries']),
    notes: text(row['notes']),
    isArchived: Number(row['is_archived'] ?? 0) === 1,
  }
}

function decodeSnapshots(
  rows: readonly Record<string, unknown>[],
): readonly FundBalanceSnapshot[] {
  const snapshots: FundBalanceSnapshot[] = []
  for (const row of rows) {
    const snapshot = decodeSnapshot(row)
    if (snapshot !== undefined) snapshots.push(snapshot)
  }
  return snapshots
}

/** A reading with no readable date is skipped: every window, ordering and uniqueness rule rests on it. */
function decodeSnapshot(row: Record<string, unknown>): FundBalanceSnapshot | undefined {
  const asOfDate = date(row['as_of_date'])
  if (asOfDate === undefined) return undefined

  const currency = String(row['currency'])
  const amount = (value: unknown): Money | undefined => {
    const minor = integer(value)
    return minor === undefined ? undefined : money(minor, currency)
  }

  return {
    id: String(row['id']),
    fundAccountId: String(row['fund_account_id']),
    asOfDate,
    totalBalance: money(Number(row['total_balance_minor'] ?? 0), currency),
    employeeComponent: amount(row['employee_minor']),
    employerComponent: amount(row['employer_minor']),
    severanceComponent: amount(row['severance_minor']),
    depositsSincePrevious: amount(row['deposits_minor']),
    feesChargedSincePrevious: amount(row['fees_charged_minor']),
    returnSincePrevious: amount(row['return_minor']),
    depositGapAcknowledged: Number(row['deposit_gap_acknowledged'] ?? 0) === 1,
    note: text(row['note']),
  }
}


function integer(value: unknown): number | undefined {
  return value == null ? undefined : Number(value)
}

function date(value: unknown): LocalDate | undefined {
  return value == null ? undefined : parseISODate(String(value))
}
