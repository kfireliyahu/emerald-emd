
import { formatMoney, type CurrencyCode, type Money } from '@/core/money.ts'

import { storesTemplate, type SlipRead } from '@/data/importer/payslipLadder.ts'
import type {
  DeductionKind,
  DeductionReading,
  PayslipReading,
} from '@/domain/model/paycheck.ts'
import type { PayslipDocumentTemplate } from '@/domain/model/templates.ts'
import type { TypeGroup } from '@/domain/paycheckEntry.ts'
import type { PayslipReview, ReviewRow } from '@/domain/review.ts'
import { FIELD } from '@/ui/components/fieldLook.ts'
import {
  AmountField,
  DateField,
  FIGURE_FIELD,
  MonthField,
  WordField,
} from '@/ui/documents/ReadField.tsx'
import { Look, lineOf } from '@/ui/documents/Look.tsx'
import type { DocumentSource } from '@/ui/documents/openDocumentText.ts'
import { DeductionTypeSelect } from '@/ui/paychecks/DeductionTypeSelect.tsx'
import { ReviewFrame } from '@/ui/documents/ReviewFrame.tsx'

/**
 * What a person is shown before a read payslip becomes anything. The region a
 * figure sits in is the claim: the strip's gross, deductions and net are proved
 * by the slip's two equations; the table's deduction lines are not — no equation
 * on an Israeli slip runs through the employer column (D-138). One accept, with
 * the doubts above it (D-092); accepting fills the paycheck form and saves
 * nothing. Every figure is a field (D-205), and both equations re-run over what
 * was typed.
 */
export function SlipReview({
  outcome,
  review,
  groups,
  formats,
  currency,
  name,
  notice,
  source,
  onName,
  onNameRow,
  onReading,
  onUseFormat,
  onCreateType,
  onAccept,
  onDecline,
  onLeave,
  leaveLabel,
}: {
  outcome: SlipRead
  review: PayslipReview
  /** The picker's contents, the same ones the form below it offers. */
  groups: readonly TypeGroup[]
  /** Every stored format, so a wrong match is a click rather than a dead end. */
  formats: readonly PayslipDocumentTemplate[]
  /** Something about the document itself, rather than about what it says. */
  notice?: string | undefined
  /**
   * The PDF this reading came off (D-168). Absent for pasted text, and again
   * once the text is edited: the boxes describe lines that have since moved.
   */
  source?: DocumentSource | undefined
  /** What this format will be stored as. Only asked when there is nothing stored yet. */
  name: string
  onName: (name: string) => void
  /** The user saying what a row is. Kept against the format on accept (D-145). */
  onNameRow: (field: string, deductionTypeId: string) => void
  /** A figure typed over: the whole reading restated, never an overlay beside it (D-205). */
  onReading: (reading: PayslipReading) => void
  /** The currency a figure typed into a blank field is in. */
  currency: CurrencyCode
  /** The user overruling the match: read this slip with that format instead. */
  onUseFormat: (id: string) => void
  onCreateType: (name: string, kind: DeductionKind) => string | undefined
  onAccept: () => void
  onDecline: () => void
  /** Out of the flow entirely. Discard only drops the reading. */
  onLeave: () => void
  /** Handed to `FlowFrame`, whose prop says why it is named. */
  leaveLabel: string
}) {

  // Accepting stores the template only while the slip reconciles: one whose
  // figures do not add up reads the form and is dropped, and next month derives
  // again.
  const remembers = storesTemplate(outcome) && review.reconciles
  // A format chosen by hand is stored again rather than named again: it has a
  // name; what is missing is that this slip's labels find it next month.
  const names = remembers && outcome.stored === undefined
  const accept = names
    ? 'Accept and remember this format'
    : remembers
      ? 'Accept and read paychecks like this one with it'
      : 'Accept'

  return (
    <ReviewFrame
      noun="paycheck"
      outcome={outcome}
      formats={formats}
      onUseFormat={onUseFormat}
      source={source}
      naming={names ? { name, onName, placeholder: 'e.g. Software Labs' } : undefined}
      accept={accept}
      onAccept={onAccept}
      onDecline={onDecline}
      footnote={
        <>
          Accepting fills in the paycheck form. Nothing is saved until you save it there.
          {storesTemplate(outcome) && !review.reconciles && (
            <> This paycheck does not add up, so the reader that read it is not kept.</>
          )}
        </>
      }
      paneNote="The document, as it was read. Point at a figure or a row and its line is marked on the page."
      leaveLabel={leaveLabel}
      onLeave={onLeave}
      lead={({ onLook, onShow }) => (
        <Proved
          reading={outcome.reading}
          review={review}
          currency={currency}
          lines={outcome.reading.lines}
          onReading={onReading}
          onLook={onLook}
          onShow={onShow}
        />
      )}
    >
      {({ onLook, onShow }) => (
        <>
          <Rows
            reading={outcome.reading}
            rows={review.rows}
            groups={groups}
            currency={currency}
            onNameRow={onNameRow}
            onReading={onReading}
            onCreateType={onCreateType}
            onLook={onLook}
          />

          <Doubts
            review={review}
            attempts={outcome.attempts}
            notice={notice}
            lines={outcome.reading.lines}
            onLook={onLook}
            onShow={onShow}
          />
        </>
      )}
    </ReviewFrame>
  )
}

