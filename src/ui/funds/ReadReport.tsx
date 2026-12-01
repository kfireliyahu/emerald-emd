import { useMemo, useState } from 'react'

import type { CurrencyCode } from '@/core/money.ts'
import type { LocalDate } from '@/core/time.ts'
import {
  readReportByLadder,
  readReportWithTemplate,
  type ReportRead,
} from '@/data/importer/fundLadder.ts'
import { deriveFundReportLines } from '@/data/runtime/derive.ts'
import { columnRoleIds } from '@/data/repositories/columnRoleRepository.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import {
  readRateBasisPoints,
  restateReport,
  retargetToValue,
  valueOnLine,
} from '@/data/importer/fundReportTemplate.ts'
import type {
  FundAccount,
  FundReportAccountFacts,
  FundReportReading,
} from '@/domain/model/funds.ts'
import type { FundReportDocumentTemplate, FundReportTemplate } from '@/domain/model/templates.ts'
import {
  accountChanges,
  editedFacts,
  reviewFundReport,
  type AccountEdits,
} from '@/domain/review.ts'
import { Button } from '@/ui/components/Button.tsx'
import { ReadStep } from '@/ui/documents/ReadStep.tsx'
import { useReadFlow } from '@/ui/documents/useReadFlow.ts'

import { BatchProgress, BatchStack, type ReportBatch } from './reportBatch.tsx'
import { ReportReview } from './ReportReview.tsx'

/**
 * Reading a pension, hishtalmut, provident or savings report: pick the text up,
 * run F17's ladder over it, and hand what came back to the confirm surface.
 *
 * `ReadSlip` with a different noun, and deliberately so — the read and its
 * confirm surface are one flow (`useReadFlow`, `ReadStep`, `ReviewFrame`, M67
 * U7), and every hard part is shared code (`documentLadder.ts`,
 * `DocumentTextInput`, `openDocumentText.ts`), so a report gets four decisions'
 * worth of PDF handling for free: lines rebuilt from glyph positions, a page
 * split into panels, a boxed total read from the line beside its name, a font
 * that lies about its own text, and a document that states no text at all read
 * from its glyph order with its words from a local OCR pass.
 *
 * **What is not shared is the proof**, because a report often has none — see
 * `fundReportTemplate.ts` and the strip in `ReportReview` — and the stack of
 * reports read in one sitting (D-164).
 */
