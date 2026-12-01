import { formatMoney } from '@/core/money.ts'
import type { TransferDecision, TransferPair } from '@/data/repositories/transferPairRepository.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'

/** One pair, with its two answers — here and in Home's waiting list (M31 U1). */
export function TransferLine({ pair, onAnswer }: { pair: TransferPair; onAnswer: (decision: TransferDecision) => void }) {
  const t = useT()
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-t border-hairline py-1.5">
      <span className="text-ink tabular-nums">{formatMoney(pair.in.amount)}</span>
      <span className="text-ink-secondary">
        <Phrase text={t('reading.transfer.fromTo')} parts={{
          from: <Bidi>{pair.out.accountName}</Bidi>,
          fromDate: <span className="text-ink-tertiary tabular-nums">{pair.out.date}</span>,
          to: <Bidi>{pair.in.accountName}</Bidi>,
          toDate: <span className="text-ink-tertiary tabular-nums">{pair.in.date}</span>,
        }} />
      </span>
      <span className="ms-auto flex gap-2">
        <Button size="sm" onClick={() => onAnswer('PAIRED')}>
          {t('reading.transfer.one')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onAnswer('NOT_PAIRED')}>
          {t('reading.transfer.not')}
        </Button>
      </span>
    </li>
  )
}
