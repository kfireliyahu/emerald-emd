/**
 * Installment grouping — the link that ties this month's slice to the purchase it
 * came from, kept so a purchase-basis view stays possible once the file is gone (D-007).
 *
 * - The key is derived, never read from the file: no provider ships a purchase id,
 *   so slices agree only on merchant, date and price.
 */

import type { Money } from '@/core/money.ts'
import { toISODate, type LocalDate } from '@/core/time.ts'

/**
 * What one slice knows about the purchase behind it. `originalDate` is the row's
 * own transaction date — a slice repeats the purchase date and varies only its
 * charge date (D-036); `originalTotal` is absent when the file states only the slice.
 */
export interface InstallmentPurchase {
  /** The merchant after `normalizeMerchant`, so a branch number cannot split a group. */
  readonly merchantNormalized: string
  readonly originalDate: LocalDate
  readonly originalTotal: Money | undefined
  /** How many payments the purchase was split into — the "12" of "3 of 12". */
  readonly paymentCount: number
}

/** Separates the fields of a key. A unit separator cannot occur in a merchant name. */
const SEPARATOR = '\u001f'

/**
 * The key every slice of one purchase shares. Date · price · merchant, so the
 * generated fields keep fixed positions whatever the merchant name holds. The price
 * is a magnitude, since sign is the importer's convention (D-004). With no stated
 * total the payment count stands in: weaker (two same-day twelve-way purchases at
 * one merchant collide), but a total multiplied from the slice is one the file never said.
 */
export function installmentGroupKey(purchase: InstallmentPurchase): string {
  const { merchantNormalized, originalDate, originalTotal, paymentCount } = purchase

  const price =
    originalTotal === undefined
      ? `x${paymentCount}`
      : `${Math.abs(originalTotal.minor)}${originalTotal.currency}`

  return [toISODate(originalDate), price, merchantNormalized].join(SEPARATOR)
}
