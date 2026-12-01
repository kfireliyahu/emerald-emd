/**
 * A payslip while it is being typed — the entry flow, as pure functions.
 *
 * - `draftEntry` turns the draft into the real record, so `validatePaycheck` and
 *   `reconciliationDelta` are the only opinions, on the same object the editor saves.
 * - Amounts arrive already parsed: the screen holds the typed text, this the `Money`.
 */

import { newId } from '@/core/id.ts'
import { abs, subtract, zero, type CurrencyCode, type Money } from '@/core/money.ts'
import { addMonths, compareYearMonths, yearMonthOf, type LocalDate, type YearMonth } from '@/core/time.ts'
import type {
  DeductionKind,
  DeductionType,
  Paycheck,
  PaycheckWithLines,
} from '@/domain/model/paycheck.ts'
import { reconciliationDelta, validatePaycheck, type PaycheckProblem } from '@/domain/paycheck.ts'
import type { PayslipReview } from '@/domain/review.ts'

/**
 * One line of the form. `key` is its identity while edited, so deleting a row
 * does not re-label the rows under it. `employer` undefined is no employer side
 * at all, not an employer side of nothing — as the stored column has it.
 */
export interface DraftLine {
  readonly key: string
  readonly deductionTypeId: string
  readonly employee: Money
  readonly employer: Money | undefined
  /**
   * The salary base the line's percentages were computed on, where the slip
   * prints one — **not the gross** (D-169). A column in the form, so it is
   * visible and correctable (D-138); the one figure that can be set against a
   * fund's own deposit table.
   */
  readonly basis: Money | undefined
  readonly note: string
}

export interface PaycheckDraft {
  readonly period: YearMonth
  readonly paymentDate: LocalDate
  readonly employerName: string
  readonly gross: Money
  readonly net: Money
  readonly note: string
  readonly isIrregular: boolean
  readonly lines: readonly DraftLine[]
}

/**
 * A new slip, for last month — salaries are paid in arrears, so on 9 July the
 * slip in hand is June's — paid today. If last month already has a slip, the
 * month after the newest slip instead (D-634).
 */
export function blankDraft(
  today: LocalDate,
  currency: CurrencyCode,
  taken: readonly YearMonth[] = [],
): PaycheckDraft {
  return {
    period: openingPeriod(today, taken),
    paymentDate: today,
    employerName: '',
    gross: zero(currency),
    net: zero(currency),
    note: '',
    isIrregular: false,
    lines: [],
  }
}

/** The month a new slip opens on: last month, or the month after the newest slip when last month has one. */
function openingPeriod(today: LocalDate, taken: readonly YearMonth[]): YearMonth {
  const last = addMonths(yearMonthOf(today), -1)
  if (!taken.some((period) => compareYearMonths(period, last) === 0)) return last
  const newest = taken.reduce((latest, period) => (compareYearMonths(period, latest) > 0 ? period : latest), last)
  return addMonths(newest, 1)
}

export function blankLine(currency: CurrencyCode, deductionTypeId = ''): DraftLine {
  return {
    key: newId(),
    deductionTypeId,
    employee: zero(currency),
    employer: undefined,
    basis: undefined,
    note: '',
  }
}

/** A saved slip, opened for editing. */
export function draftFrom(entry: PaycheckWithLines): PaycheckDraft {
  const { paycheck } = entry
  return {
    period: paycheck.period,
    paymentDate: paycheck.paymentDate,
    employerName: paycheck.employerName ?? '',
    gross: paycheck.gross,
    net: paycheck.net,
    note: paycheck.note ?? '',
    isIrregular: paycheck.isIrregular,
    lines: entry.lines.map((line) => ({
      key: line.id,
      deductionTypeId: line.deductionTypeId,
      employee: line.employeeAmount,
      employer: line.employerAmount,
      basis: line.basisAmount,
      note: line.note ?? '',
    })),
  }
}

/**
 * Copy from last month: every line with its amounts. Not the month (it steps
 * forward), the payment date (today), the irregular flag (a bonus month is no
 * template) or the note (a fact about last month).
 */
export function copiedFrom(previous: PaycheckWithLines, today: LocalDate): PaycheckDraft {
  const copied = draftFrom(previous)
  return {
    ...copied,
    period: addMonths(previous.paycheck.period, 1),
    paymentDate: today,
    note: '',
    isIrregular: false,
    // New keys: reusing the saved ids would make two records claim one.
    lines: copied.lines.map((line) => ({ ...line, key: newId() })),
  }
}

/**
 * A read payslip as a form to check over. **It fills the form; it saves
 * nothing** — the person's save in the editor is the only write.
 *
 * A row the review could not name arrives with no type, so `LINE_WITHOUT_TYPE`
 * blocks the save until a person names it (D-132). Basis amounts are carried (D-169).
 */
