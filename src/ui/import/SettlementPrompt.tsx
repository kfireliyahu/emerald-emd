import { equals, formatMoney } from '@/core/money.ts'
import type { SettlementSummary } from '@/data/repositories/cardSettlementRepository.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'

/** One card's payment for one month, with Leave out and Keep — here and in Home's waiting list (M31 U1). */
export function SettlementLine({
  group,
  onDecide,
}: {
  group: SettlementSummary
  onDecide: (decision: 'EXCLUDED' | 'KEPT') => void
}) {
  const t = useT()
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-t border-hairline py-1.5">
      <Bidi className="text-ink">{group.cardAccountName}</Bidi>
      {group.last4 !== undefined && <span className="text-ink-tertiary">···{group.last4}</span>}
      <span className="text-ink tabular-nums">{formatMoney(group.chargedTotal)}</span>
      <span className="text-ink-tertiary tabular-nums">
        {group.rows.length === 1 ? group.rows[0]?.date : t('reading.settlement.payments', { count: group.rows.length })}
      </span>

      <Corroboration group={group} />

      <span className="ms-auto flex gap-2">
        <Button size="sm" onClick={() => onDecide('EXCLUDED')}>
          {t('reading.settlement.leaveOut')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onDecide('KEPT')}>
          {t('reading.settlement.keep')}
        </Button>
      </span>
    </li>
  )
}

/**
 * What the app is actually claiming, in numbers the user can check against the
 * statement in front of them.
 *
 * A prompt that says "this looks like a card charge" and nothing else asks for
 * trust it has not earned. Saying "matches 63 transactions totalling ₪4,210.55"
 * is a claim that can be wrong in a visible way, which is the only kind worth
 * making.
 */
function Corroboration({ group }: { group: SettlementSummary }) {
  const t = useT()
  if (group.statementTotal === undefined) {
    return <span className="text-ink-tertiary">{t('reading.settlement.byNumber')}</span>
  }

  const agrees = equals(group.statementTotal, group.chargedTotal)
  return (
    <span className={agrees ? 'text-ink-secondary tabular-nums' : 'text-negative tabular-nums'}>
      {t(countKey(agrees ? 'reading.settlement.matches' : 'reading.settlement.differs', group.statementRowCount), {
        count: group.statementRowCount,
        amount: formatMoney(group.statementTotal),
      })}
      {group.billingPeriod !== undefined && <Phrase text={t('reading.settlement.period')} parts={{ period: <Bidi>{group.billingPeriod}</Bidi> }} />}
    </span>
  )
}
