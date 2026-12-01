/**
 * What a stored mapping template is, for the documents that have no header row
 * (docs/mapping-templates.md). `src/data/importer/labelTemplate.ts` builds and
 * resolves one; `documentTemplateRepository.ts` stores it.
 *
 * - A model produces a template, never a value (D-132); nothing here holds a figure.
 * - A field is anchored to the words on its line, not the line number (D-137):
 *   labels belong to the format, so the template survives next month's slip.
 */

import type { ColumnRoleId } from './columnRoles.ts'

export const TEMPLATE_KINDS = ['PAYSLIP', 'FUND_REPORT'] as const

export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

/**
 * What produced a template. The three deriving sources emit the same artifact,
 * told apart only for the confirm surface; `MANUAL` is the user pointing at the
 * fields, the one that always terminates.
 */
export const DERIVED_BY = ['LOCAL_MODEL', 'PLUGIN', 'SEED', 'MANUAL'] as const

export type DerivedBy = (typeof DERIVED_BY)[number]

/**
 * One field, pinned to the words that introduce it. `occurrence` counts lines
 * with that label from zero: a slip prints `מס הכנסה` in its deductions and again
 * under year-to-date, and without it the template would read the cumulative figure.
 */
export interface FieldAnchor {
  readonly field: string
  /** The normalized label. `labelOf` in `labelTemplate.ts` is what produced it. */
  readonly label: string
  readonly occurrence: number
  /** The line it sat on when derived: a hint for the confirm surface, never how the field is found again. */
  readonly derivedLine: number
}

/**
 * A deduction row: an anchor plus what its columns are. No deriver ever says
 * what kind of deduction it is (D-132).
 *
 * `deductionTypeId` is the user's naming, remembered against the format (D-145),
 * since an employer's wording like `פנסיה אלפא מקיפה` matches no type name. Set
 * only by a human action, through `nameDeductionRows`; a deleted type is asked again.
 */
export interface DeductionAnchor extends FieldAnchor {
  readonly hasEmployerColumn: boolean
  readonly hasBasisColumn: boolean
  readonly deductionTypeId?: string
}

/**
 * The columns a fund report's deposit table can have, as roles — a closed list
 * (D-114). Roles are positional, so `ignore` names a column that does not matter.
 */
export const DEPOSIT_COLUMN_ROLES = [
  'employerName',
  'depositDate',
  'salaryMonth',
  'salary',
  'employee',
  'employer',
  'severance',
  'total',
  'ignore',
] as const

export type DepositColumnRole = (typeof DEPOSIT_COLUMN_ROLES)[number]

export interface DepositColumn {
  /** Counting from zero, in the order the row's cells read. */
  readonly index: number
  /**
   * A role from **this document's** deposit-table vocabulary (D-213), which may
   * hold one a person added (D-208). Ask `isDepositRole` first; an added role is
   * named, not stored (D-211).
   */
  readonly role: ColumnRoleId
}

/**
 * The deposit table: **one anchor and an order** (D-153). Its rows carry no labels
 * and change every quarter, so the stable parts are stored — the heading line and
 * the column order — and the rows are found below the heading by shape, every time.
 */
export interface DepositTableAnchor {
  readonly header: FieldAnchor
  readonly columns: readonly DepositColumn[]
}

/**
 * The field name the deposit table answers to, for pinning and for a correction.
 * Not a member of `fields`, and never resolves to a figure.
 */
export const DEPOSIT_TABLE_FIELD = 'depositTable'

/**
 * A payslip's field map. `fields` are the single figures — gross, net, the
 * stated deductions total, the dates; `deductions` are the rows of the
 * deductions table, in the order they are printed.
 */
export interface PayslipTemplate {
  readonly shape: 'payslip'
  readonly fields: readonly FieldAnchor[]
  readonly deductions: readonly DeductionAnchor[]
}

/**
 * A fund report's field map — a pension, hishtalmut, provident or savings
 * statement. Its repeating part is a deposit table anchored at its heading
 * (`DepositTableAnchor`), not per-row labels like a slip's deductions.
 */
export interface FundReportTemplate {
  readonly shape: 'fundReport'
  readonly fields: readonly FieldAnchor[]
  /**
   * The deposit table, where the report prints one (D-153); often absent. Not a
   * field: a heading carries no figure, so the digit guard would reject it.
   */
  readonly depositTable?: DepositTableAnchor
}

/**
 * Every shape a stored template can take — the two `TEMPLATE_KINDS`. The kind is
 * stored, the shape switched on; a row whose two disagree does not decode.
 */
