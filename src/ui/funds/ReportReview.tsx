
import { formatMoney, type CurrencyCode, type Money } from '@/core/money.ts'
import { storesTemplate } from '@/data/importer/documentLadder.ts'
import type { ReportRead } from '@/data/importer/fundLadder.ts'
import type { LocalDate } from '@/core/time.ts'
import type { FundReportReading, ReadDeposit } from '@/domain/model/funds.ts'
import type { AccountChange, AccountEdits, ReportReview as Review } from '@/domain/review.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { AmountField, DateField, FIGURE_FIELD } from '@/ui/documents/ReadField.tsx'
import { Look, lineOf } from '@/ui/documents/Look.tsx'
import type { DocumentSource } from '@/ui/documents/openDocumentText.ts'
import { FIELD } from '@/ui/components/fieldLook.ts'

import { DepositRows } from './DepositRows.tsx'
import { ReviewFrame } from '@/ui/documents/ReviewFrame.tsx'

/**
 * What a person is shown before a read fund report becomes a reading — the
 * payslip confirm surface's shape (D-140). A report often prints no terms of its
 * equations, so its strip has a third state, nothing here was checked, drawn as
 * plainly as the others: an unchecked reading that looked checked is D-138's
 * failure. Accepting fills `SnapshotEditor` rather than saving (D-092); every
 * figure is a field (D-205), re-run by `restateReport` on each keystroke.
 */
