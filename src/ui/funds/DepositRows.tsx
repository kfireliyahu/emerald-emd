import { toISODate } from '@/core/time.ts'
import { depositTotal } from '@/data/importer/fundReportTemplate.ts'
import type { CurrencyCode, Money } from '@/core/money.ts'
import type { ReadDeposit } from '@/domain/model/funds.ts'
import { useDates, useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Amount } from '@/ui/components/Amount.tsx'
import { FIELD } from '@/ui/components/fieldLook.ts'
import {
  AmountField,
  DateField,
  MonthField,
  WordField,
} from '@/ui/documents/ReadField.tsx'

/**
 * The deposit table a report printed, as read (D-153) — one component on the
 * confirm surface and the form, so the transcription looks the same everywhere.
 * The caption points at the salary month: the amounts add up to what was paid
 * in, but the month is checked by nothing while every later deposit check is
 * keyed on it (D-138). Only on the confirm surface is every cell a field
 * (`onRows`, D-205) — the form has no page beside it.
 */
export function DepositRows({
  rows,
  addUp,
  currency = 'ILS',
  onRows,
}: {
  rows: readonly ReadDeposit[]
  /** Whether the amounts summed to the report's own deposits figure. */
  addUp: boolean | undefined
  /** The currency a figure typed into a blank cell is in. */
  currency?: CurrencyCode
  /** Given only where the page is beside the table: the rows, as typed over. */
  onRows?: ((rows: readonly ReadDeposit[]) => void) | undefined
}) {
  const t = useT()
  const dates = useDates()
  if (rows.length === 0) return null

  /** One row's one field, set or cleared. A blank cell is not a zero. */
  const edit = (index: number, change: (row: ReadDeposit) => ReadDeposit): void => {
    onRows?.(rows.map((row, at) => (at === index ? change(row) : row)))
  }

  const setAmount = (
    index: number,
    part: 'employee' | 'employer' | 'severance',
    amount: Money | undefined,
  ): void => edit(index, (row) => ({ ...row, [part]: amount }))

  return (
    <div>
      <p className="text-label text-ink-tertiary uppercase">
        {t('wealth.depositRows.title', { count: rows.length })}
      </p>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-hairline text-label text-ink-tertiary uppercase">
              <th className="py-2 text-start font-medium">{t('wealth.depositRows.for')}</th>
              <th className="px-3 py-2 text-start font-medium">{t('wealth.depositRows.arrived')}</th>
              <th className="px-3 py-2 text-start font-medium">{t('wealth.depositRows.employer')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('wealth.depositRows.yours')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('wealth.depositRows.employers')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('wealth.depositRows.severance')}</th>
              <th className="px-3 py-2 text-end font-medium">{t('wealth.depositRows.total')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              // **Keyed by position and nothing else.** The key used to carry
              // the month and the total, which was stable while the table was
              // read-only and is a remount on every keystroke now that it is
              // not — and a remounted field refills its text from above,
              // swallowing what was being typed.
              <tr key={index} className="border-b border-hairline">
                <td className="py-1 tabular-nums">
                  {onRows === undefined ? (
                    row.salaryMonth === undefined ? (
                      <span className="text-ink-tertiary">{t('wealth.depositRows.notRead')}</span>
                    ) : (
                      dates.monthShort(row.salaryMonth)
                    )
                  ) : (
                    <MonthField
                      value={row.salaryMonth}
                      label={t('wealth.depositRows.monthOf', { n: index + 1 })}
                      className={`${FIELD} h-7`}
                      onCommit={(salaryMonth) => edit(index, (entry) => ({ ...entry, salaryMonth }))}
                    />
                  )}
                </td>
                <td className="px-3 py-1 tabular-nums text-ink-secondary">
                  {onRows === undefined ? (
                    row.depositDate === undefined ? (
                      '—'
                    ) : (
                      toISODate(row.depositDate)
                    )
                  ) : (
                    <DateField
                      value={row.depositDate}
                      label={t('wealth.depositRows.dateOf', { n: index + 1 })}
                      className={`${FIELD} h-7`}
                      onCommit={(depositDate) => edit(index, (entry) => ({ ...entry, depositDate }))}
                    />
                  )}
                </td>
                <td className="px-3 py-1">
                  {onRows === undefined ? (
                    <Bidi>{row.employerName ?? '—'}</Bidi>
                  ) : (
                    <WordField
                      value={row.employerName}
                      label={t('wealth.depositRows.employerOf', { n: index + 1 })}
                      className={`${FIELD} h-7 w-40`}
                      onCommit={(employerName) => edit(index, (entry) => ({ ...entry, employerName }))}
                    />
                  )}
                </td>
                <Cell
                  row={row}
                  part="employee"
                  currency={currency}
                  label={t('wealth.depositRows.yoursOf', { n: index + 1 })}
                  onCommit={onRows && ((amount) => setAmount(index, 'employee', amount))}
                />
                <Cell
                  row={row}
                  part="employer"
                  currency={currency}
                  label={t('wealth.depositRows.employersOf', { n: index + 1 })}
                  onCommit={onRows && ((amount) => setAmount(index, 'employer', amount))}
                />
                <Cell
                  row={row}
                  part="severance"
                  currency={currency}
                  label={t('wealth.depositRows.severanceOf', { n: index + 1 })}
                  onCommit={onRows && ((amount) => setAmount(index, 'severance', amount))}
                />
                {/* Derived and never a field: it is the row's own printed total
                    where the table has one and the three parts added up where it
                    has not, so the place to correct it is whichever part is
                    wrong. */}
                <td className="px-3 py-1 text-end">
                  <Amount value={depositTotal(row, currency)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-2 text-caption text-ink-tertiary">
        {addUp === undefined
          ? t('wealth.depositRows.unchecked')
          : addUp
            ? t('wealth.depositRows.addsUp')
            : t('wealth.depositRows.off')}{' '}
        <span className="text-ink-secondary">
          {onRows === undefined ? t('wealth.depositRows.month') : t('wealth.depositRows.monthEdit')}
        </span>
      </p>
    </div>
  )
}

/**
 * One part of a deposit: an em dash where the report did not break it down, and
 * a field where the page is beside the table.
 *
 * **A blank cell is not a zero** — the report did not break this deposit down,
 * which is not the same as an employer paying nothing (`FundDeposit`).
 */
function Cell({
  row,
  part,
  currency,
  label,
  onCommit,
}: {
  row: ReadDeposit
  part: 'employee' | 'employer' | 'severance'
  currency: CurrencyCode
  label: string
  onCommit: ((value: Money | undefined) => void) | undefined
}) {
  const value = row[part]
  if (onCommit === undefined) {
    return (
      <td className="px-3 py-1 text-end">
        {value === undefined ? (
          <span className="text-ink-tertiary">—</span>
        ) : (
          <Amount value={value} />
        )}
      </td>
    )
  }
  return (
    <td className="px-3 py-1 text-end">
      <AmountField value={value} currency={currency} label={label} onCommit={onCommit} />
    </td>
  )
}
