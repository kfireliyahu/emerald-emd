/**
 * Three small readings that make a goal's month easier to decide.
 *
 * - Planned against moved: what left the bank for a goal in the last three full months.
 * - Suggest a split: fills the goals' amounts by nearest date inside what Plan has for goals;
 *   nothing here writes.
 * - Still set aside? A set-aside amount nobody has confirmed in 90 days is asked about once.
 */

import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import { addMonths, daysBetween, monthsBetween, toISODate, toYearMonthString, yearMonthOf, type LocalDate, type YearMonth } from '@/core/time.ts'
import { neededMonthly, type GoalLine } from '@/domain/goalPlan.ts'
import { originOf } from '@/domain/goalDeposits.ts'
import type { SavingDeposit } from '@/domain/model/savings.ts'

// --- Planned against moved --------------------------------------------------

/** The months the comparison looks at: the three full months before this one. */
export const MOVED_MONTHS = 3

/** First day of the month `from` back `MOVED_MONTHS` months, and of `from` itself (exclusive end). */
export function movedWindow(from: YearMonth): { readonly start: string; readonly end: string; readonly first: YearMonth; readonly last: YearMonth } {
  const first = addMonths(from, -MOVED_MONTHS)
  const last = addMonths(from, -1)
  return { start: `${toYearMonthString(first)}-01`, end: `${toYearMonthString(from)}-01`, first, last }
}

/**
 * What the bank moved into one goal in the window: derived deposits only, since a set-aside
 * amount moves nothing. Signed, so a transfer returned counts against it.
 */
export function movedIntoGoal(deposits: readonly SavingDeposit[], goalId: string, from: YearMonth, currency: CurrencyCode): Money {
  const { start, end } = movedWindow(from)
  let sum = 0
  for (const deposit of deposits) {
    if (deposit.goalId !== goalId || deposit.amount.currency !== currency) continue
    if (originOf(deposit.sourceKind) !== 'DERIVED') continue
    const date = toISODate(deposit.date)
    if (date >= start && date < end) sum += deposit.amount.minor
  }
  return money(sum, currency)
}

/**
 * Moved against planned, counting only months the goal was taking money, so a new goal does not
 * read as a large negative.
 *
 * - Paused is not compared: a pause records the month it ends, not when it began.
 * - The window starts with the goal, whose earliest deposit of any kind stands in for the date
 *   it keeps nowhere; none yet, or only this month's, has nothing to compare.
 */
export type VersusPlan =
  | { readonly kind: 'PAUSED' }
  | { readonly kind: 'NOTHING_YET' }
  | { readonly kind: 'COMPARED'; readonly months: number; readonly planned: Money; readonly difference: Money }

export function versusPlan(
  deposits: readonly SavingDeposit[],
  goalId: string,
  from: YearMonth,
  monthly: Money,
  paused: boolean,
): VersusPlan {
  if (paused) return { kind: 'PAUSED' }
  const { first } = movedWindow(from)
  let began: YearMonth | undefined
  for (const deposit of deposits) {
    if (deposit.goalId !== goalId) continue
    const month = yearMonthOf(deposit.date)
    if (began === undefined || monthsBetween(month, began) > 0) began = month
  }
  if (began === undefined) return { kind: 'NOTHING_YET' }
  const start = monthsBetween(first, began) > 0 ? began : first
  const months = Math.min(MOVED_MONTHS, Math.max(0, monthsBetween(start, from)))
  if (months === 0) return { kind: 'NOTHING_YET' }
  const moved = movedIntoGoal(deposits, goalId, from, monthly.currency)
  const planned = money(monthly.minor * months, monthly.currency)
  return { kind: 'COMPARED', months, planned, difference: money(moved.minor - planned.minor, monthly.currency) }
}

// --- Still set aside? --------------------------------------------------------

const SET_ASIDE_ASKS_AFTER_DAYS = 90

/** One set-aside deposit and the day it was last said to still be there. */
export interface SetAsideHeld {
  readonly depositId: string
  readonly goalId: string
  readonly date: LocalDate
  /** The later of the day it was set aside and the day somebody confirmed it. */
  readonly lastSaidOn: LocalDate
  readonly amount: Money
}