export function draftFromSlip(
  review: PayslipReview,
  currency: CurrencyCode,
  today: LocalDate,
): PaycheckDraft {
  const amountOf = (field: string): Money =>
    review.figures.find((figure) => figure.field === field)?.amount ?? zero(currency)

  return {
    // A month nothing read is the month a blank form would have offered.
    period: review.salaryMonth ?? addMonths(yearMonthOf(today), -1),
    paymentDate: review.payDate ?? today,
    // No template field holds the employer name; the user types it.
    employerName: '',
    gross: amountOf('grossLine'),
    net: amountOf('netLine'),
    note: '',
    isIrregular: false,
    lines: review.rows.map((row) => ({
      key: newId(),
      deductionTypeId: row.deductionTypeId ?? '',
      // A dash in the employee column is an employer-only line — severance, on
      // every real slip — and zero is how the form already holds one.
      employee: row.employee ?? zero(currency),
      employer: row.employer,
      basis: row.basis,
      // The slip's own words, for a row the review could not name — unless they
      // are unreadable, which would carry nonsense into the record (D-144).
      note: row.deductionTypeId === undefined && row.labelIsReadable ? row.label : '',
    })),
  }
}

/**
 * The draft as the record it will become, so every figure in `paycheck.ts` can
 * be asked about it while it is typed. The ids are placeholders. Lines with no
 * type stay in, so an unfilled row does not change the delta by vanishing.
 */
export function draftEntry(draft: PaycheckDraft, id = 'draft'): PaycheckWithLines {
  const paycheck: Paycheck = {
    id,
    period: draft.period,
    paymentDate: draft.paymentDate,
    employerName: draft.employerName.trim() === '' ? undefined : draft.employerName.trim(),
    gross: draft.gross,
    net: draft.net,
    depositedToAccountId: undefined,
    note: draft.note.trim() === '' ? undefined : draft.note.trim(),
    sourceKind: 'MANUAL',
    attachmentRef: undefined,
    isIrregular: draft.isIrregular,
  }

  return {
    paycheck,
    lines: draft.lines.map((line, position) => ({
      id: line.key,
      paycheckId: id,
      deductionTypeId: line.deductionTypeId,
      employeeAmount: line.employee,
      employerAmount: line.employer,
      basisAmount: line.basis,
      note: line.note.trim() === '' ? undefined : line.note.trim(),
      sortOrder: position * 10,
    })),
  }
}

type DraftProblem = PaycheckProblem | 'LINE_WITHOUT_TYPE'

/**
 * What stops this draft being saved: `validatePaycheck`, plus a line with no
 * deduction type. Never a non-zero reconciliation delta — that is information.
 */
export function draftProblems(draft: PaycheckDraft): readonly DraftProblem[] {
  const problems: DraftProblem[] = [...validatePaycheck(draftEntry(draft))]
  if (draft.lines.some((line) => line.deductionTypeId === '')) problems.push('LINE_WITHOUT_TYPE')
  return problems
}

/**
 * The one-tap fix beside the reconciliation strip: whatever is unaccounted for,
 * as a single line of the type given, as a magnitude (D-048). A negative delta
 * has nothing to offer — another deduction moves it further from zero — so the
 * draft comes back untouched.
 */
export function withDifferenceAsLine(
  draft: PaycheckDraft,
  deductionTypeId: string,
  types: readonly DeductionType[],
): PaycheckDraft {
  const delta = reconciliationDelta(draftEntry(draft), types)
  if (delta.minor <= 0) return draft

  return {
    ...draft,
    lines: [...draft.lines, { ...blankLine(delta.currency, deductionTypeId), employee: abs(delta) }],
  }
}

/** How far the itemization is from the net — the same call the paycheck detail makes. */
export function draftDelta(draft: PaycheckDraft, types: readonly DeductionType[]): Money {
  return reconciliationDelta(draftEntry(draft), types)
}

/** What is left of the slip's own arithmetic: `gross − net`, the difference to be explained. */
export function grossToNet(draft: PaycheckDraft): Money {
  return subtract(draft.gross, draft.net)
}

/** The types the user actually uses, ordered by the newest slip each appears on. */
export function recentTypeIds(
  entries: readonly PaycheckWithLines[],
  limit = 12,
): readonly string[] {
  const newestFirst = [...entries].sort(
    (a, b) =>
      b.paycheck.period.year - a.paycheck.period.year ||
      b.paycheck.period.month - a.paycheck.period.month,
  )

  const seen: string[] = []
  for (const entry of newestFirst) {
    for (const line of entry.lines) {
      if (!seen.includes(line.deductionTypeId)) seen.push(line.deductionTypeId)
    }
    if (seen.length >= limit) break
  }

  return seen.slice(0, limit)
}

export interface TypeGroup {
  readonly label: string
  readonly types: readonly DeductionType[]
}

/** How the picker names each kind. English UI copy over Hebrew payroll terms. */
export const KIND_LABEL: Readonly<Record<DeductionKind, string>> = {
  TAX: 'Tax',
  SOCIAL_INSURANCE: 'National insurance',
  HEALTH: 'Health',
  PENSION: 'Pension',
  STUDY_FUND: 'Study fund',
  SEVERANCE: 'Severance',
  LOAN_REPAYMENT: 'Loan repayment',
  UNION: 'Union',
  BENEFIT_IN_KIND: 'Benefit in kind',
  OTHER_DEDUCTION: 'Other deduction',
  ADDITION: 'Addition',
}

