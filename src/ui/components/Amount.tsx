import { formatMoney, isNegative, type Money } from '@/core/money.ts'
import { useT } from '@/i18n/current.ts'
import { useAnimatedMoney } from '@/ui/hooks/useAnimatedNumber.ts'

/**
 * A money value, right-aligned and tabular. Outflows are plain ink, not red
 * (D-017): red is for problems, and the minus sign carries the meaning. The
 * figure is isolated `dir="ltr"`, so in a Hebrew window `-₪120.00` never reads `₪120.00-`.
 */
export function Amount({ value, className }: { value: Money; className?: string | undefined }) {
  const t = useT()
  return (
    <span
      dir="ltr"
      className={`tabular-nums ${className ?? ''}`}
      // The sign is not conveyed by styling, so it needs to survive being read
      // aloud as much as being looked at.
      aria-label={isNegative(value) ? t('chrome.components.minus', { amount: formatMoney(value, { symbol: false }) }) : formatMoney(value, { symbol: false })}
    >
      {formatMoney(value)}
    </span>
  )
}

/**
 * The same amount, counting to its new value — only where the figure changes
 * while the user watches (a slider, a filter); a figure that merely appears is
 * not animated, and `useAnimatedNumber` never counts its first value. A screen
 * reader hears the settled value: the label is built from the target, not the frame.
 */
export function CountingAmount({
  value,
  className,
}: {
  value: Money
  className?: string | undefined
}) {
  const t = useT()
  const shown = useAnimatedMoney(value)
  return (
    <span
      dir="ltr"
      className={`tabular-nums ${className ?? ''}`}
      aria-label={isNegative(value) ? t('chrome.components.minus', { amount: formatMoney(value, { symbol: false }) }) : formatMoney(value, { symbol: false })}
    >
      {formatMoney(shown)}
    </span>
  )
}
