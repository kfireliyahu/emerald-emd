import { formatMoney } from '@/core/money.ts'
import { useDates } from '@/i18n/current.ts'
import type { CandidateMonth } from '@/domain/model/fixed.ts'

const WIDTH = 180
const HEIGHT = 28
const PADDING = 3

/**
 * A candidate's month-by-month amounts, as bars: separate bills, not a quantity
 * moving through time, and a bimonthly bill's empty months would draw a slope
 * that claims nothing. Scaled from zero, so a 2% wobble does not fill the height.
 */
export function AmountHistory({ months }: { months: readonly CandidateMonth[] }) {
  const dates = useDates()
  if (months.length === 0) return null

  const top = Math.max(...months.map((month) => month.amount.minor), 1)
  const slot = (WIDTH - PADDING * 2) / months.length
  // A hairline of a bar for a month that is genuinely tiny beside its neighbours,
  // rather than nothing at all — absent and nearly-zero are different facts.
  const barWidth = Math.max(2, slot - 3)

  return (
    <svg
      direction="ltr"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-7 w-45 shrink-0"
      role="img"
      aria-label={months
        .map((month) => `${dates.monthShort(month.period)} ${formatMoney(month.amount)}`)
        .join(', ')}
    >
      {months.map((month, index) => {
        const usable = HEIGHT - PADDING * 2
        const height = Math.max(1, (month.amount.minor / top) * usable)
        return (
          <rect
            key={`${month.period.year}-${month.period.month}`}
            x={PADDING + index * slot + (slot - barWidth) / 2}
            y={HEIGHT - PADDING - height}
            width={barWidth}
            height={height}
            rx={1}
            fill="var(--color-ink-tertiary)"
          />
        )
      })}
    </svg>
  )
}
