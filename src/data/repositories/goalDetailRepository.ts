/** What a goal holds and has put in, its figures and its parts, and what closing or deleting it refuses. Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import { type LocalDate } from '@/core/time.ts'
import { type SavingDeposit, type SavingGoal } from '@/domain/model/savings.ts'
import { goalProgress, type GoalFigures, type GoalProgress } from '@/domain/savings.ts'
import { type GoalPartInput } from '@/domain/cushion.ts'
import { inTransaction, query } from '../db/database.ts'
import { fedDeposits, goalFeeds } from './goalDepositRepository.ts'
import { declaredFigures } from '../packs/ledger/figures.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows } from './formatRowRepository.ts'
import { unlinkDeductionTypes } from './deductionTypeRepository.ts'
import { unaimBuckets } from './relinkRepository.ts'
import { findDeposit, insertDeposits, listDeposits } from './depositRepository.ts'
import { findGoal, listGoals, setGoalClosed } from './goalRepository.ts'
import { listHoldings } from './holdingRepository.ts'
import { costBasisCheck } from '@/domain/goalDeposits.ts'
import { listHoldingReadings, rowsPutIn } from './holdingReadingRepository.ts'
import { goalHoldingFeeds, type HoldingPutIn } from './goalDepositRepository.ts'

/** What a goal still holds in one holding: the net of its movements there, above zero. */
export interface GoalHeld {
  readonly holdingId: string
  readonly amount: Money
}

/**
 * **What a goal still holds, holding by holding** (M64 F72, D-645): the net of
 * every movement into each — typed and fed alike — keeping only what is above
 * zero, one line per holding and currency. What *I spent it* takes out.
 */
export function goalHeld(db: Database, goalId: string): readonly GoalHeld[] {
  const sums = new Map<string, GoalHeld>()
  for (const deposit of listDeposits(db, { goalId })) {
    const key = `${deposit.holdingId}\u0000${deposit.amount.currency}`
    const was = sums.get(key)
    sums.set(key, {
      holdingId: deposit.holdingId,
      amount: money((was?.amount.minor ?? 0) + deposit.amount.minor, deposit.amount.currency),
    })
  }
  return [...sums.values()].filter((one) => one.amount.minor > 0)
}

export class GoalFollowsItsHoldingError extends Error {
  constructor(readonly goalName: string) {
    super(
      `${goalName} follows its holding's own rows, so a sale there is its money out; nothing can be typed against it. Close it without saying it was spent.`,
    )
    this.name = 'GoalFollowsItsHoldingError'
  }
}

export interface GoalClose {
  /** The money it holds was spent: take it out, then close. False closes it and the money stays held. */
  readonly spent: boolean
  /** The day the withdrawal is dated. */
  readonly asOf: LocalDate
  /** The withdrawal's why, in the person's language; `Spent on <goal>` when not given. */
  readonly note?: string | undefined
}

/**
 * **Close a goal, and say whether its money was spent** (M64 F72, D-645) — one
 * write. Asked by the maintainer of a goal saved in the bank, reached and spent:
 * a closed goal's deposits still count in the bank's split (`goalParts`), so the
 * cushion stayed short by money that was gone. Spent, it records the withdrawal
 * of what the goal holds in each holding — a typed negative deposit whose why is
 * that it was spent on the goal, the same row a person types as *Money out* — and
 * closes it, all or nothing; not spent, it only closes, and the money stays held.
 *
 * A goal that follows its holding's rows (D-357) has no typed movements: its
 * sale is its money out, so a spent close of one that still holds money is
 * refused rather than written beside the rows that are its truth.
 *
 * Returns the withdrawals written, so a screen can undo them.
 */
export function closeGoal(db: Database, goalId: string, input: GoalClose, now: number): readonly SavingDeposit[] {
  const goal = findGoal(db, goalId)
  if (goal === undefined) throw new Error('That goal is not in this document.')
  const held = input.spent ? goalHeld(db, goalId) : []
  if (held.length > 0 && goalFeeds(db).get(goalId)?.kind === 'HOLDING') throw new GoalFollowsItsHoldingError(goal.name)
  return inTransaction(db, () => {
    const ids = insertDeposits(
      db,
      held.map((one) => ({
        goalId,
        date: input.asOf,
        amount: money(-one.amount.minor, one.amount.currency),
        holdingId: one.holdingId,
        sourceKind: 'MANUAL' as const,
        note: input.note ?? `Spent on ${goal.name}`,
      })),
    )
    setGoalClosed(db, goalId, true, now)
    return ids.flatMap((id) => findDeposit(db, id) ?? [])
  })
}

