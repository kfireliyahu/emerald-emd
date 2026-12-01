/**
 * What an entry's claims say of it: the verdicts, each as a chip, and the concerns beneath them.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { type ReactNode } from 'react'
import type { Finding } from '@/domain/format/audit.ts'
import type { ColumnDeclaration } from '@/domain/format/declaration.ts'
import { weighIdentity } from '@/domain/format/balance.ts'
import { columnsNamedBy, figureIn, parseIdentity, percentText, verdictSentence, type IdentityInputs } from '@/domain/format/identity.ts'
import { type RowVerdict } from '@/domain/format/row.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { printsAsPercent } from '@/domain/format/view/ways.ts'
import { entryLabel } from '@/domain/format/view/entry.ts'
import { useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { useMark } from '@/ui/motion/useMark.ts'
import { useChanges } from '@/ui/hooks/useChanges.ts'
import { BalanceProof, verdictInk } from '@/ui/formats/Balance.tsx'

/**
 * **What the row has to add up to**, under the figures it is about (S4): each
 * check by name with its verdict, the balance it was weighed on (D-232), and
 * the sentence.
 */
export function Verdicts({
  verdicts,
  inputs,
  units,
  columns,
}: {
  verdicts: readonly RowVerdict[]
  inputs: IdentityInputs | undefined
  units: UnitTable
  columns: readonly ColumnDeclaration[]
}) {
  const t = useT()
  // M39: a claim whose verdict changed while this entry is open is marked
  // once, keyed by the claim's name (src/ui/motion/useMark.ts).
  const changes = useChanges(
    verdicts.map((each) => [each.identity.name, each.verdict.kind] as const),
  )
  return (
    <div className="flex flex-col gap-2.5" aria-label={t('formats.list.head.claims')}>
      {verdicts.map((each) => {
        const weighed = inputs === undefined ? undefined : weighIdentity(each.identity, inputs, units)
        // A check over percents alone is said in percents (D-402): the row
        // holds 55%, and the check weighs its fraction.
        const equation = parseIdentity(each.identity.expression)
        // A check over money is said in money (M33 U2): its figures are minor units.
        // One that cannot answer has no currency of its own, so it takes the
        // currency of a figure it names (M33 U7): `gross` is ₪870.00, never 87000.
        const named = 'problem' in equation ? [] : columnsNamedBy(equation)
        const figure = printsAsPercent(named, columns)
          ? percentText
          : figureIn(
              each.verdict.kind === 'UNCHECKED'
                ? named.map((name) => inputs?.currencies.get(name)).find((code) => code !== undefined)
                : each.verdict.currency,
            )
        const kind = each.verdict.kind
        const tone = kind === 'PROVED' ? 'text-positive border-positive' : kind === 'FAILED' ? 'text-negative border-negative' : 'text-ink-secondary border-hairline-strong'
        return (
          <div
            key={each.identity.name}
            className="grid grid-cols-[14px_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1"
            data-tour={`verdict-${each.identity.name}`}
          >
            <span
              className={`mt-1 h-2 w-2 rounded-full ${kind === 'PROVED' ? 'bg-positive' : kind === 'FAILED' ? 'bg-negative' : 'bg-hairline-strong'}`}
              aria-hidden
            />
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <b className="font-medium">
                <Bidi>{each.identity.name}</Bidi>
              </b>
              <VerdictChip kind={kind} tone={tone} marked={changes.get(each.identity.name)?.times} />
            </div>
            <div className="col-start-2">
              {weighed === undefined ? (
                <p className={`text-caption ${verdictInk(each.verdict)}`}>
                  {verdictSentence(each.identity, each.verdict, figure)}
                </p>
              ) : (
                <BalanceProof declaration={each.identity} verdict={each.verdict} weighed={weighed} figure={figure} />
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** A claim's verdict, as a chip — marked once when it changes (M39). */
function VerdictChip({ kind, tone, marked }: { kind: RowVerdict['verdict']['kind']; tone: string; marked: number | undefined }) {
  const t = useT()
  const mark = useMark<HTMLSpanElement>(marked, kind === 'FAILED' ? 'negative' : kind === 'PROVED' ? 'positive' : 'neutral')
  return (
    <span ref={mark} className={`inline-flex h-5 items-center border px-2 text-label font-medium ${tone}`}>
      {t(kind === 'PROVED' ? 'formats.sheet.proved' : kind === 'FAILED' ? 'formats.sheet.failed' : 'formats.sheet.unchecked')}
    </span>
  )
}

/**
 * **What looks wrong about this row**, said without being asked (D-396): a link
 * most rows fill, empty here, and the rows this one repeats. A failed check is
 * already its verdict under the figures, so it is not said twice.
 */
export function Concerns({
  findings,
  id,
  onOpen,
}: {
  findings: readonly Finding[]
  id: string
  onOpen: (id: string) => void
}) {
  const t = useT()
  const lines = findings.flatMap((finding, at): ReactNode[] => {
    switch (finding.kind) {
      case 'LINK_GAP':
        return [
          <li key={at}>
            <Phrase
              text={t(countKey('formats.entry.linkGap', finding.filled), { count: finding.filled })}
              parts={{ column: <Bidi>{entryLabel({ name: finding.column })}</Bidi>, target: <Bidi>{finding.target}</Bidi> }}
            />
          </li>,
        ]
      case 'DUPLICATE': {
        const others = finding.rows.filter((row) => row.id !== id)
        return [
          <li key={at}>
            <Phrase
              text={t('formats.entry.sameAs')}
              parts={{
                rows: others.map((row, index) => (
                  <span key={row.id}>
                    {index > 0 && ', '}
                    <button type="button" className="text-accent hover:underline" onClick={() => onOpen(row.id)}>
                      <Bidi>{row.name}</Bidi>
                    </button>
                  </span>
                )),
              }}
            />
          </li>,
        ]
      }
      default:
        return []
    }
  })
  if (lines.length === 0) return null
  return (
    <section aria-label={t('formats.audit.title')} className="fc-pop-enter flex flex-col gap-1">
      <span className="text-label text-negative uppercase">{t('formats.audit.title')}</span>
      <ul className="space-y-0.5 text-caption text-ink">{lines}</ul>
    </section>
  )
}
