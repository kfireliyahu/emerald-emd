/** A rule set's dry run, shown before it writes (M25 E4, D-273). Moved out of screens/FormatRows.tsx (M67 U9, DUP-29). */

import { type RuleSetPlan } from '@/data/repositories/formatRuleRepository.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Phrase } from '@/ui/components/Phrase.tsx'

/**
 * What applying a rule set would change, before it does (M25 E4, D-273) — the
 * same counts `apply_rules` prints on its dry run.
 */
export function ApplyRulesPlan({
  plan,
  onCancel,
  onApply,
}: {
  plan: RuleSetPlan
  onCancel: () => void
  onApply: () => void
}) {
  const t = useT()
  const rows = (count: number): string => t(countKey('formats.rows.applyRows', count), { count })
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-body">
        <Phrase
          text={t('formats.rows.applyPlan')}
          parts={{
            set: (
              <span className="font-medium">
                <Bidi>{plan.set.name}</Bidi>
              </span>
            ),
            rows: rows(plan.rows),
            target: <Bidi>{plan.target.title}</Bidi>,
            changes: rows(plan.changes.length),
            unmatched: rows(plan.unmatched),
            kept: rows(plan.kept),
          }}
        />
        {plan.ties.length > 0 && <> {t('formats.rows.applyTies', { ties: rows(plan.ties.length) })}</>}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onApply} disabled={plan.changes.length === 0}>
          {t('formats.table.apply')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('formats.table.cancel')}
        </Button>
      </div>
    </div>
  )
}