export class GoalHasDepositsError extends Error {
  constructor(
    readonly goalName: string,
    readonly depositCount: number,
  ) {
    super(
      `${goalName} has ${depositCount} deposit${depositCount === 1 ? '' : 's'} recorded against it. Close it to keep the history, or move the deposits to another goal first.`,
    )
    this.name = 'GoalHasDepositsError'
  }
}

/**
 * Remove a goal, refusing while it has deposits — docs/f07's edge case, whose
 * two alternatives the message names.
 *
 * A goal with no deposits takes its deduction-type links with it, for the reason
 * `deleteFund` clears its own (D-067): a link to a goal that is gone would go on
 * generating payroll deposits for something nobody can see.
 */
export function deleteGoal(db: Database, id: string, _now: number): void {
  const goal = findGoal(db, id)
  if (goal === undefined) return

  const rows = query(db, 'SELECT COUNT(*) AS n FROM fmt_saving_deposit WHERE goal = ?', [id])
  const depositCount = Number(rows[0]?.['n'] ?? 0)
  if (depositCount > 0) throw new GoalHasDepositsError(goal.name, depositCount)

  inTransaction(db, () => {
    unlinkDeductionTypes(db, 'linked_saving_goal', id)
    unaimBuckets(db, 'target_saving_goal', id)
    deleteRows(db, declared(db, 'saving_goal'), [id], allDeclared(db).map((each) => each))
  })
}

/** Each goal's money in each account: the net of its deposits into that account's own cash holding (D-360). */
export function goalParts(db: Database, currency: CurrencyCode): readonly GoalPartInput[] {
  const accountOf = new Map<string, string>()
  for (const holding of listHoldings(db, { includeArchived: true })) {
    if (holding.accountId !== undefined) accountOf.set(holding.id, holding.accountId)
  }
  if (accountOf.size === 0) return []
  const names = new Map(listGoals(db, { includeClosed: true }).map((goal) => [goal.id, goal.name]))
  const sums = new Map<string, GoalPartInput>()
  for (const deposit of listDeposits(db)) {
    const accountId = accountOf.get(deposit.holdingId)
    if (accountId === undefined || deposit.amount.currency !== currency) continue
    const key = `${deposit.goalId}\u0000${accountId}`
    const was = sums.get(key)
    sums.set(key, {
      goalId: deposit.goalId,
      goalName: names.get(deposit.goalId) ?? 'A goal this document no longer has',
      accountId,
      amount: money((was?.amount.minor ?? 0) + deposit.amount.minor, currency),
    })
  }
  return [...sums.values()]
}

/** The totals and worked-out columns the pack declares on `saving_goal` (M36 U03). */
const GOAL_FIGURES = ['balance', 'opening', 'growth', 'liquid', 'put_in', 'progress'] as const

/** A goal with no row to read: nothing worked out. */
const NO_GOAL_FIGURES: GoalFigures = {
  balance: undefined,
  opening: undefined,
  growth: undefined,
  liquid: undefined,
  putIn: undefined,
  progress: undefined,
}

/**
 * **What the document works out about each goal** (M36 U03) — its declared
 * totals in one query, by goal id. A total of no deposits is zero in `currency`.
 *
 * **The declaration totals what a person typed; the feeds are added here**
 * (M36 U05, D-381). What a goal's feed brings is worked out on read and never
 * stored, so the declared `balance` cannot see it: a goal with fed deposits has
 * them added to its balance, growth and liquid — in one currency, or no figure,
 * as the declared sum refuses two — and its put-in and progress worked out
 * again from those, as the pack declares them.
 */
export function goalFigures(
  db: Database,
  currency: CurrencyCode,
  goalId?: string,
): ReadonlyMap<string, GoalFigures> {
  const read = declaredFigures(
    db,
    'saving_goal',
    GOAL_FIGURES,
    goalId === undefined ? '1 = 1' : 't.id = ?',
    goalId === undefined ? [] : [goalId],
  )
  const fed = fedDeposits(db).filter((one) => goalId === undefined || one.goalId === goalId)
  const liquid =
    fed.length === 0
      ? new Set<string>()
      : new Set(listHoldings(db, { includeArchived: true }).filter((one) => one.isLiquid).map((one) => one.id))
  const goals = fed.length === 0 ? new Map<string, SavingGoal>() : new Map(listGoals(db, { includeClosed: true }).map((one) => [one.id, one]))
  return new Map(
    [...read].map(([id, one]) => {
      const declared: GoalFigures = {
        balance: one.money('balance', currency),
        opening: one.money('opening', currency),
        growth: one.money('growth', currency),
        liquid: one.money('liquid', currency),
        putIn: one.money('put_in', currency),
        progress: one.number('progress'),
      }
      const brought = fed.filter((each) => each.goalId === id)
      return [id, brought.length === 0 ? declared : withFed(declared, brought, liquid, goals.get(id)?.targetAmount)]
    }),
  )
}

