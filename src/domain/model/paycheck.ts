/**
 * A payslip, its lines, and the vocabulary a line names — docs/04-data-model.md
 * ("Income") and docs/packs/ledger/f04-paycheck-tracking.md. The math is `@/domain/paycheck.ts`.
 *
 * An Israeli slip has three sides, kept distinct: employee deductions that reduce
 * net; employer contributions that never touch net but are the user's (pension's
 * employer share, severance); notional additions that inflate gross without being
 * cash (company car, meal card). Which side is decided by the type's two flags
 * and the column an amount was entered in, and by nothing else.
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'

/**
 * What a deduction is, for the figures that group by it. The flags carry the
 * arithmetic, the kind the grouping: `PENSION` and `STUDY_FUND` share both flags
 * and are still two rows.
 */
export const DEDUCTION_KINDS = [
  'TAX',
  'SOCIAL_INSURANCE',
  'HEALTH',
  'PENSION',
  'STUDY_FUND',
  'SEVERANCE',
  'LOAN_REPAYMENT',
  'UNION',
  'BENEFIT_IN_KIND',
  'OTHER_DEDUCTION',
  'ADDITION',
] as const

export type DeductionKind = (typeof DEDUCTION_KINDS)[number]

/** The kinds the effective tax rate is the sum of (docs/packs/ledger/05). */
export const TAX_KINDS: readonly DeductionKind[] = ['TAX', 'SOCIAL_INSURANCE', 'HEALTH']

export const PAYCHECK_SOURCE_KINDS = ['MANUAL', 'PDF_PARSED', 'AI_PARSED'] as const

export type PaycheckSourceKind = (typeof PAYCHECK_SOURCE_KINDS)[number]

/** One entry in the vocabulary — "Pension", "Income tax" — shipped or the user's: rows in the document (D-049). */
export interface DeductionType {
  readonly id: string
  readonly name: string
  /** What the slip prints. Present on every built-in; optional on a user's own. */
  readonly hebrewName: string | undefined
  readonly kind: DeductionKind
  /** False for the employer side and for notional items. */
  readonly reducesNet: boolean
  /** True for pension, study fund and severance: wealth, not spending. */
  readonly countsAsSaving: boolean
  /** Route a line of this type into a savings balance. */
  readonly linkedSavingGoalId: string | undefined
  /** A payroll-deducted loan reduces a debt. */
  readonly linkedDebtId: string | undefined
  /** Which fund this feeds, producing the expected contributions a fund reconciles. */
  readonly linkedFundId: string | undefined
  /** Shipped with the app. Editable, not deletable. */
  readonly isBuiltIn: boolean
  readonly sortOrder: number
}

/**
 * One deduction or addition on the slip.
 *
 * Both amounts are **magnitudes**, as the slip prints them; the direction is the
 * type's `reducesNet` (D-004's sign convention does not reach this table).
 * `employerAmount` undefined means no employer side at all, not a share of zero.
 */
export interface PaycheckLine {
  readonly id: string
  readonly paycheckId: string
  readonly deductionTypeId: string
  readonly employeeAmount: Money
  readonly employerAmount: Money | undefined
  /** The salary base a percentage applied to, when the slip prints one. */
  readonly basisAmount: Money | undefined
  readonly note: string | undefined
  readonly sortOrder: number
}

/** One payslip. `net` is entered, never derived; the difference is `reconciliationDelta`'s to show. */
export interface Paycheck {
  readonly id: string
  /** The salary month, not the month it was paid in. */
  readonly period: YearMonth
  readonly paymentDate: LocalDate
  readonly employerName: string | undefined
  readonly gross: Money
  readonly net: Money
  readonly depositedToAccountId: string | undefined
  readonly note: string | undefined
  readonly sourceKind: PaycheckSourceKind
  readonly attachmentRef: string | undefined
  /** A bonus or 13th-salary month, which averages exclude. Confirmed by the user. */
  readonly isIrregular: boolean
}

/** A paycheck with the lines that belong to it. What every figure below reads. */
export interface PaycheckWithLines {
  readonly paycheck: Paycheck
  readonly lines: readonly PaycheckLine[]
  /**
   * The figures the pack declares on a stored `paycheck`, read by the
   * repository. Absent on a draft; a figure is `undefined` when the engine
   * gives none (a line whose type the document no longer has).
   */
  readonly figures?: PaycheckFigures | undefined
}

/** A stored slip's declared figures. */
export interface PaycheckFigures {
  /** `unexplained`: `gross - deducted - net` — what the `net` identity fails by, signed. */
  readonly unexplained: Money | undefined
  /** `saved_employee`: the employee's side of the lines whose type counts as saving. */
  readonly savedEmployee: Money | undefined
  /** `employer_paid`: the employer's side of every line that has one. */
  readonly employerPaid?: Money | undefined
  /** `tax`: income tax, national insurance and health tax. */
  readonly tax?: Money | undefined
  /** `compensation`: `gross + employer_paid`. */
  readonly compensation?: Money | undefined
  /** `tax_rate`: `tax / gross`, a share; undefined when gross is zero. */
  readonly taxRate?: number | undefined
}

/* ------------------------------------------- a payslip, before it is a record */

/**
 * What executing a mapping template found on one document. The executor
 * (`src/data/importer/payslipTemplate.ts`) is data-layer; the review is domain;
 * so the types live here, since `domain/` never imports `data/`.
 */
export interface DeductionReading {
  /**
   * Which anchor produced this row — `deduction[0]` and its siblings. Carried,
   * not taken from the array index: one unresolved anchor shifts every position
   * after it onto the wrong row.
   */
  readonly field: string
  readonly line: number
  /** The label as printed, read off the document rather than copied by a model. */
  readonly label: string
  readonly employee?: Money
  readonly employer?: Money
  readonly basis?: Money
}

/**
 * Everything a template found on one slip, and whether the slip agrees. A
 * non-zero `delta` means the template cannot be trusted and routes to re-derivation.
 */
export interface PayslipReading {
  readonly gross?: Money
  readonly net?: Money
  readonly statedDeductionsTotal?: Money
  /**
   * The month the pay is for, and the day it was paid — read off the lines the
   * template names, never asked of a model (D-132). Absent when nothing
   * date-shaped is there, so the confirm surface asks instead of guessing.
   */
  readonly salaryMonth?: YearMonth
  readonly payDate?: LocalDate
  readonly deductions: readonly DeductionReading[]
  /** Which line each field was read off, by field name, so a surface can point at the page (D-168). */
  readonly lines: Readonly<Record<string, number>>
  readonly unresolved: readonly { readonly field: string; readonly reason: string }[]
  /**
   * Fields whose figure was on a line the template did not name — a boxed
   * total, its name and number on separate lines. Reported, never hidden.
   */
  readonly borrowed: readonly {
    readonly field: string
    readonly named: number
    readonly used: number
  }[]
  /** `gross − Σ employee deductions − net`. Zero is the slip agreeing with itself. */
  readonly delta?: Money
  /**
   * `Σ employee deductions − the total the slip printed`, when it printed one. A
   * second proof: `delta` can be zero with a missed line and a gross misread by
   * the same amount; this cannot.
   */
  readonly statedTotalDelta?: Money
  readonly reconciles: boolean
}
