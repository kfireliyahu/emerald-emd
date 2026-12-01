import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { screenWords } from '@/domain/format/row.ts'
import { useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { cellsToPutRight, type FootState } from '@/ui/formats/foot.ts'

/**
 * **What stopped the foot's rows, under the sheet** (M29 F2): each cell's
 * sentence is under the cell (M55 U5, D-545); this line counts them, says in
 * full what is about a row as a whole, and how many pasted cells fell past the
 * last column. Moved out of screens/FormatRows.tsx (M67 U18).
 */
export function FootRefusals({
  foot,
  first,
  declaration,
}: {
  readonly foot: FootState
  /** The number the foot's first row is drawn with. */
  readonly first: number
  readonly declaration: FormatDeclaration
}) {
  const t = useT()
  if (foot.refusals.length === 0 && foot.dropped === 0) return null
  return (
    <div className="fc-pop-enter shrink-0 border-t border-hairline px-6 py-2 text-caption" role="status">
      {foot.refusals.length > 0 && (
        <p className="text-negative" data-tour="refusal">
          <span className="font-medium">{t('formats.rows.nothingWritten')}</span>
          {cellsToPutRight(foot.refusals, t)}
          {foot.refusals
            .filter((each) => each.column === undefined)
            .map((each, at) => (
              <span key={at}>
                {' '}
                <Phrase
                  text={t('formats.rows.footRow')}
                  parts={{
                    row: String(first + each.row),
                    reason: <Bidi>{screenWords(each.reason, declaration)}</Bidi>,
                  }}
                />
              </span>
            ))}
        </p>
      )}
      {foot.dropped > 0 && (
        <p className="text-ink-secondary">
          {t(countKey('formats.rows.dropped', foot.dropped), { count: foot.dropped })}
        </p>
      )}
    </div>
  )
}
