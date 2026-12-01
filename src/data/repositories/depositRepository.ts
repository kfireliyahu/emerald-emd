/** Deposits into goals, transfers between them, and the deposits a plan proposes. Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { newId } from '@/core/id.ts'
import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import { localDate, toISODate, toYearMonthString, type LocalDate, type YearMonth } from '@/core/time.ts'
import { type DepositSourceKind, type SavingDeposit } from '@/domain/model/savings.ts'
import { query } from '../db/database.ts'
import { fedDeposits } from './goalDepositRepository.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { findGoal, GoalHasNoHoldingError } from './goalRepository.ts'
import { decodeDeposits } from './savingsCodec.ts'

// --- Deposits ---------------------------------------------------------------

export interface NewDeposit {
  readonly goalId: string
  readonly date: LocalDate
  readonly amount: Money
  readonly holdingId: string
  readonly sourceKind?: DepositSourceKind | undefined
  readonly sourceRefId?: string | undefined
  readonly transferGroupKey?: string | undefined
  readonly note?: string | undefined
}

export type DepositEdit = Partial<Omit<NewDeposit, 'goalId'>> & { readonly goalId?: string }

const DEPOSIT_SELECT = `SELECT id, goal AS goal_id, date, amount_currency AS currency, amount_minor,
                               holding AS holding_id, source_kind, source_key AS source_ref_id,
                               transfer_group_key, note
                          FROM fmt_saving_deposit
                         WHERE 1 = 1`

export interface DepositFilter {
  readonly goalId?: string | undefined
  readonly holdingId?: string | undefined
  readonly from?: LocalDate | undefined
  readonly to?: LocalDate | undefined
}

/**
 * Deposits, newest first — the flat chronological list docs/f07 asks for, and
 * the rows every balance is summed from: what a person typed, and what the
 * goals' feeds bring, worked out on read (`fedDeposits`, M36 U05).
 *
 * **Uncapped on purpose**, unlike the ledger. A savings history is a few hundred
 * rows over years where the ledger is tens of thousands a year, and every caller
 * here needs the whole set: a balance over the most recent 500 deposits would be
 * a wrong balance, which is exactly what this feature cannot have.
 */