/** A goal's declared figures with what its feeds bring added (D-381). */
function withFed(
  declared: GoalFigures,
  fed: readonly SavingDeposit[],
  liquid: ReadonlySet<string>,
  target: Money | undefined,
): GoalFigures {
  const plus = (base: Money | undefined, deposits: readonly SavingDeposit[]): Money | undefined => {
    if (base === undefined) return undefined
    let minor = base.minor
    for (const one of deposits) {
      if (one.amount.currency !== base.currency) return undefined
      minor += one.amount.minor
    }
    return money(minor, base.currency)
  }
  const balance = plus(declared.balance, fed)
  const growth = plus(declared.growth, fed.filter((one) => one.sourceKind === 'GROWTH'))
  const putIn = balance === undefined || growth === undefined ? undefined : money(balance.minor - growth.minor, balance.currency)
  const progress =
    balance === undefined || target === undefined || target.currency !== balance.currency || target.minor === 0
      ? undefined
      : balance.minor / target.minor
  return {
    balance,
    opening: declared.opening,
    growth,
    liquid: plus(declared.liquid, fed.filter((one) => liquid.has(one.holdingId))),
    putIn,
    progress,
  }
}

/** One goal with everything derived about it — the goal detail screen's whole content. */
export function goalDetail(
  db: Database,
  goalId: string,
  asOf: LocalDate,
  currency: CurrencyCode,
): (GoalProgress & { readonly deposits: readonly SavingDeposit[] }) | undefined {
  const goal = findGoal(db, goalId)
  if (goal === undefined) return undefined

  const deposits = listDeposits(db, { goalId })
  const holdings = listHoldings(db, { includeArchived: true })
  const figures = goalFigures(db, currency, goalId).get(goalId)
  return {
    ...goalProgress({ goal, deposits, holdings, asOf, currency, figures: figures ?? NO_GOAL_FIGURES }),
    deposits,
  }
}

/**
 * **A holding's rows, against the cost basis its latest reading printed** (M30 U4,
 * D-357; U5, D-358) — by the reading's own day, so a buy after it is not counted
 * against a cost that could not include it. `unchecked`, and why, until a reading
 * prints a cost: never a quiet `proved`.
 */
export function holdingPutIn(db: Database, holdingId: string, currency: CurrencyCode): HoldingPutIn {
  const all = rowsPutIn(db, holdingId, currency)
  const reading = [...listHoldingReadings(db, holdingId)].reverse().find((one) => one.costBasis !== undefined)
  if (reading === undefined) {
    return { rows: all.rows, putIn: all.putIn, check: costBasisCheck(all.putIn, undefined, all.otherCurrencies) }
  }
  const by = rowsPutIn(db, holdingId, currency, reading.asOf)
  return {
    rows: all.rows,
    putIn: all.putIn,
    reading: { asOf: reading.asOf, rows: by.rows, putIn: by.putIn },
    check: costBasisCheck(by.putIn, reading.costBasis, by.otherCurrencies),
  }
}

/** What a goal fed by its holding is worth, and what went in — the goal views' two figures (M30 U5). */
interface GoalWorth {
  /** The day of the holding's latest reading. */
  readonly asOf: string
  /** The goal's balance: its latest reading, and what went in after its day at cost. */
  readonly worth: Money
  /** What the goal's deposits put in, growth left out. */
  readonly putIn: Money
}

/**
 * **A goal fed by its holding is worth its latest reading** (M30 U5, D-358), with
 * what went in beside it — a goal can go down, and that is true. Both are sums of
 * the goal's own deposits, the growth a reading derived among them, so this never
 * disagrees with the balance `goalProgress` reports. `undefined` for a goal not fed
 * by its holding, or whose holding has no reading in its currency yet.
 */
export function goalWorth(db: Database, goalId: string, currency: CurrencyCode): GoalWorth | undefined {
  const holdingId = goalHoldingFeeds(db).get(goalId)
  if (holdingId === undefined) return undefined
  const reading = [...listHoldingReadings(db, holdingId)].reverse().find((one) => one.value.currency === currency)
  if (reading === undefined) return undefined
  // The goal's own declared figures (M36 U03): `balance` and `put_in`, as the
  // document works them out — not a second sum here. Deposits in another
  // currency than the reading leave no one figure to show.
  const figures = goalFigures(db, currency, goalId).get(goalId)
  const worth = figures?.balance
  const putIn = figures?.putIn
  if (worth?.currency !== currency || putIn?.currency !== currency) return undefined
  return { asOf: reading.asOf, worth, putIn }
}
