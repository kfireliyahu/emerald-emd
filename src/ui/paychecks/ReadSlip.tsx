import { useMemo, useState } from 'react'

import type { CurrencyCode } from '@/core/money.ts'
import {
  readSlipByLadder,
  readSlipWithTemplate,
  type SlipRead,
} from '@/data/importer/payslipLadder.ts'
import { derivePayslipLines } from '@/data/runtime/derive.ts'
import { restateSlip } from '@/data/importer/payslipTemplate.ts'
import type {
  DeductionKind,
  DeductionType,
  PayslipReading,
} from '@/domain/model/paycheck.ts'
import type { PayslipDocumentTemplate } from '@/domain/model/templates.ts'
import type { TypeGroup } from '@/domain/paycheckEntry.ts'
import { reviewPayslip, type PayslipReview } from '@/domain/review.ts'
import { ReadStep } from '@/ui/documents/ReadStep.tsx'
import { useReadFlow } from '@/ui/documents/useReadFlow.ts'

import { SlipReview } from './SlipReview.tsx'

/**
 * Reading a payslip: pick the text up, run F17's ladder over it (`useReadFlow`,
 * which a fund report reads with too), and hand what came back to the confirm
 * surface. The last rung, the form typed by hand, is not a failure state: the
 * app is whole with the model off. What is left here is a payslip's deduction
 * rows, named.
 */
export function ReadSlip({
  templates,
  types,
  groups,
  currency,
  onCreateType,
  onAccepted,
  onCancel,
  leaveLabel,
}: {
  templates: readonly PayslipDocumentTemplate[]
  types: readonly DeductionType[]
  groups: readonly TypeGroup[]
  currency: CurrencyCode
  onCreateType: (name: string, kind: DeductionKind) => string | undefined
  onAccepted: (
    outcome: SlipRead,
    review: PayslipReview,
    name: string,
    named: ReadonlyMap<string, string>,
  ) => void
  onCancel: () => void
  /** Handed to `FlowFrame`, whose prop says why it is named. */
  leaveLabel: string
}) {
  const flow = useReadFlow<PayslipReading, SlipRead, PayslipDocumentTemplate>({
    kind: 'payslip',
    templates,
    pasted: 'the paycheck',
    working: 'Working out what this paycheck says…',
    unread: 'Nothing could read this file. Enter the paycheck by hand instead.',
    ladder: (text, provider) =>
      readSlipByLadder({
        text,
        templates,
        currency,
        // **The one place the model is reached from a screen**, and it is
        // behind a choice the user made on the settings screen. No provider,
        // no call — the ladder then goes straight to its last rung.
        derive: provider === undefined ? undefined : (document) => derivePayslipLines(provider, document),
      }),
    withTemplate: (text, template, attempts) => readSlipWithTemplate({ text, template, currency, attempts }),
    restate: (reading) => restateSlip(reading, currency),
  })
  const { outcome, name, provider } = flow

  /**
   * What the user has said this slip's deduction rows are, keyed by anchor.
   *
   * Held here rather than written as it is picked, because a naming is only
   * worth keeping alongside the template it belongs to, and the template is
   * stored on accept. Declining drops both together, which is the same bargain
   * every other field on this surface already makes.
   */
  const [named, setNamed] = useState<ReadonlyMap<string, string>>(new Map())

  /**
   * What the format already says its rows are, with anything named on this
   * screen laid over it. The stored half comes off `outcome.anchors`; the
   * deriving rung's anchors carry no naming at all, which is D-132 holding.
   */
  const resolved = useMemo(() => {
    const map = new Map<string, string>()
    if (outcome !== undefined) {
      for (const row of outcome.anchors.deductions) {
        if (row.deductionTypeId !== undefined) map.set(row.field, row.deductionTypeId)
      }
    }
    for (const [field, id] of named) map.set(field, id)
    return map
  }, [named, outcome])

  const review = useMemo(
    () =>
      outcome === undefined
        ? undefined
        : reviewPayslip(outcome.reading, types, currency, resolved),
    [currency, outcome, resolved, types],
  )

  if (outcome !== undefined && review !== undefined) {
    return (
      <SlipReview
        // Remounted when the reading is *replaced* rather than edited, which is
        // how every field refills its text.
        key={flow.generation}
        outcome={outcome}
        review={review}
        groups={groups}
        formats={templates}
        currency={currency}
        name={name}
        onName={flow.setName}
        onReading={flow.editReading}
        onUseFormat={flow.useFormat}
        onNameRow={(field, deductionTypeId) =>
          setNamed((previous) => new Map(previous).set(field, deductionTypeId))
        }
        onCreateType={onCreateType}
        notice={flow.value?.notice}
        source={flow.value?.source}
        onAccept={() => {
          flow.collect()
          onAccepted(outcome, review, name.trim(), resolved)
        }}
        onDecline={flow.decline}
        onLeave={onCancel}
        leaveLabel={leaveLabel}
      />
    )
  }

  return (
    <ReadStep
      flow={flow}
      title="Read a paycheck"
      noun="paycheck"
      leaveLabel={leaveLabel}
      onLeave={onCancel}
      intro={
        <>
          Open the paycheck PDF, or paste its text. Nothing leaves this machine
          {provider === undefined
            ? ', and no model is switched on — a paycheck this document already has a reader for is read by the app, and any other is one you enter by hand.'
            : `, and a paycheck this document already has a reader for is read without asking ${provider.model} anything.`}
        </>
      }
      byHand="Nothing was written. Enter the paycheck by hand, and next month a reader can be worked out from a paycheck that read cleanly."
    />
  )
}