export function listDeposits(db: Database, filter: DepositFilter = {}): readonly SavingDeposit[] {
  const clauses: string[] = []
  const params: (string | number)[] = []

  if (filter.goalId !== undefined) {
    clauses.push('goal = ?')
    params.push(filter.goalId)
  }
  if (filter.holdingId !== undefined) {
    clauses.push('holding = ?')
    params.push(filter.holdingId)
  }
  if (filter.from !== undefined) {
    clauses.push('date >= ?')
    params.push(toISODate(filter.from))
  }
  if (filter.to !== undefined) {
    clauses.push('date <= ?')
    params.push(toISODate(filter.to))
  }

  const where = clauses.length === 0 ? '' : ` AND ${clauses.join(' AND ')}`
  const typed = decodeDeposits(query(db, `${DEPOSIT_SELECT}${where} ORDER BY date DESC, id`, params))
  // What the feeds bring, worked out on read beside what a person typed (M36 U05, D-381).
  const from = filter.from === undefined ? undefined : toISODate(filter.from)
  const to = filter.to === undefined ? undefined : toISODate(filter.to)
  const fed = fedDeposits(db).filter((one) => {
    const day = toISODate(one.date)
    return (
      (filter.goalId === undefined || one.goalId === filter.goalId) &&
      (filter.holdingId === undefined || one.holdingId === filter.holdingId) &&
      (from === undefined || day >= from) &&
      (to === undefined || day <= to)
    )
  })
  if (fed.length === 0) return typed
  return [...typed, ...fed].sort((a, b) => {
    const byDay = toISODate(b.date).localeCompare(toISODate(a.date))
    return byDay !== 0 ? byDay : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export function findDeposit(db: Database, id: string): SavingDeposit | undefined {
  return decodeDeposits(query(db, `${DEPOSIT_SELECT} AND id = ?`, [id]))[0]
}

export function addDeposit(db: Database, input: NewDeposit, _now: number): SavingDeposit {
  const [id = ''] = insertDeposits(db, [input])

  const created = findDeposit(db, id)
  if (created === undefined) throw new Error('deposit did not survive insert')
  return created
}

/** Write deposits through the engine, returning their ids in order. */
export function insertDeposits(db: Database, inputs: readonly NewDeposit[]): readonly string[] {
  return insertRows(
    db,
    declared(db, 'saving_deposit'),
    inputs.map((input) => ({
      goal: input.goalId,
      date: toISODate(input.date),
      amount_minor: input.amount.minor,
      amount_currency: input.amount.currency,
      holding: input.holdingId,
      source_kind: input.sourceKind ?? 'MANUAL',
      source_key: input.sourceRefId ?? null,
      transfer_group_key: input.transferGroupKey ?? null,
      note: input.note ?? null,
    })),
  )
}

export function updateDeposit(db: Database, id: string, edit: DepositEdit, _now: number): void {
  const existing = findDeposit(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof DepositEdit>(key: K, current: DepositEdit[K]): DepositEdit[K] =>
    key in edit ? edit[key] : current

  const amount = edit.amount ?? existing.amount

  updateRow(db, declared(db, 'saving_deposit'), id, {
    goal: edit.goalId ?? existing.goalId,
    date: toISODate(edit.date ?? existing.date),
    amount_minor: amount.minor,
    amount_currency: amount.currency,
    holding: edit.holdingId ?? existing.holdingId,
    note: pick('note', existing.note) ?? null,
  })
}

/**
 * Remove a deposit — and both legs of it, when it is half of a transfer.
 *
 * A transfer that lost one leg would move a goal's balance while claiming to
 * have moved nothing between places, which is the invariant `validateTransfer`
 * checks at entry. Deleting one side must not be able to create the state the
 * entry form refuses.
 */
export function deleteDeposit(db: Database, id: string, _now: number): void {
  const existing = findDeposit(db, id)
  if (existing === undefined) return

  const ids =
    existing.transferGroupKey === undefined
      ? [id]
      : query(db, 'SELECT id FROM fmt_saving_deposit WHERE transfer_group_key = ?', [
          existing.transferGroupKey,
        ]).map((row) => String(row['id']))
  deleteRows(db, declared(db, 'saving_deposit'), ids, allDeclared(db).map((each) => each))
}

export interface NewTransfer {
  readonly goalId: string
  readonly date: LocalDate
  readonly amount: Money
  readonly fromHoldingId: string
  readonly toHoldingId: string
  readonly note?: string | undefined
}

/**
 * Move money between holdings: two legs, one key, netting to zero.
 *
 * Written here rather than as two `addDeposit` calls by a screen, because the
 * pair is the unit — a caller that wrote one leg and then failed would leave the
 * goal's balance changed by a move that was supposed to change nothing.
 */
export function recordTransfer(
  db: Database,
  input: NewTransfer,
  _now: number,
): readonly SavingDeposit[] {
  const key = newId()
  const magnitude = Math.abs(input.amount.minor)
  const shared = {
    goalId: input.goalId,
    date: input.date,
    sourceKind: 'MANUAL' as const,
    transferGroupKey: key,
    // Never a bare row: a file opened in a SQLite browser should say what these
    // two entries are. The movement lists drop this note, because a row that
    // already reads "moved between places" does not need it twice.
    note: input.note ?? 'Moved between holdings',
  }

  insertDeposits(db, [
    { ...shared, amount: money(-magnitude, input.amount.currency), holdingId: input.fromHoldingId },
    { ...shared, amount: money(magnitude, input.amount.currency), holdingId: input.toHoldingId },
  ])

  return decodeDeposits(
    query(db, `${DEPOSIT_SELECT} AND transfer_group_key = ? ORDER BY amount_minor`, [key]),
  )
}

/**
 * The ref a plan's deposit is unique per: one per plan, per month, per bucket.
 *
 * The bucket rather than the goal, because two buckets in one plan may point at
 * the same goal on purpose — "house" and "house, from the bonus" — and keying on
 * the goal would make the second overwrite the first.
 */
export function planDepositRef(planId: string, period: YearMonth, bucketId: string): string {
  return `${planId}:${toYearMonthString(period)}:${bucketId}`
}

/**
 * Record — or correct — the deposit a split plan proposes for one bucket.
 *
 * Upserted on the ref above, so applying a plan twice moves a figure rather than
 * adding a second deposit. That is the mechanism the unique index enforces
 * (D-075); the splitter's own
 * "diffs against what is already there" (D-058) reads the other side of it
 * through `planDeposits`.
 *
 * **Dated the first of the month it plans**, not today: a plan applied to
 * September on the 28th of August is a claim about September, and dating it
 * today would put it in the wrong month's contribution bar.
 */
export function applyPlanDeposit(
  db: Database,
  input: {
    readonly planId: string
    readonly period: YearMonth
    readonly bucketId: string
    readonly goalId: string
    readonly amount: Money
  },
  _now: number,
): void {
  const goal = findGoal(db, input.goalId)
  if (goal === undefined) return

  const holdingId = goal.defaultHoldingId
  // The same refusal a payslip's deposit meets (`fedDeposits`), for the same reason: money has
  // to sit somewhere, and picking a holding on the user's behalf would put it
  // somewhere they never said.
  if (holdingId === undefined) throw new GoalHasNoHoldingError(goal.name)

  const ref = planDepositRef(input.planId, input.period, input.bucketId)
  const existing = decodeDeposits(
    query(db, `${DEPOSIT_SELECT} AND source_kind = 'FROM_PLAN' AND source_key = ?`, [ref]),
  )[0]

  if (existing !== undefined) {
    updateRow(db, declared(db, 'saving_deposit'), existing.id, {
      amount_minor: input.amount.minor,
      amount_currency: input.amount.currency,
      holding: holdingId,
    })
    return
  }

  insertDeposits(db, [
    {
      goalId: input.goalId,
      date: localDate(input.period.year, input.period.month, 1),
      amount: input.amount,
      holdingId,
      sourceKind: 'FROM_PLAN',
      sourceRefId: ref,
      note: `Planned for ${toYearMonthString(input.period)}`,
    },
  ])
}

/**
 * What a plan has already put into each goal for one month, keyed by **goal id**
 * — the shape `applyPlan` diffs against.
 *
 * Keyed by goal because that is what a suggestion names; two buckets pointing at
 * one goal therefore read as one figure here, which is the right answer to
 * "how much of this month's plan has already landed in this goal".
 */
export function planDeposits(
  db: Database,
  planId: string,
  period: YearMonth,
  currency: CurrencyCode,
): ReadonlyMap<string, Money> {
  const prefix = `${planId}:${toYearMonthString(period)}:`
  const rows = decodeDeposits(
    query(db, `${DEPOSIT_SELECT} AND source_kind = 'FROM_PLAN' AND source_key LIKE ?`, [
      `${prefix}%`,
    ]),
  )

  const byGoal = new Map<string, Money>()
  for (const row of rows) {
    if (row.amount.currency !== currency) continue
    const running = byGoal.get(row.goalId)
    byGoal.set(row.goalId, money((running?.minor ?? 0) + row.amount.minor, currency))
  }
  return byGoal
}

/**
 * Which holding each goal's money for one month actually landed in.
 *
 * **The deposit's own holding, not the goal's default**, which is the whole
 * point of asking: the default is where the *next* generated deposit would go,
 * and one already written may since have been moved. The trace view is about
 * where the money is (D-193).
 *
 * Matched by source ref rather than by date, because neither generated deposit
 * is dated inside the month it belongs to — a payroll deposit carries the
 * payment date, which is usually the month after the salary month, and a plan's
 * is dated the first of the month it plans.
 */
export function generatedDepositHoldings(
  db: Database,
  period: YearMonth,
  paycheckId: string | undefined,
  planId: string | undefined,
): ReadonlyMap<string, string> {
  const byGoal = new Map<string, string>()

  const collect = (clause: string, params: readonly string[]): void => {
    for (const row of decodeDeposits(query(db, `${DEPOSIT_SELECT} AND ${clause}`, [...params]))) {
      byGoal.set(row.goalId, row.holdingId)
    }
  }

  if (paycheckId !== undefined) {
    collect(`source_kind = 'FROM_PAYCHECK_DEDUCTION' AND source_key LIKE ?`, [`${paycheckId}:%`])
  }
  if (planId !== undefined) {
    collect(`source_kind = 'FROM_PLAN' AND source_key LIKE ?`, [
      `${planId}:${toYearMonthString(period)}:%`,
    ])
  }

  return byGoal
}
