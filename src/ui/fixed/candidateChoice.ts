import { fromMajorUnits, type CurrencyCode, type Money } from '@/core/money.ts'
import { parseAmountText } from '@/data/importer/normalize.ts'
import type { Cadence } from '@/domain/model/fixed.ts'

/**
 * What the person agreed to on a candidate's card — the charge and how often —
 * as the overrides `confirmCandidate` takes, so the screen has nothing to
 * translate and nothing to drop: `onTrack` cannot be called without it, or the
 * median would be stored instead of the amount typed.
 */
export interface CandidateChoice {
  readonly expectedAmount: Money
  readonly cadence: Cadence
}

/**
 * The card's text read as a choice, or `undefined` when there is no charge in
 * it to agree to — unreadable, or nothing. The sign is dropped: the charge is a
 * size, the way the editor reads it.
 */
export function readCandidateChoice(
  amountText: string,
  cadence: Cadence,
  currency: CurrencyCode,
): CandidateChoice | undefined {
  const parsed = parseAmountText(amountText)
  if (parsed === undefined) return undefined
  const expectedAmount = fromMajorUnits(Math.abs(parsed), currency)
  return expectedAmount.minor === 0 ? undefined : { expectedAmount, cadence }
}
