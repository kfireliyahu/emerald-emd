/**
 * Savings — the shapes; the arithmetic is `@/domain/savings.ts`.
 *
 * - A goal has no balance: it is Σ its deposits, withdrawals negative; a stored one drifts.
 * - Liquid versus locked is a `Holding` question — the instrument, not the bank or the goal (D-175).
 * - A rate never travels without its basis: `ExpectedReturn` binds the number to its provenance.
 * - A balance says how it is known: `HoldingProvenance` is declared, never inferred (D-176).
 * - An Emergency goal is an ordinary goal aiming at a typed amount; months went to the cushion (D-360).
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate } from '@/core/time.ts'
import type { FundType } from './funds.ts'

/** What a goal is for. */
export const SAVING_GOAL_KINDS = [
  'EMERGENCY',
  'SHORT_TERM',
  'LONG_TERM',
  'RETIREMENT',
  'EARMARKED',
] as const

export type SavingGoalKind = (typeof SAVING_GOAL_KINDS)[number]

/**
 * Where money physically sits. No place is a pension or a study fund: a fund is a holding of
 * its own, in no place, so it cannot be entered and counted twice (D-389).
 */
export const HOLDING_PLACE_KINDS = ['CHECKING', 'DEPOSIT', 'INVESTMENT', 'CASH', 'OTHER'] as const

export type HoldingPlaceKind = (typeof HOLDING_PLACE_KINDS)[number]

/**
 * How a deposit came to be. `OPENING_BALANCE` (there when tracking started) and `GROWTH`
 * (what the market or bank added) are in the balance but are not saving (D-081);
 * `FROM_PAYCHECK_DEDUCTION` lets statistics subtract payslip lines they would count twice (D-077).
 */
export const DEPOSIT_SOURCE_KINDS = [
  'MANUAL',
  'FROM_TRANSACTION',
  'FROM_PAYCHECK_DEDUCTION',
  'FROM_PLAN',
  'OPENING_BALANCE',
  'GROWTH',
] as const

export type DepositSourceKind = (typeof DEPOSIT_SOURCE_KINDS)[number]

/**
 * The kinds that are not money the user set aside. Every consumer is a total that would be
 * wrong in the flattering direction without it.
 */
export const NON_CONTRIBUTION_SOURCE_KINDS: readonly DepositSourceKind[] = [
  'OPENING_BALANCE',
  'GROWTH',
]

/** Whether a rate is something the bank agreed to or something the user assumed. */
export const RETURN_BASES = ['CONTRACTUAL', 'ASSUMED'] as const

export type ReturnBasis = (typeof RETURN_BASES)[number]

/**
 * What a holding is expected to earn, and on whose authority — one field, though the schema
 * stores two nullable columns, so no caller can hold a rate without its basis. Basis points a
 * year before charges: 400 is 4% (D-003).
 */
interface ExpectedReturn {
  readonly basisPoints: number
  readonly basis: ReturnBasis
}

/** Where the money physically is — a location and nothing else; rate and liquidity are on `Holding` (D-175). */
export interface HoldingPlace {
  readonly id: string
  readonly name: string
  readonly kind: HoldingPlaceKind
  /** Bank or broker. Free text — this is not `Institution`, which is for accounts. */
  readonly institution: string | undefined
  readonly note: string | undefined
  readonly isArchived: boolean
  /** The account whose statements show this place's money, if any; a place is not an account (D-354). */
  readonly accountId?: string | undefined
}

/**
 * What form the money takes. `TRACK` is a pension or provident investment track; `SECURITY`
 * one security's position from a holdings statement; `CASH` an ordinary holding, since money
 * always lands in a holding (D-175).
 */
export const HOLDING_KINDS = ['CASH', 'DEPOSIT', 'FUND', 'TRACK', 'SECURITY', 'OTHER'] as const

export type HoldingKind = (typeof HOLDING_KINDS)[number]

/**
 * How the balance is known (D-176). `RECORDED`: Σ the movements entered, which nothing else
 * confirms. `TRANSCRIBED`: a statement says what it is. `VALUED`: positions times a price.
 */