export function ReportReview({
  outcome,
  review,
  formats,
  currency,
  fundName,
  accountChanges,
  accountEdits,
  onAccountEdit,
  applyToFund,
  onApplyToFund,
  name,
  notice,
  source,
  onName,
  onReading,
  onUseFormat,
  onAccept,
  onDecline,
  onLeave,
  progress,
  onSkip,
  leaveLabel,
}: {
  outcome: ReportRead
  review: Review
  formats: readonly ReportRead['stored'][]
  /** The currency a figure typed into a blank field is in. */
  currency: CurrencyCode
  fundName: string
  /** What the report says about the fund that the document does not (D-152). */
  accountChanges: readonly AccountChange[]
  /** What the user typed over, keyed by field. Empty until they touch one. */
  accountEdits: AccountEdits
  onAccountEdit: (field: AccountChange['field'], value: string) => void
  applyToFund: boolean
  onApplyToFund: (apply: boolean) => void
  /** What this format will be stored as. Only asked when there is nothing stored yet. */
  name: string
  notice?: string | undefined
  /**
   * The PDF this reading came off, when it came off one (D-168) — absent for
   * pasted text, and dropped again the moment the text is edited.
   */
  source?: DocumentSource | undefined
  onName: (name: string) => void
  /** A figure typed over — the reading as it now stands, restated (D-205). */
  onReading: (reading: FundReportReading) => void
  onUseFormat: (id: string) => void
  onAccept: () => void
  onDecline: () => void
  /** Out of the flow entirely, back to the fund. Discard only drops the reading. */
  onLeave: () => void
  /** Where this document sits in a stack being read in one sitting (D-164). */
  progress?: React.ReactNode
  /**
   * Given only inside a batch: this document is not one to keep, take the next.
   * Not Discard — Discard drops the *reading* and keeps the text to read again;
   * skip drops the *document* without leaving the flow and the ones behind it.
   */
  onSkip?: (() => void) | undefined
  /** Handed to `FlowFrame`, whose prop says why it is named. */
  leaveLabel: string
}) {
  /**
   * Whether accepting also stores the template. A payslip's is stored only while
   * it reconciles; a report that printed nothing to check has no arithmetic, so
   * `failed` never stores and `unchecked` stores on the strength of this
   * button — else a model is asked about the same report every quarter.
   */
  const remembers = storesTemplate(outcome) && review.proof !== 'failed'
  const names = remembers && outcome.stored === undefined
  const accept = names
    ? 'Accept and remember this format'
    : remembers
      ? 'Accept and read reports like this one with it'
      : 'Accept'

  return (
    <ReviewFrame
      noun="report"
      outcome={outcome}
      formats={formats.filter((format) => format !== undefined)}
      onUseFormat={onUseFormat}
      source={source}
      progress={progress}
      naming={names ? { name, onName, placeholder: 'e.g. Menora annual statement' } : undefined}
      accept={accept}
      onAccept={onAccept}
      onDecline={onDecline}
      onSkip={onSkip}
      footnote={
        <>
          Accepting fills in the reading form. Nothing is saved until you save it there.
          {storesTemplate(outcome) && review.proof === 'failed' && (
            <> This report does not add up, so the reader that read it is not kept.</>
          )}
        </>
      }
      paneNote="The document, as it was read. Point at a figure and its line is marked on the page."
      leaveLabel={leaveLabel}
      onLeave={onLeave}
      lead={() => <Proof reading={outcome.reading} review={review} fundName={fundName} onReading={onReading} />}
    >
      {({ onLook, onShow }) => (
        <>
          <Figures
            reading={outcome.reading}
            review={review}
            currency={currency}
            lines={outcome.reading.lines}
            onReading={onReading}
            onLook={onLook}
            onShow={onShow}
          />

          <DepositRows
            rows={review.deposits}
            addUp={review.depositsAddUp}
            currency={currency}
            onRows={(depositRows: readonly ReadDeposit[]) =>
              onReading({ ...outcome.reading, depositRows })
            }
          />

          <AboutTheFund
            changes={accountChanges}
            edits={accountEdits}
            onEdit={onAccountEdit}
            apply={applyToFund}
            onApply={onApplyToFund}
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
 * What the report says about the fund, as opposed to the period — the one place
 * here a person edits rather than accepts. No equation runs through a fee
 * *rate*, so a figure nothing checks needs a person, not a better prompt
 * (D-152). `retargetToValue` moves the template's anchor to the line that
 * carries what was typed, so next quarter's report reads the right line unasked.
 */
function AboutTheFund({
  changes,
  edits,
  onEdit,
  apply,
  onApply,
}: {
  changes: readonly AccountChange[]
  edits: AccountEdits
  onEdit: (field: AccountChange['field'], value: string) => void
  apply: boolean
  onApply: (apply: boolean) => void
}) {
  if (changes.length === 0) return null

  return (
    <div className="rounded-lg border border-hairline px-4 py-3">
      <p className="text-label text-ink-tertiary uppercase">What this says about the fund</p>

      <ul className="mt-2 space-y-2">
        {changes.map((change) => (
          <li key={change.field} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="w-40 shrink-0 text-ink-secondary">{change.label}</span>
            {change.from !== undefined && (
              <>
                <Bidi className="text-ink-tertiary line-through">{change.from}</Bidi>
                <span className="text-ink-tertiary">→</span>
              </>
            )}
            <input
              className={`${FIELD} w-48`}
              value={edits[change.field] ?? change.to}
              onChange={(event) => onEdit(change.field, event.target.value)}
              aria-label={change.label}
              dir="auto"
            />
            {change.from === undefined && (
              <span className="text-caption text-ink-tertiary">not recorded until now</span>
            )}
          </li>
        ))}
      </ul>

      <label className="mt-3 flex items-center gap-2 text-caption text-ink-secondary">
        <input
          type="checkbox"
          checked={apply}
          onChange={(event) => onApply(event.target.checked)}
          className="accent-accent"
        />
        Update the fund with {changes.length === 1 ? 'this' : 'these'} when I accept
      </label>

      <p className="mt-1 text-caption text-ink-tertiary">
        Nothing on the report checks these, so read them against the page — the fee especially. A
        report often prints the market average beside your own rate. Correcting one here also
        teaches the format where to look, so the next report gets it right on its own.
      </p>
    </div>
  )
}

/**
 * The strip: what the report proved about itself, in three states.
 *
 * `unchecked` is drawn in the ordinary ink rather than in red — it is not a
 * failure, it is the absence of an opinion, and colouring it as a problem would
 * teach people to ignore the colour on the reports that genuinely do not add up.
 */
function Proof({
  reading,
  review,
  fundName,
  onReading,
}: {
  reading: FundReportReading
  review: Review
  fundName: string
  onReading: (reading: FundReportReading) => void
}) {
  const verdict =
    review.proof === 'proved'
      ? 'The report agrees with itself, so these figures are what it says.'
      : review.proof === 'failed'
        ? 'The report does not agree with itself. Read every figure below against the page.'
        : 'Nothing on this report checks these figures. Read them against the page — that is the only check there is.'

  return (
    <div className="rounded-lg border border-hairline bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <Bidi className="font-medium">{fundName}</Bidi>
        {/* The two dates, always drawn: the as-of date is what the reading is
            filed under, and the period start is what D-152's double-count doubt
            is about. */}
        <label className="flex items-center gap-2 text-caption text-ink-secondary">
          as of
          <DateField
            value={reading.asOfDate}
            label="The report’s date"
            className={`${FIELD} h-7`}
            onCommit={(asOfDate) => onReading(withDate(reading, 'asOfDate', asOfDate))}
          />
        </label>
        <label className="flex items-center gap-2 text-caption text-ink-secondary">
          covering from
          <DateField
            value={reading.periodStart}
            label="The start of the period"
            className={`${FIELD} h-7`}
            onCommit={(periodStart) => onReading(withDate(reading, 'periodStart', periodStart))}
          />
        </label>
        <span
          className={`ms-auto text-caption ${
            review.proof === 'proved'
              ? 'text-positive'
              : review.proof === 'failed'
                ? 'text-negative'
                : 'text-ink-tertiary'
          }`}
        >
          {review.proof === 'proved'
            ? 'checked'
            : review.proof === 'failed'
              ? 'does not add up'
              : 'nothing checked it'}
        </span>
      </div>

      <p className="mt-2 text-ink-secondary">{verdict}</p>

      <ul className="mt-3 space-y-1 text-caption">
        {review.checks.map((check) => (
          <li key={check.label} className="flex flex-wrap items-baseline gap-x-3">
            <span className="tabular-nums">
              {check.delta === undefined ? (
                <span className="text-ink-tertiary">not printed</span>
              ) : (
                <span className={check.passed ? 'text-positive' : 'text-negative'}>
                  {formatMoney(check.delta)}
                </span>
              )}
            </span>
            <span className="text-ink-tertiary">{check.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * A date set or cleared. Deleted rather than set to `undefined`, because
 * `exactOptionalPropertyTypes` keeps "the report printed no date" and "the date
 * is nothing" apart — and D-152's overlap doubt only asks its question where
 * there is a period start to ask it about.
 */
function withDate(
  reading: FundReportReading,
  key: 'asOfDate' | 'periodStart',
  value: LocalDate | undefined,
): FundReportReading {
  const next = { ...reading }
  delete next[key]
  return value === undefined ? next : { ...next, [key]: value }
}

/**
 * Every figure read, with whether an equation runs through it — each a field.
 * The eight slots are drawn whether or not the report printed them, so a fee
 * that did not read is a blank row to type; charges and adjustments are drawn
 * only where present, being rows the movements block produced, not slots.
 */
function Figures({
  reading,
  review,
  currency,
  lines,
  onReading,
  onLook,
  onShow,
}: {
  reading: FundReportReading
  review: Review
  currency: CurrencyCode
  lines: Readonly<Record<string, number>>
  onReading: (reading: FundReportReading) => void
  onLook: (line: number | undefined) => void
  onShow: () => void
}) {
  if (review.figures.length === 0) {
    return (
      <p className="text-ink-secondary">
        No figures were read from this report at all. The reader that read it is looking at the
        wrong page.
      </p>
    )
  }

  /**
   * What one field writes back to.
   *
   * A charge and an adjustment are positions in an array; everything else is a
   * named slot on the reading, and clearing one is `undefined` rather than zero
   * — a report that prints no fee is not a report that charged nothing.
   */
  const commit = (field: string, amount: Money | undefined): void => {
    const list = /^(charge|adjustment)\[(\d+)\]$/.exec(field)
    if (list?.[1] !== undefined && list[2] !== undefined) {
      const key = list[1] === 'charge' ? 'charges' : 'adjustments'
      const at = Number(list[2])
      // A cleared charge leaves the block rather than becoming zero: the row
      // exists because the movements block printed a line, and deleting the
      // figure is saying it did not.
      const next = reading[key].flatMap((entry, index) =>
        index !== at ? [entry] : amount === undefined ? [] : [amount],
      )
      onReading({ ...reading, [key]: next })
      return
    }
    const slot = { ...reading }
    delete slot[field as keyof FundReportReading as 'closingBalance']
    onReading(amount === undefined ? slot : { ...slot, [field]: amount })
  }

  return (
    <div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-hairline text-label text-ink-tertiary uppercase">
            <th className="py-2 text-start font-medium">On the report</th>
            <th className="px-3 py-2 text-end font-medium">Amount</th>
            <th className="px-3 py-2 text-start font-medium">Checked</th>
          </tr>
        </thead>
        <tbody>
          {review.figures.map((figure) => (
            <tr
              key={figure.field}
              className="border-b border-hairline"
              // D-152's finding, made checkable: an insurance cost is not a
              // management fee, and a person comparing this against the page
              // needs to find each line where the page prints it.
              onMouseEnter={() => onLook(lineOf(lines, figure.field))}
              onMouseLeave={() => onLook(undefined)}
              onFocus={() => onLook(lineOf(lines, figure.field))}
              onBlur={() => onLook(undefined)}
              onClick={onShow}
            >
              <td className="py-1">{figure.label}</td>
              <td className="px-3 py-1 text-end">
                <AmountField
                  value={figure.amount}
                  currency={currency}
                  label={figure.label}
                  className={`${FIGURE_FIELD} w-32`}
                  onCommit={(amount) => commit(figure.field, amount)}
                />
              </td>
              <td className="px-3 py-1 text-caption">
                {figure.proved ? (
                  <span className="text-positive">an equation runs through it</span>
                ) : figure.amount === undefined ? (
                  <span className="text-ink-tertiary">not read</span>
                ) : (
                  <span className="text-ink-tertiary">nothing checks it</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-2 text-caption text-ink-tertiary">
        A figure nothing checks is not a figure that is wrong — it is one the document gives no way
        to check, and the only check is you. A blank one is a figure the report was not read as
        printing: type it in and whichever equation was waiting for it runs.
      </p>
    </div>
  )
}

/** Everything worth a second look, above the button rather than under it (D-092). */
function Doubts({
  review,
  attempts,
  notice,
  lines,
  onLook,
  onShow,
}: {
  review: Review
  attempts: readonly string[]
  notice: string | undefined
  lines: Readonly<Record<string, number>>
  onLook: (line: number | undefined) => void
  onShow: () => void
}) {
  if (review.doubts.length === 0 && attempts.length === 0 && notice === undefined) return null

  return (
    <div className="rounded-lg border border-hairline px-4 py-3">
      <p className="text-label text-ink-tertiary uppercase">Worth a look before you accept</p>
      <ul className="mt-2 space-y-1.5 text-ink-secondary">
        {notice !== undefined && <li key="notice">{notice}</li>}
        {review.doubts.map((doubt) => (
          <li key={`${doubt.field}:${doubt.message}`}>
            <Look line={lineOf(lines, doubt.field)} onLook={onLook} onShow={onShow}>
              {doubt.message}
            </Look>
          </li>
        ))}
        {attempts.map((attempt) => (
          <li key={attempt} className="text-ink-tertiary">
            {attempt}
          </li>
        ))}
      </ul>
    </div>
  )
}
