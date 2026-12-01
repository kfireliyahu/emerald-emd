/**
 * **The format screen's answer, in words** (M64 U13, D-625): how many rows, and
 * whether they are right — the claims' verdict over every row, a row counted
 * once at its worst. A filter says how many of them it holds. Moved out of
 * screens/FormatRows.tsx (M67 U18).
 */

import type { Database } from 'sql.js'
import { dashboardBlocks } from '@/data/repositories/formatViewRepository.ts'
import { type Translate } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { boardAnswerOf } from '@/ui/formats/BoardView.tsx'
import { type SheetData } from '@/ui/formats/sheetData.ts'
import { dashboardAnswer, listAnswer } from '@/ui/formats/viewAnswers.ts'

/** Which of the format's views the answer is for, and whether a filter holds it. */
export interface AnsweredView {
  readonly dashboard: boolean
  readonly board: boolean
  readonly list: boolean
  readonly filtered: boolean
}

export function sheetAnswer(t: Translate, db: Database, data: SheetData, { dashboard, board, list, filtered }: AnsweredView): string {
  const proof = data.proof
  return [
    // A board and a list answer their own question first (M64 U14, D-626):
    // where each thing stands, and what is open and what is done.
    dashboard
      ? dashboardAnswer(t, dashboardBlocks(db, data.declaration.name).length)
      : board && data.board !== undefined
      ? boardAnswerOf(t, data.board.shape, data.board.rows)
      : list && data.list !== undefined
        ? listAnswer(t, data.list)
        : filtered && data.refusal === undefined
      ? t(countKey('formats.table.matching', data.total), { count: data.total, total: data.entries })
      : data.entries === 0
        ? t('formats.table.answerNone')
        : t(countKey('formats.table.answer', data.entries), { count: data.entries }),
    // What looks wrong without being asked (D-396) is part of *are they right?*
    ...(dashboard || data.audit.findings.length === 0
      ? []
      : [t(countKey('formats.table.lookWrong', data.audit.findings.length), { count: data.audit.findings.length })]),
    ...(data.entries === 0 || board || list || dashboard
      ? []
      : proof === undefined
        ? [t('formats.table.noClaims')]
        : proof.failed > 0
        ? [t(countKey('formats.table.fails', proof.failed), { count: proof.failed })]
        : proof.unchecked > 0
          ? [t(countKey('formats.table.uncheckedSome', proof.unchecked), { count: proof.unchecked })]
          : proof.proved > 0
            ? [t('formats.table.holds')]
            : []),
  ].join(' ')
}