export const HOLDING_PROVENANCES = ['RECORDED', 'TRANSCRIBED', 'VALUED'] as const

export type HoldingProvenance = (typeof HOLDING_PROVENANCES)[number]

/**
 * What the money is held in — the thing that earns a return and is or is not reachable (D-175).
 * `isLiquid` is the user's answer, never inferred from `kind`: a פק"מ maturing next week may be
 * liquid and one with six months to run is not. `lastConfirmedAt` absent means never confirmed.
 */
export interface Holding {
  readonly id: string
  readonly holdingPlaceId: string
  readonly name: string
  readonly kind: HoldingKind
  readonly provenance: HoldingProvenance
  /** When the balance was last checked against whatever would confirm it. */
  readonly lastConfirmedAt: LocalDate | undefined
  /** Money reachable this week. What an emergency fund is allowed to count. */
  readonly isLiquid: boolean
  /** Absent means "nobody has said", which projects flat rather than at a guess. */
  readonly expectedReturn: ExpectedReturn | undefined
  /** When a term ends, for the holdings that have one. */
  readonly termEndDate: LocalDate | undefined
  /** What it charges a year, in basis points. A fund's two fees are on `FundFees`. */
  readonly feeBasisPoints: number | undefined
  readonly note: string | undefined
  readonly isArchived: boolean
  /**
   * Set only on the holding that is this account's own cash, and cleared when its place's link
   * to the account goes (D-354).
   */
  readonly accountId?: string | undefined
  /** Set on a pension, study or provident fund only: a fund is a holding, counted once (D-389). */
  readonly fundType?: FundType | undefined
}

/**
 * One thing the user is saving for. **No balance**: that is Σ its deposits.
 */
export interface SavingGoal {
  readonly id: string
  readonly name: string
  /** Open-ended goals are real: "the house fund" with no number yet. */
  readonly targetAmount: Money | undefined
  readonly targetDate: LocalDate | undefined
  readonly kind: SavingGoalKind
  /** Where deposits land unless the user says otherwise. A holding (D-175). */
  readonly defaultHoldingId: string | undefined
  /** Reached or abandoned. Keeps its history; takes no new deposits. */
  readonly isClosed: boolean
  /** Order for the splitter. */
  readonly priority: number
  readonly note: string | undefined
}

/**
 * What already puts real money into a goal, so a plan must not put it there a second time.
 *
 * Three kinds, and a goal has one at most (D-357): a Money moved category whose
 * transactions become the goal's deposits (D-324), the rows that name the goal's default
 * holding — bought or sold inside an account with holdings — or the confirmed transfers
 * into and out of the bank or cash account whose own Cash the goal's money is (D-364).
 */
export interface GoalFeed {
  readonly kind: 'CATEGORY' | 'HOLDING' | 'TRANSFERS'
  /** The category's id, the holding's, or the account's. */
  readonly id: string
  /** Its name, as the screen and the tool say it. */
  readonly name: string
}

/**
 * One contribution, or — with a negative amount — one withdrawal, which must carry its reason
 * in `note` (`validateDeposit`). One deposit per source ref, so re-importing a statement updates
 * the one that exists (the unique index from `depositSourceKey`).
 */
export interface SavingDeposit {
  readonly id: string
  readonly goalId: string
  readonly date: LocalDate
  /**
   * Negative for a withdrawal, or for a loss on a `GROWTH` row. Never zero —
   * `validateDeposit` refuses one.
   */
  readonly amount: Money
  /** **Money always lands in a holding** (D-175), never in a bare place. */
  readonly holdingId: string
  readonly sourceKind: DepositSourceKind
  /** The `Transaction`, `PaycheckLine` or `Allocation` that generated it. */
  readonly sourceRefId: string | undefined
  /**
   * Ties the two legs of a move between holdings, which net to zero and are not a contribution;
   * `validateTransfer` checks that they net.
   */
  readonly transferGroupKey: string | undefined
  readonly note: string | undefined
}