/** Whether a set-aside amount is old enough to ask about: more than 90 days since anyone said it was there. */
export function isStaleSetAside(held: SetAsideHeld, asOf: LocalDate): boolean {
  return held.amount.minor > 0 && daysBetween(held.lastSaidOn, asOf) > SET_ASIDE_ASKS_AFTER_DAYS
}

// --- Suggest a split ---------------------------------------------------------

interface SuggestionInput {
  readonly line: GoalLine
  /** A paused goal is left alone: its month goes back to Plan. */
  readonly paused: boolean
}

type SuggestionReason =
  | 'ON_TIME' // the amount that gets it there on its date
  | 'A_YEAR' // no date, so a year's worth of the shortfall
  | 'WHAT_IS_LEFT' // wanted more than was left
  | 'REACHED'
  | 'NO_TARGET'
  | 'PAUSED'
  | 'NOTHING_LEFT'

interface SuggestedAmount {
  readonly goalId: string
  readonly name: string
  /** What the goal gets each month under the suggestion. */
  readonly amount: Money
  /** What it would take to be on time, when that is more than it gets. */
  readonly wanted: Money
  readonly reason: SuggestionReason
}

export interface Suggestion {
  readonly amounts: readonly SuggestedAmount[]
  readonly pool: Money
  /** What the suggestion leaves of the pool for everything else. */
  readonly left: Money
}

/** A goal with no date is sized as a year of its shortfall: it has no deadline to size it by. */
const NO_DATE_MONTHS = 12

/**
 * Goals by nearest date, no kind first (a goal that must come first is given the nearest date),
 * each taking what it needs to arrive on time until the pool — what goals take now plus what
 * Plan has left — runs out. One with no date is sized as a year; reached, untargeted and paused
 * goals get nothing.
 */
export function suggestSplit(inputs: readonly SuggestionInput[], pool: Money, from: YearMonth): Suggestion {
  const { currency } = pool
  let room = Math.max(0, pool.minor)
  const ranked = [...inputs].sort((a, b) => {
    const ad = a.line.due
    const bd = b.line.due
    if (ad === undefined && bd === undefined) return a.line.name.localeCompare(b.line.name)
    if (ad === undefined) return 1
    if (bd === undefined) return -1
    return monthsBetween(bd, ad) || a.line.name.localeCompare(b.line.name)
  })

  const byGoal = new Map<string, SuggestedAmount>()
  for (const input of ranked) {
    const { line } = input
    const zero = money(0, currency)
    const none = (reason: SuggestionReason): SuggestedAmount => ({ goalId: line.goalId, name: line.name, amount: zero, wanted: zero, reason })
    if (input.paused) {
      byGoal.set(line.goalId, none('PAUSED'))
      continue
    }
    if (line.target === undefined) {
      byGoal.set(line.goalId, none('NO_TARGET'))
      continue
    }
    const shortfall = line.target.minor - line.balance.minor
    if (shortfall <= 0) {
      byGoal.set(line.goalId, none('REACHED'))
      continue
    }
    const dated = neededMonthly(line, from)
    const want = dated !== undefined ? dated.minor : Math.ceil(shortfall / NO_DATE_MONTHS)
    const give = Math.min(want, room)
    room -= give
    byGoal.set(line.goalId, {
      goalId: line.goalId,
      name: line.name,
      amount: money(give, currency),
      wanted: money(want, currency),
      reason: give === 0 ? 'NOTHING_LEFT' : give < want ? 'WHAT_IS_LEFT' : dated !== undefined ? 'ON_TIME' : 'A_YEAR',
    })
  }

  return {
    // The order a person reads them in: the goals' own order, not the order they were filled.
    amounts: inputs.map((input) => byGoal.get(input.line.goalId) as SuggestedAmount),
    pool,
    left: money(room, currency),
  }
}

export const SUGGESTION_WORDS: Readonly<Record<SuggestionReason, string>> = {
  ON_TIME: 'what gets it there on its date',
  A_YEAR: 'a year of what is missing, since it has no date',
  WHAT_IS_LEFT: 'all that is left, which is less than it needs',
  REACHED: 'already there',
  NO_TARGET: 'no target to size it by',
  PAUSED: 'paused',
  NOTHING_LEFT: 'nothing is left after the ones before it',
}