export type TemplateAnchors = PayslipTemplate | FundReportTemplate

/** Every anchor in a template, whatever its shape. */
export function anchorsOf(template: TemplateAnchors): readonly FieldAnchor[] {
  return template.shape === 'payslip'
    ? [...template.fields, ...template.deductions]
    : template.fields
}

/** The rows a template names, which only a payslip has. */
export function deductionsOf(template: TemplateAnchors): readonly DeductionAnchor[] {
  return template.shape === 'payslip' ? template.deductions : []
}

/** A stored template whose anchors are a payslip's. Narrowed, never asserted. */
export interface PayslipDocumentTemplate extends DocumentTemplate {
  readonly anchors: PayslipTemplate
}

/** And the same for a fund report. */
export interface FundReportDocumentTemplate extends DocumentTemplate {
  readonly anchors: FundReportTemplate
}

/** The two guards a caller uses instead of trusting `kind`, so a list is filtered once. */
export function isPayslipTemplate(
  template: DocumentTemplate,
): template is PayslipDocumentTemplate {
  return template.anchors.shape === 'payslip'
}

export function isFundReportTemplate(
  template: DocumentTemplate,
): template is FundReportDocumentTemplate {
  return template.anchors.shape === 'fundReport'
}

/** A stored template, as the document holds it. */
export interface DocumentTemplate {
  readonly id: string
  readonly kind: TemplateKind
  readonly name: string
  readonly labelSignature: string
  readonly anchors: TemplateAnchors
  readonly derivedBy: DerivedBy
  /** Null until a human agreed to it. An unconfirmed template is a proposal. */
  readonly confirmedAt: number | undefined
  readonly pinnedFields: readonly string[]
  readonly version: number
  readonly supersededAt: number | undefined
  readonly lastUsedAt: number | undefined
  readonly useCount: number
}

/**
 * Carry the fields the user fixed by hand across a re-derivation — user
 * overrides win, which is what makes re-deriving safe to do automatically.
 *
 * A pinned field the fresh template lacks is kept: the deriver that missed it
 * is what is being corrected.
 */
export function carryPinnedFields(
  previous: DocumentTemplate,
  derived: TemplateAnchors,
): TemplateAnchors {
  const pinned = new Set(previous.pinnedFields)
  if (pinned.size === 0) return derived

  const kept = new Map<string, FieldAnchor>()
  for (const anchor of anchorsOf(previous.anchors)) {
    if (pinned.has(anchor.field)) kept.set(anchor.field, anchor)
  }
  if (kept.size === 0) return derived

  // A label from a payslip pinned onto a fund report names no line on either.
  if (previous.anchors.shape !== derived.shape) return derived

  if (derived.shape === 'fundReport') {
    const fields = replaceAnchors(derived.fields, kept)
    const present = new Set(fields.map((anchor) => anchor.field))
    const missing = [...kept.values()].filter((anchor) => !present.has(anchor.field))
    // The deposit table travels whole or not at all: a pinned heading with a
    // fresh column order describes a table on neither document.
    const table =
      kept.has(DEPOSIT_TABLE_FIELD) && previous.anchors.shape === 'fundReport'
        ? previous.anchors.depositTable
        : derived.depositTable
    return {
      shape: 'fundReport',
      fields: [...fields, ...missing],
      ...(table === undefined ? {} : { depositTable: table }),
    }
  }

  const fields = replaceAnchors(derived.fields, kept)
  const deductions = derived.deductions.map((row) => {
    const held = kept.get(row.field)
    // A pinned deduction keeps its anchor and column flags together, as one row.
    return held !== undefined && isDeduction(held) ? held : row
  })

  // Pinned fields the fresh template lost are appended: there is no position to restore.
  const present = new Set([...fields, ...deductions].map((anchor) => anchor.field))
  const missing = [...kept.values()].filter((anchor) => !present.has(anchor.field))

  return {
    shape: derived.shape,
    fields: [...fields, ...missing.filter((anchor) => !isDeduction(anchor))],
    deductions: [...deductions, ...missing.filter(isDeduction)],
  }
}

function replaceAnchors(
  anchors: readonly FieldAnchor[],
  kept: ReadonlyMap<string, FieldAnchor>,
): readonly FieldAnchor[] {
  return anchors.map((anchor) => kept.get(anchor.field) ?? anchor)
}

function isDeduction(anchor: FieldAnchor): anchor is DeductionAnchor {
  return 'hasEmployerColumn' in anchor
}
