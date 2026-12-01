/**
 * The six ways a savings balance can change, shared by the screen and `record_deposits` so the
 * rule exists once (D-097, D-109).
 *
 * The sign is a mode, not a typed minus, and the mode picks the `sourceKind` too: a gain and a
 * loss are both `GROWTH`, which is not a contribution (D-081).
 */

import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import type { DepositSourceKind, SavingDeposit } from '@/domain/model/savings.ts'

export const DEPOSIT_MODES = [
  'DEPOSIT',
  'WITHDRAWAL',
  'TRANSFER',
  'OPENING',
  'GAIN',
  'LOSS',
] as const

export type DepositMode = (typeof DEPOSIT_MODES)[number]

/** The two modes that store a negative amount. */
const NEGATIVE_MODES: readonly DepositMode[] = ['WITHDRAWAL', 'LOSS']

const MODE_SOURCE: Readonly<Record<DepositMode, DepositSourceKind>> = {
  DEPOSIT: 'MANUAL',
  WITHDRAWAL: 'MANUAL',
  TRANSFER: 'MANUAL',
  OPENING: 'OPENING_BALANCE',
  GAIN: 'GROWTH',
  LOSS: 'GROWTH',
}

export function sourceKindFor(mode: DepositMode): DepositSourceKind {
  return MODE_SOURCE[mode]
}

/** A magnitude, signed by the mode. Callers hand in what the user actually said. */
export function signedAmount(
  mode: DepositMode,
  magnitudeMinor: number,
  currency: CurrencyCode,
): Money {
  const size = Math.abs(magnitudeMinor)
  return money(NEGATIVE_MODES.includes(mode) ? -size : size, currency)
}

/** Which mode a stored row is — must agree with what was saved, or editing a loss re-files it as a withdrawal. */
export function modeOf(deposit: SavingDeposit): DepositMode {
  if (deposit.sourceKind === 'OPENING_BALANCE') return 'OPENING'
  if (deposit.sourceKind === 'GROWTH') return deposit.amount.minor < 0 ? 'LOSS' : 'GAIN'
  return deposit.amount.minor < 0 ? 'WITHDRAWAL' : 'DEPOSIT'
}
