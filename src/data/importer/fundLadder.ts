/**
 * The reading ladder for a fund report — what a report is: how a model's line numbers become
 * anchors, how a template executes, what counts as proof. `verifies` accepts `unchecked`: a
 * stored template whose reading cannot be checked is still used, rather than re-deriving every
 * quarter for a report just as uncheckable; the surface says so instead (D-138).
 */

import type { CurrencyCode } from '@/core/money.ts'
import type { FundReportReading } from '@/domain/model/funds.ts'
import type { FundReportLines } from '@/domain/modelTasks.ts'
import {
  anchorsOf,
  type FundReportDocumentTemplate,
  type FundReportTemplate,
} from '@/domain/model/templates.ts'

import {
  readByLadder,
  readWithTemplate,
  type Derive,
  type LadderOutcome,
  type LadderRead,
  type LadderShape,
} from './documentLadder.ts'
import { readAnchoredFundReport, readFundReport } from './fundReportTemplate.ts'
import { anchorFundReport } from './labelTemplate.ts'

export type ReportRead = LadderRead<FundReportTemplate, FundReportReading, FundReportDocumentTemplate>
type ReportOutcome = LadderOutcome<
  FundReportTemplate,
  FundReportReading,
  FundReportDocumentTemplate
>

/** What a deriving rung has to provide. A model, the plugin, or a seed. */
type DeriveFundReport = Derive<FundReportLines>

function reportShape(
  currency: CurrencyCode,
): LadderShape<FundReportLines, FundReportTemplate, FundReportReading> {
  return {
    noun: 'report',
    anchor: (lines, text) => anchorFundReport(lines, text),
    execute: (anchors, text) => readAnchoredFundReport(anchors, text, currency),
    executeLines: (lines, text) => readFundReport(lines, text, currency),
    // A reading nothing could check is not a reading that failed. See above.
    verifies: (reading) => reading.proof !== 'failed',
    isEmpty: (anchors) => anchorsOf(anchors).length === 0,
  }
}

export async function readReportByLadder(options: {
  readonly text: string
  readonly templates: readonly FundReportDocumentTemplate[]
  readonly derive?: DeriveFundReport | undefined
  readonly currency?: CurrencyCode
}): Promise<ReportOutcome> {
  const { text, templates, derive, currency = 'ILS' } = options
  return readByLadder({ shape: reportShape(currency), text, templates, derive })
}

/** The user naming the format instead of letting the match choose one (D-148). */
export function readReportWithTemplate(options: {
  readonly text: string
  readonly template: FundReportDocumentTemplate
  readonly currency?: CurrencyCode
  readonly attempts?: readonly string[]
}): ReportRead {
  const { text, template, currency = 'ILS', attempts } = options
  return readWithTemplate({
    shape: reportShape(currency),
    text,
    template,
    ...(attempts === undefined ? {} : { attempts }),
  })
}