export function ReadReport({
  templates,
  fund,
  previousAsOf,
  currency,
  batch,
  onFiles,
  onSkip,
  onAccepted,
  onCancel,
  leaveLabel,
}: {
  templates: readonly FundReportDocumentTemplate[]
  fund: FundAccount
  /** The fund's newest reading, so an overlapping period can be named (D-152). */
  previousAsOf: LocalDate | undefined
  currency: CurrencyCode
  /**
   * The stack of reports being read in one sitting (D-164).
   *
   * Owned by the screen rather than by this component, because accepting a
   * report leaves this screen for the reading form and comes back — and a queue
   * that lived here would be thrown away every time somebody got one right.
   */
  batch: ReportBatch
  onFiles: (files: readonly File[]) => void
  /** This document is not one to read after all; take the next. */
  onSkip: () => void
  /**
   * The reading, the format's name, and what to write to the fund — `undefined`
   * when the user unticked it. The outcome carries the anchors as corrected.
   */
  onAccepted: (
    outcome: ReportRead,
    name: string,
    facts: FundReportAccountFacts | undefined,
  ) => void
  onCancel: () => void
  /**
   * Where leaving goes, named — `FlowFrame`'s rule, and it stopped being a
   * constant when onboarding gained the same flow (D-166). "Back to the list"
   * is a lie in a wizard step that has no list behind it.
   */
  leaveLabel: string
}) {
  const db = useDocumentStore((state) => state.db)
  /**
   * This document's deposit-table vocabulary, read from it rather than compiled in (D-212).
   *
   * No document means no vocabulary, and no vocabulary means the model is not
   * asked at all: an empty `enum` is not a closed list, it is a grammar nothing
   * can satisfy.
   */
  const depositRoles = useMemo(
    () => (db === undefined ? undefined : columnRoleIds(db, 'DEPOSIT')),
    [db],
  )

  const flow = useReadFlow<FundReportReading, ReportRead, FundReportDocumentTemplate>({
    kind: 'report',
    templates,
    pasted: 'the report',
    working: 'Working out what this report says…',
    unread: 'Nothing could read this file. Enter the reading by hand instead.',
    ladder: (text, provider) =>
      readReportByLadder({
        text,
        templates,
        currency,
        // The one place the model is reached from this screen, and it is
        // behind a choice made on the settings screen. No provider, no call.
        derive:
          provider === undefined || depositRoles === undefined
            ? undefined
            : (document) => deriveFundReportLines(provider, document, depositRoles),
      }),
    withTemplate: (text, template, attempts) => readReportWithTemplate({ text, template, currency, attempts }),
    restate: (reading) => restateReport(reading, currency),
  })
  const { outcome, text, name, provider, working } = flow

  /**
   * Whether accepting also updates the fund with what the report says about it.
   *
   * On by default and shown line by line: the report is the fund's own statement
   * of its fees, and a person who read the list and pressed accept has said so.
   */
  const [applyToFund, setApplyToFund] = useState(true)

  /**
   * What the user typed over in the fund panel, and the anchors that follow
   * from it.
   *
   * A correction is applied twice: to the value written to the fund, and — where
   * the typed value is on the page — to the template's anchor, so the next
   * report of this format reads the right line by itself (D-152).
   */
  const [accountEdits, setAccountEdits] = useState<AccountEdits>({})

  const accepted = (): { readonly facts: FundReportAccountFacts; readonly anchors: FundReportTemplate } | undefined => {
    if (outcome === undefined) return undefined
    const facts = editedFacts(outcome.reading.account, accountEdits)
    let anchors = outcome.anchors

    if (accountEdits.feeOnDepositBasisPoints !== undefined) {
      const wanted = facts.feeOnDepositBasisPoints
      anchors = retargetToValue(anchors, 'feeRateOnDepositLine', text, (line) =>
        wanted !== undefined && readRateBasisPoints(line) === wanted,
      )
    }
    if (accountEdits.feeOnAccumulationBasisPoints !== undefined) {
      const wanted = facts.feeOnAccumulationBasisPoints
      anchors = retargetToValue(anchors, 'feeRateOnAccumulationLine', text, (line) =>
        wanted !== undefined && readRateBasisPoints(line) === wanted,
      )
    }
    if (accountEdits.employerName !== undefined) {
      anchors = retargetToValue(anchors, 'employerNameLine', text, (line) =>
        valueOnLine(line) === facts.employerName,
      )
    }
    if (accountEdits.investmentTrack !== undefined) {
      anchors = retargetToValue(anchors, 'investmentTrackLine', text, (line) =>
        valueOnLine(line) === facts.investmentTrack,
      )
    }

    return { facts, anchors }
  }

  const review = useMemo(
    () => (outcome === undefined ? undefined : reviewFundReport(outcome.reading, previousAsOf)),
    [outcome, previousAsOf],
  )

  const changes = useMemo(
    () => (outcome === undefined ? [] : accountChanges(outcome.reading.account, fund)),
    [fund, outcome],
  )

  if (outcome !== undefined && review !== undefined) {
    return (
      <ReportReview
        // Remounted when the reading is *replaced* rather than edited, which is
        // how every field refills its text (M16 U11).
        key={flow.generation}
        outcome={outcome}
        review={review}
        formats={templates}
        currency={currency}
        fundName={fund.name}
        accountChanges={changes}
        accountEdits={accountEdits}
        onAccountEdit={(field, value) =>
          setAccountEdits((current) => ({ ...current, [field]: value }))
        }
        applyToFund={applyToFund}
        onApplyToFund={setApplyToFund}
        name={name}
        notice={flow.value?.notice}
        source={flow.value?.source}
        onReading={flow.editReading}
        onName={flow.setName}
        onUseFormat={flow.useFormat}
        onAccept={() => {
          flow.collect()
          const edited = accepted()
          onAccepted(
            edited === undefined ? outcome : { ...outcome, anchors: edited.anchors },
            name.trim(),
            applyToFund && changes.length > 0 ? (edited?.facts ?? {}) : undefined,
          )
        }}
        // Leaving is the other verb, and the one the review had no control for
        // at all until D-163.
        onDecline={flow.decline}
        onLeave={onCancel}
        leaveLabel={leaveLabel}
        progress={<BatchProgress batch={batch} />}
        {...(batch.opening === undefined ? {} : { onSkip })}
      />
    )
  }

  return (
    <ReadStep
      flow={flow}
      title="Read a report"
      noun="report"
      leaveLabel={leaveLabel}
      onLeave={onCancel}
      actions={
        <>
          <BatchProgress batch={batch} />
          {batch.opening !== undefined && !working && (
            <Button variant="ghost" size="sm" onClick={onSkip}>
              Skip this one
            </Button>
          )}
        </>
      }
      onFiles={onFiles}
      openNow={batch.opening}
      intro={
        <>
          Open the fund’s PDF reports — as many at once as you have, and they are read one
          after another. Or paste one report’s text. Nothing leaves this machine
          {provider === undefined
            ? ', and no model is switched on — a report this document already has a reader for is read by the app, and any other is one you type in.'
            : `, and a report this document already has a reader for is read without asking ${provider.model} anything.`}
        </>
      }
      byHand="Nothing was written. Type the reading in by hand, and next time a reader can be worked out from a report that read cleanly."
    >
      {/* What is left in the stack, named. Under the input rather than beside
          it, because on the first document of a batch the input is what the
          eye needs and on the sixth this is. */}
      <div className="mt-6">
        <BatchStack batch={batch} />
      </div>
    </ReadStep>
  )
}
