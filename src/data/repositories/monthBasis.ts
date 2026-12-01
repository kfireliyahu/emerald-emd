/**
 * The day a row counts on, written once (D-607), for every figure that says what a month came to.
 * A card purchase counts in the month bought, not charged (reversing D-006 for spending): a
 * row's `transaction_date` is the purchase's day, repeated on every slice. Installment slice
 * *k* of *n* counts in the purchase month plus *k − 1*, same day or the month's last.
 */

/** `t.` for an alias, nothing for the bare table. */
const prefixOf = (alias: string): string => (alias === '' ? '' : `${alias}.`)

/** The ISO day a row counts on, for spending, income and saving alike. */
export function spentOn(alias = ''): string {
  const p = prefixOf(alias)
  const date = `${p}transaction_date`
  const later = `(COALESCE(${p}installment_sequence, 1) - 1)`
  return `(CASE WHEN COALESCE(${p}installment_sequence, 1) > 1 AND COALESCE(${p}installment_total, 1) > 1
    THEN MIN(
      date(${date}, 'start of month', '+' || ${later} || ' months', '+' || (CAST(substr(${date}, 9, 2) AS INTEGER) - 1) || ' days'),
      date(${date}, 'start of month', '+' || (${later} + 1) || ' months', '-1 day'))
    ELSE ${date} END)`
}

/** The `YYYY-MM` a row counts in: the month of `spentOn`. */
export function spentIn(alias = ''): string {
  return `substr(${spentOn(alias)}, 1, 7)`
}

/**
 * **The day money left the account** — a card row's charge date, falling back to
 * the row's own date. Not a month's figures: what reads a bill, a statement or a
 * payment reads this (a statement's months, a debt's paid slices, a recurring
 * charge's cadence), because those are about the account, not the purchase.
 */
export function chargedOn(alias = ''): string {
  const p = prefixOf(alias)
  return `COALESCE(${p}charge_date, ${p}transaction_date)`
}

/** The `YYYY-MM` of the statement a row came on: its billing period, else its charge month. */
export function billedIn(alias = ''): string {
  const p = prefixOf(alias)
  return `COALESCE(${p}billing_period, substr(${chargedOn(alias)}, 1, 7))`
}
