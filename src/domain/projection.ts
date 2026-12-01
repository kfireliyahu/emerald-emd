/**
 * Compounding a balance forward — the arithmetic behind every "what would this be
 * worth" figure.
 * - Nothing here is a forecast: assumptions are plain values with no defaults, so a
 *   screen always shows them beside the answer.
 * - Integer throughout: fees and return in basis points, balance in minor units (D-003).
 */

import { money, type Money } from '@/core/money.ts'
import { applyBasisPoints } from '@/core/percent.ts'

/**
 * What a projection needs, stated rather than assumed. The fees are plain basis
 * points, not a fund's, so a bank deposit is projected without building a pension.
 */
interface ProjectionAssumptions {
  readonly openingBalance: Money
  /** Paid in over each year, in one lump for the purposes of this arithmetic. */
  readonly annualContribution: Money
  readonly years: number
  /** The assumed return **before** fees, per year. 500 is 5%. */
  readonly grossReturnBasisPoints: number
  /** Taken off the balance every year. 50 is 0.5%. */
  readonly feeOnBalanceBasisPoints?: number | undefined
  /** Taken off each contribution before it is invested. 600 is 6%. */
  readonly feeOnContributionBasisPoints?: number | undefined
}

/**
 * A balance projected forward year by year, in minor units. Each year the
 * contribution arrives net of its fee, and the net return applies to the opening
 * balance plus half the contribution — the mid-period assumption measured returns
 * use too. A negative net return is arithmetic, not an error.
 */
export function projectBalance(assumptions: ProjectionAssumptions): Money {
  const {
    openingBalance,
    annualContribution,
    years,
    grossReturnBasisPoints,
    feeOnBalanceBasisPoints,
    feeOnContributionBasisPoints,
  } = assumptions

  const netReturn = grossReturnBasisPoints - (feeOnBalanceBasisPoints ?? 0)
  const deposited =
    annualContribution.minor -
    applyBasisPoints(annualContribution.minor, feeOnContributionBasisPoints ?? 0)

  let balance = openingBalance.minor
  for (let year = 0; year < Math.max(0, Math.trunc(years)); year += 1) {
    const growthBase = balance + Math.trunc(deposited / 2)
    balance += deposited + applyBasisPoints(growthBase, netReturn)
  }

  return money(balance, openingBalance.currency)
}