/** The picker's contents: recents first, then everything else grouped by kind, never repeating a recent. */
export function pickerGroups(
  types: readonly DeductionType[],
  recentIds: readonly string[],
): readonly TypeGroup[] {
  const byId = new Map(types.map((type) => [type.id, type]))
  const recents: DeductionType[] = []
  for (const id of recentIds) {
    const type = byId.get(id)
    if (type !== undefined) recents.push(type)
  }

  // Insertion-ordered: kinds follow the vocabulary's order, not the enum's.
  const byKind = new Map<DeductionKind, DeductionType[]>()
  for (const type of types) {
    if (recentIds.includes(type.id)) continue
    const existing = byKind.get(type.kind)
    if (existing === undefined) byKind.set(type.kind, [type])
    else existing.push(type)
  }

  const groups: TypeGroup[] = [...byKind].map(([kind, members]) => ({
    label: KIND_LABEL[kind],
    types: members,
  }))

  return recents.length === 0 ? groups : [{ label: 'Recently used', types: recents }, ...groups]
}

/**
 * What a new type of a given kind starts as, so adding one mid-slip asks
 * nothing: employer-side and notional items do not reduce net, and the three
 * wealth kinds count as saving.
 */
export function defaultFlags(kind: DeductionKind): {
  readonly reducesNet: boolean
  readonly countsAsSaving: boolean
} {
  switch (kind) {
    case 'PENSION':
    case 'STUDY_FUND':
      return { reducesNet: true, countsAsSaving: true }
    case 'SEVERANCE':
      // Employer-side money that accrues to the user without ever touching net.
      return { reducesNet: false, countsAsSaving: true }
    case 'BENEFIT_IN_KIND':
    case 'ADDITION':
      // Notional: inflates gross for tax without being cash.
      return { reducesNet: false, countsAsSaving: false }
    default:
      return { reducesNet: true, countsAsSaving: false }
  }
}

/** Whether a type's two flags are still what its kind guesses: nobody has said otherwise. */
export function flagsAsGuessed(type: Pick<DeductionType, 'kind' | 'reducesNet' | 'countsAsSaving'>): boolean {
  const guess = defaultFlags(type.kind)
  return guess.reducesNet === type.reducesNet && guess.countsAsSaving === type.countsAsSaving
}

/** The two flags in words — the *Counts as* answer the deduction types screen shows and `set_deduction_types` takes. */
export function countsAsWords(type: Pick<DeductionType, 'reducesNet' | 'countsAsSaving'>): string {
  if (type.reducesNet && type.countsAsSaving) return 'Out of net, saving'
  if (type.reducesNet) return 'Out of net'
  if (type.countsAsSaving) return 'Saving, not out of net'
  return 'Not cash'
}

/** A kind change carries the flags with it only while they were the old kind's guess; hand-set flags stay. */
export function kindChange(
  type: Pick<DeductionType, 'kind' | 'reducesNet' | 'countsAsSaving'>,
  kind: DeductionKind,
): { readonly kind: DeductionKind; readonly reducesNet?: boolean; readonly countsAsSaving?: boolean } {
  return flagsAsGuessed(type) ? { kind, ...defaultFlags(kind) } : { kind }
}

/** The fund types a saving line of each kind lands in. */
const FUNDS_FOR: Partial<Record<DeductionKind, readonly string[]>> = {
  PENSION: ['PENSION', 'MANAGERS_INSURANCE'],
  SEVERANCE: ['PENSION', 'MANAGERS_INSURANCE'],
  STUDY_FUND: ['STUDY_FUND'],
}

/**
 * What an unlinked line most likely pays into, to confirm rather than ask: the
 * one open fund its kind lands in, or the one open payroll loan. Two
 * candidates, or none, is no guess — picking would be choosing quietly.
 */
export function guessDestination(
  type: Pick<DeductionType, 'kind' | 'countsAsSaving'>,
  funds: readonly { readonly id: string; readonly fundType: string; readonly isArchived: boolean }[],
  debts: readonly { readonly id: string; readonly kind: string; readonly isClosed: boolean }[],
): { readonly kind: 'fund' | 'debt'; readonly id: string } | undefined {
  if (type.kind === 'LOAN_REPAYMENT') {
    const open = debts.filter((debt) => !debt.isClosed && debt.kind === 'PAYROLL_LOAN')
    return open.length === 1 && open[0] !== undefined ? { kind: 'debt', id: open[0].id } : undefined
  }
  const types = FUNDS_FOR[type.kind]
  if (!type.countsAsSaving || types === undefined) return undefined
  const open = funds.filter((fund) => !fund.isArchived && types.includes(fund.fundType))
  return open.length === 1 && open[0] !== undefined ? { kind: 'fund', id: open[0].id } : undefined
}