/**
 * The strip: the two equations, and the three figures they vouch for. A failed
 * equation marks no single figure — it runs over all three, so it cannot say
 * which moved. All three are drawn as fields whether or not the slip printed
 * them: a blank is "nothing was read" and the place to type it.
 */
function Proved({
  reading,
  review,
  currency,
  lines,
  onReading,
  onLook,
  onShow,
}: {
  reading: PayslipReading
  review: PayslipReview
  currency: CurrencyCode
  lines: Readonly<Record<string, number>>
  onReading: (reading: PayslipReading) => void
  onLook: (line: number | undefined) => void
  onShow: () => void
}) {
  /** One of the three, set or cleared. A blank field is not a zero. */
  const setFigure = (
    key: 'gross' | 'net' | 'statedDeductionsTotal',
    amount: Money | undefined,
  ): void => {
    const next = { ...reading }
    delete next[key]
    onReading(amount === undefined ? next : { ...next, [key]: amount })
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        {review.figures.map((figure) => (
          <Look key={figure.field} line={lineOf(lines, figure.field)} onLook={onLook} onShow={onShow}>
            <div className="text-caption text-ink-secondary">{figure.label}</div>
            {/* Never coloured: `accent` marks what you can act on and never a
                figure, and `negative` is for the gap itself, which the sentence
                below already carries. The field's own border is the affordance. */}
            <AmountField
              value={figure.amount}
              currency={currency}
              label={figure.label}
              className={`${FIGURE_FIELD} w-36 text-secondary-number ${
                figure.proved ? 'text-ink' : 'text-ink-tertiary'
              }`}
              onCommit={(amount) => setFigure(FIGURE_KEY[figure.field] ?? 'gross', amount)}
            />
          </Look>
        ))}

        <div className="ms-auto space-y-1">
          {review.checks.map((check) => (
            <div key={check.label} className="flex items-baseline gap-2 text-caption">
              <span className={check.passed ? 'text-positive' : 'text-ink-tertiary'}>
                {check.delta === undefined ? '—' : formatMoney(check.delta)}
              </span>
              <span className="text-ink-secondary">{check.label}</span>
            </div>
          ))}
        </div>
      </div>

      <p className={review.reconciles ? 'text-positive' : 'text-negative'}>
        {review.reconciles ? (
          <>
            The paycheck agrees with itself twice over, so these three figures are what it says. The
            lines below are not checked by anything — read them.
          </>
        ) : (
          <>
            The paycheck does not agree with itself, so none of these three is confirmed by it. Read
            everything below against the page, and type over whatever is wrong.
          </>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-caption text-ink-secondary">
        <label className="flex items-center gap-2">
          Salary month
          {/* Worth having even on a slip that adds up: every figure on it can be
              right and the month still be the one before, and nothing on the
              page checks it. */}
          <MonthField
            value={reading.salaryMonth}
            label="Salary month"
            className={`${FIELD} h-7`}
            onCommit={(salaryMonth) => {
              const next = { ...reading }
              delete next.salaryMonth
              onReading(salaryMonth === undefined ? next : { ...next, salaryMonth })
            }}
          />
        </label>
        <label className="flex items-center gap-2">
          Paid
          <DateField
            value={reading.payDate}
            label="Payment date"
            className={`${FIELD} h-7`}
            onCommit={(payDate) => {
              const next = { ...reading }
              delete next.payDate
              onReading(payDate === undefined ? next : { ...next, payDate })
            }}
          />
        </label>
        <span>
          Employer contributions{' '}
          {/* Derived from the column below rather than typed: it is the sum of
              the employer amounts, so the place to correct it is the row that
              is wrong. */}
          <span className="text-ink">{formatMoney(review.employerTotal)}</span>
        </span>
      </div>
    </section>
  )
}

/** Which of the reading's three headline figures a strip field writes to. */
const FIGURE_KEY: Readonly<Record<string, 'gross' | 'net' | 'statedDeductionsTotal'>> = {
  grossLine: 'gross',
  netLine: 'net',
  employeeDeductionsTotalLine: 'statedDeductionsTotal',
}

/**
 * The deductions table — the half nothing proves. No equation on an Israeli
 * slip runs through the employer column, which can lose every amount while both
 * equations pass (D-138), so each figure is a field.
 */
function Rows({
  reading,
  rows,
  groups,
  currency,
  onNameRow,
  onReading,
  onCreateType,
  onLook,
}: {
  reading: PayslipReading
  rows: readonly ReviewRow[]
  groups: readonly TypeGroup[]
  currency: CurrencyCode
  onNameRow: (field: string, deductionTypeId: string) => void
  onReading: (reading: PayslipReading) => void
  onCreateType: (name: string, kind: DeductionKind) => string | undefined
  onLook: (line: number | undefined) => void
}) {
  /** One row's one figure, set or cleared, by the anchor that produced it. */
  const editRow = (field: string, change: (row: DeductionReading) => DeductionReading): void => {
    onReading({
      ...reading,
      deductions: reading.deductions.map((entry) => (entry.field === field ? change(entry) : entry)),
    })
  }

  const setAmount = (
    field: string,
    key: 'employee' | 'employer' | 'basis',
    amount: Money | undefined,
  ): void =>
    editRow(field, (entry) => {
      const next = { ...entry }
      delete next[key]
      return amount === undefined ? next : { ...next, [key]: amount }
    })

  if (rows.length === 0) {
    return <p className="text-ink-secondary">No deduction lines were read off this paycheck.</p>
  }

  return (
    <section className="space-y-2">
      <h2 className="text-caption text-ink-secondary">
        What the paycheck lists, as read. Every figure is the document’s until you type over it; the
        names are yours, and this format keeps them.
      </h2>

      <table className="w-full">
        <thead>
          <tr className="border-b border-hairline text-caption text-ink-secondary">
            <th className="py-1 text-start font-medium">On the paycheck</th>
            <th className="py-1 text-start font-medium">Deduction type</th>
            <th className="py-1 text-end font-medium">From you</th>
            <th className="py-1 text-end font-medium">From the employer</th>
            <th className="py-1 text-end font-medium">Basis</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.field}
              className="border-b border-hairline"
              // Pointing at a row marks the line it was read off. `onFocus`
              // bubbles in React, so tabbing into the row's picker marks it
              // too — which is the whole of the keyboard equivalent.
              onMouseEnter={() => onLook(row.line)}
              onMouseLeave={() => onLook(undefined)}
              onFocus={() => onLook(row.line)}
              onBlur={() => onLook(undefined)}
            >
              <td className="py-1 pe-3">
                {/*
                  The document's font maps Hebrew shapes to Latin symbols
                  (D-144), so an unreadable label is an empty field holding the
                  row's place. What is typed names the row and never moves the
                  anchor: the format matches the document's own bytes.
                */}
                <WordField
                  value={row.labelIsReadable ? row.label : undefined}
                  label={`Row ${index + 1} on the paycheck`}
                  placeholder={row.labelIsReadable ? undefined : `Row ${index + 1}, unreadable`}
                  onCommit={(label) =>
                    editRow(row.field, (entry) => ({ ...entry, label: label ?? '' }))
                  }
                />
              </td>
              <td className="py-1 pe-3">
                {/*
                  A picker, because no arithmetic checks this column (D-138,
                  D-145). Named here, the answer is stored with the template: an
                  employer's wording for a fund never matches a deduction type by
                  name, so it would otherwise be asked every month.
                */}
                <DeductionTypeSelect
                  groups={groups}
                  value={row.deductionTypeId ?? ''}
                  onChange={(deductionTypeId) => onNameRow(row.field, deductionTypeId)}
                  onCreate={onCreateType}
                />
              </td>
              <Cell
                value={row.employee}
                currency={currency}
                label={`Row ${index + 1}, from you`}
                onCommit={(amount) => setAmount(row.field, 'employee', amount)}
              />
              <Cell
                value={row.employer}
                currency={currency}
                label={`Row ${index + 1}, from the employer`}
                onCommit={(amount) => setAmount(row.field, 'employer', amount)}
              />
              <Cell
                value={row.basis}
                currency={currency}
                label={`Row ${index + 1}, basis`}
                onCommit={(amount) => setAmount(row.field, 'basis', amount)}
              />
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-caption text-ink-tertiary">
        The basis is the salary a line’s percentages were worked out on, and it is not the gross —
        it travels into the form, where it has a column you can correct, and it is the only figure
        here that can be set against the salary your fund’s own deposit table prints.
      </p>
    </section>
  )
}

/**
 * One figure in the table, as a field. A blank cell is not a zero: the slip
 * printed a dash, and a zero would claim the employer paid nothing.
 */
function Cell({
  value,
  currency,
  label,
  onCommit,
}: {
  value: Money | undefined
  currency: CurrencyCode
  label: string
  onCommit: (value: Money | undefined) => void
}) {
  return (
    <td className="py-1 ps-3 text-end">
      <AmountField value={value} currency={currency} label={label} onCommit={onCommit} />
    </td>
  )
}

/** Everything worth a second look, above the button rather than under it. */
function Doubts({
  review,
  attempts,
  notice,
  lines,
  onLook,
  onShow,
}: {
  review: PayslipReview
  attempts: readonly string[]
  notice?: string | undefined
  lines: Readonly<Record<string, number>>
  onLook: (line: number | undefined) => void
  onShow: () => void
}) {
  if (review.doubts.length === 0 && attempts.length === 0 && notice === undefined) {
    return (
      <p className="text-ink-secondary">
        Everything on this paycheck was read, named and checked. Accept it and the form is filled in.
      </p>
    )
  }

  return (
    <section className="space-y-2">
      <h2 className="text-caption text-ink-secondary">Worth a look before you accept</h2>
      {notice !== undefined && <p className="text-ink">{notice}</p>}
      <ul className="space-y-1">
        {review.doubts.map((doubt) => (
          <li key={doubt.field} className="text-ink">
            {/* The doubts are the sentences that name a line number — "taken
                from line 34, beside the line 33 the template names" — so they
                are the first place a person wants the page. */}
            <Look line={lineOf(lines, doubt.field)} onLook={onLook} onShow={onShow}>
              {doubt.message}
            </Look>
          </li>
        ))}
      </ul>

      {attempts.length > 0 && (
        <ul className="space-y-1 pt-2">
          {attempts.map((attempt) => (
            <li key={attempt} className="text-caption text-ink-tertiary">
              {attempt}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
