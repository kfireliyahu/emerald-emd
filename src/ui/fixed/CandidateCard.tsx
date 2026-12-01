import { useState } from 'react'

import { formatMoney } from '@/core/money.ts'
import { formatPercent } from '@/core/percent.ts'
import { toISODate } from '@/core/time.ts'
import { CADENCES, type Cadence, type FixedExpenseCandidate } from '@/domain/model/fixed.ts'
import { coverageBasisPoints } from '@/domain/fixedExpenses.ts'
import { useDates, useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { ValueChoice } from '@/ui/components/ChoiceField.tsx'
import { Chip } from '@/ui/components/Chip.tsx'
import { FIELD, SELECT } from '@/ui/components/fieldLook.ts'
import { AmountHistory } from '@/ui/fixed/AmountHistory.tsx'
import { readCandidateChoice, type CandidateChoice } from '@/ui/fixed/candidateChoice.ts'
import { CADENCE_LABEL } from '@/ui/fixed/labels.ts'

/**
 * One detected candidate, with the evidence that produced it — occurrences,
 * amounts, usual day and spread — since agreeing with an inference needs more
 * than a confidence badge. The amount and cadence are editable before
 * confirming, while the months the median came from are on screen.
 */
export function CandidateCard({
  candidate,
  windowMonths,
  onConfirm,
  onDismiss,
}: {
  candidate: FixedExpenseCandidate
  windowMonths: number
  /** What the person agreed to — the amount and cadence as they were left, never the median they changed. */
  onConfirm: (choice: CandidateChoice) => void
  onDismiss: () => void
}) {
  const t = useT()
  const dates = useDates()
  const [editing, setEditing] = useState(false)
  const [amountText, setAmountText] = useState(formatMoney(candidate.medianAmount, { symbol: false }))
  const [cadence, setCadence] = useState<Cadence>(candidate.suggestedCadence)

  const choice = readCandidateChoice(amountText, cadence, candidate.currency)

  const coverage = coverageBasisPoints(candidate, windowMonths)
  const first = candidate.months[0]
  const last = candidate.months.at(-1)

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-hairline px-4 py-3">
      <div className="min-w-56 flex-1">
        <Bidi className="font-medium">{candidate.merchantRaw}</Bidi>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1">
          <Chip>{t(`plan.fixed.confidence.${candidate.confidence}`)}</Chip>
          <span className="text-caption text-ink-tertiary tabular-nums">
            {candidate.occurrences === 1 ? t('plan.fixed.monthOne') : t('plan.fixed.monthsMany', { n: candidate.occurrences })}
            {coverage !== undefined && coverage < 10_000 && t('plan.fixed.ofCoverage', { percent: formatPercent(coverage, { digits: 0 }) })}
            {' · '}
            {CADENCE_LABEL[candidate.suggestedCadence].toLocaleLowerCase()}
            {candidate.amountVariability === 'VARIABLE' && t('plan.fixed.amountMoves')}
          </span>
          <span className="text-caption text-ink-tertiary tabular-nums">
            {t('plan.fixed.usuallyDay', { day: candidate.dayOfMonthHint, ordinal: ordinal(candidate.dayOfMonthHint) })}
            {candidate.dayOfMonthSpread > 0 && t('plan.fixed.spread', { n: candidate.dayOfMonthSpread })}
            {t('plan.fixed.lastSeen', { date: toISODate(candidate.lastSeen) })}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1">
        <AmountHistory months={candidate.months} />
        <span className="text-caption text-ink-tertiary tabular-nums">
          {first === undefined ? '' : dates.monthShort(first.period)}
          {last !== undefined && last !== first && <> {t('plan.forward')} {dates.monthShort(last.period)}</>}
        </span>
      </div>

      {editing ? (
        <div className="fc-view-enter flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-caption text-ink-secondary">
            {t('plan.fixed.amount')}
            <input
              className={`${FIELD} w-28 text-end tabular-nums`}
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              aria-label={t('plan.fixed.expectedAmount')}
            />
          </label>
          <ValueChoice
            className={`${SELECT} h-8`}
            value={cadence}
            choices={CADENCES.map((option) => ({ value: option, label: CADENCE_LABEL[option] }))}
            onChange={(option) => setCadence(option as Cadence)}
            aria-label={t('plan.fixed.cadence.label')}
          />
          <Button
            variant="primary"
            size="sm"
            disabled={choice === undefined}
            onClick={() => {
              if (choice !== undefined) onConfirm(choice)
            }}
          >
            {t('plan.fixed.addIt')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            {t('plan.cancel')}
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <span className="w-28 text-end text-secondary-number tabular-nums">
            {formatMoney(candidate.medianAmount)}
          </span>
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              onConfirm({ expectedAmount: candidate.medianAmount, cadence: candidate.suggestedCadence })
            }
          >
            {t('plan.fixed.trackIt')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            {t('plan.fixed.change')}
          </Button>
          {/* Dismissing is permanent until cleared, and the screen says so where
              the button is rather than in a dialog after the fact (D-053). */}
          <Button variant="ghost" size="sm" onClick={onDismiss} title={t('plan.fixed.neverSuggest')}>
            {t('plan.fixed.notABill')}
          </Button>
        </div>
      )}
    </div>
  )
}


/** `1st`, `2nd`, `3rd`, `11th`. English UI copy, so English ordinals. */
function ordinal(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return 'th'
  return { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th'
}
