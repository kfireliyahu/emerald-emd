/**
 * Recognising a label-value document (payslip, fund report) as one already mapped, by its own
 * words. Its schema is the words that do not change between months — labels, employer, page
 * furniture — normalized and sorted into a signature, as `signature.ts` does for a header row.
 *
 * Anchored to labels, a template survives the page reflowing, and a format change shows as a
 * missed signature or failed arithmetic, both routed to re-derivation. Pure, over strings.
 */

import { cleanText, containsLetter } from '@/core/text.ts'
import {
  fundReportFieldLines,
  payslipFieldLines,
  resolveFieldLines,
  type FieldLine,
  type FundReportLines,
  type PayslipLines,
  type ResolvedTemplate,
} from '@/domain/modelTasks.ts'
import {
  DEPOSIT_TABLE_FIELD,
  type DeductionAnchor,
  type DepositTableAnchor,
  type FieldAnchor,
  type FundReportTemplate,
  type PayslipTemplate,
} from '@/domain/model/templates.ts'

/** Versioned, so an older normalization reads as unreadable, not mis-matched. `lv` keeps it apart from tabular ones. */
const SIGNATURE_VERSION = 'lv1'

/** ASCII unit separator, which normalization cannot leave inside a label. */
const SEPARATOR = '\u001f'

/**
 * Below this share of labels in common, two documents are different formats. Higher than the
 * tabular threshold: a slip has thirty-odd labels, and on the fixture one in thirty differs
 * month to month.
 */
const CLOSE_ENOUGH = 0.8

/** Below this many labels in common the share means nothing: "date" and "total" agree on 2 of 2. */
const MIN_COMMON_LABELS = 6

/** A label shorter than this is a stray letter, not a word the format uses. */
const MIN_LABEL_LENGTH = 2

/**
 * The label a line carries: every token holding a digit goes — amounts, dates, ids,
 * percentages all have one. Hebrew punctuation survives (`סה"כ`, `ח.פ.`). Read off the
 * document, so no grammar mangles it (D-137). Ruled lines carry no letter and give nothing.
 */
export function labelOf(line: string): string {
  const words = cleanText(line)
    .split(' ')
    .filter((token) => containsLetter(token) && !/[0-9]/.test(token))

  const label = words.join(' ').toLocaleLowerCase('he')
  return label.length < MIN_LABEL_LENGTH ? '' : label
}

/** Every line's label, in document order, blanks kept so an index is a line. */
function labelsByLine(text: string): readonly string[] {
  return text.split(/\r?\n/).map(labelOf)
}

/** The distinct labels a document carries, sorted. The format, without the data. */
export function documentLabels(text: string): readonly string[] {
  const labels = new Set(labelsByLine(text).filter((label) => label !== ''))
  // By code point rather than by locale: a signature is compared as text between
  // one machine and the next, and `localeCompare` is the one comparison in reach
  // whose answer depends on which ICU build is installed.
  return [...labels].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

export function computeLabelSignature(text: string): string {
  const labels = documentLabels(text)
  return [SIGNATURE_VERSION, String(labels.length), ...labels].join(SEPARATOR)
}

/** The labels back out of a signature, or undefined if a different version wrote it. */
export function labelsFromSignature(signature: string): readonly string[] | undefined {
  const parts = signature.split(SEPARATOR)
  if (parts[0] !== SIGNATURE_VERSION) return undefined

  const declared = Number(parts[1])
  const labels = parts.slice(2)
  if (!Number.isInteger(declared) || declared !== labels.length) return undefined
  return labels
}

interface LabelDifference {
  /** Labels the stored template has that this document does not. */
  readonly missingLabels: readonly string[]
  /** Labels this document has that the stored template does not. */
  readonly addedLabels: readonly string[]
  /** Labels in common as a share of the two documents' labels taken together. */
  readonly similarity: number
}

type LabelMatch =
  | { readonly kind: 'exact' }
  | ({ readonly kind: 'close' } & LabelDifference)
  | { readonly kind: 'none' }

/**
 * What changed between a stored signature and this document — a set comparison, since an
 * anchor names a label and labels have no order. Intersection over union.
 */
function diffLabels(
  saved: readonly string[],
  current: readonly string[],
): LabelDifference {
  const savedSet = new Set(saved)
  const currentSet = new Set(current)

  const missingLabels = [...savedSet].filter((label) => !currentSet.has(label))
  const addedLabels = [...currentSet].filter((label) => !savedSet.has(label))

  const common = savedSet.size - missingLabels.length
  const union = savedSet.size + addedLabels.length
  return { missingLabels, addedLabels, similarity: union === 0 ? 0 : common / union }
}

export function compareLabelSignatures(saved: string, current: string): LabelMatch {
  if (saved === current) return { kind: 'exact' }

  const savedLabels = labelsFromSignature(saved)
  const currentLabels = labelsFromSignature(current)
  if (savedLabels === undefined || currentLabels === undefined) return { kind: 'none' }

  const difference = diffLabels(savedLabels, currentLabels)
  const common = savedLabels.length - difference.missingLabels.length
  if (common < MIN_COMMON_LABELS) return { kind: 'none' }
  if (difference.similarity < CLOSE_ENOUGH) return { kind: 'none' }
  return { kind: 'close', ...difference }
}

/** The shape `matchLabelTemplate` needs. The repository's `DocumentTemplate` satisfies it. */
interface TemplateCandidate {
  readonly labelSignature: string
}

interface TemplateMatch<T extends TemplateCandidate> {
  readonly candidate: T
  readonly comparison: Exclude<LabelMatch, { kind: 'none' }>
}

/**
 * The stored template that best fits this document: exact wins, else the closest. No
 * re-pointing as in `fitMapping` — anchors already find their fields; the arithmetic settles
 * whether to trust it.
 */
export function matchLabelTemplate<T extends TemplateCandidate>(
  text: string,
  candidates: readonly T[],
): TemplateMatch<T> | undefined {
  const signature = computeLabelSignature(text)
  let best: TemplateMatch<T> | undefined

  for (const candidate of candidates) {
    const comparison = compareLabelSignatures(candidate.labelSignature, signature)
    if (comparison.kind === 'none') continue
    if (comparison.kind === 'exact') return { candidate, comparison }
    if (best !== undefined && comparison.similarity <= rank(best.comparison)) continue
    best = { candidate, comparison }
  }

  return best
}

function rank(comparison: Exclude<LabelMatch, { kind: 'none' }>): number {
  return comparison.kind === 'exact' ? 1 : comparison.similarity
}

/**
 * Candidates close enough that one document could match either, as pairs, so a list can say so.
 * A natively read slip and an OCR-read one carry slightly different labels (D-146, D-147) and
 * sign differently though a person calls them one format.
 */
export function pairsThatReadAlike<T extends TemplateCandidate>(
  candidates: readonly T[],
): readonly (readonly [T, T])[] {
  const pairs: (readonly [T, T])[] = []

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const one = candidates[i]
      const other = candidates[j]
      if (one === undefined || other === undefined) continue
      if (compareLabelSignatures(one.labelSignature, other.labelSignature).kind === 'none') continue
      pairs.push([one, other])
    }
  }

  return pairs
}

// --- Line numbers in, anchors out -------------------------------------------

/**
 * Anchor field-and-line pairs to the words on those lines — a model's answer about one
 * document made a template about a format; line numbers survive only as hints. A line with no
 * label is not anchored: an empty anchor would match the first blank line.
 */
export function anchorFields(
  entries: readonly FieldLine[],
  text: string,
): {
  readonly anchors: readonly FieldAnchor[]
  readonly unanchored: readonly { readonly field: string; readonly reason: string }[]
} {
  const lines = labelsByLine(text)
  const anchors: FieldAnchor[] = []
  const unanchored: { field: string; reason: string }[] = []

  // How many lines carrying this label come before it, so the second `מס הכנסה`
  // on a slip — the year-to-date one — is a different anchor from the first.
  const occurrenceAt = (index: number): number | undefined => {
    const label = lines[index]
    if (label === undefined || label === '') return undefined
    let count = 0
    for (let i = 0; i < index; i++) if (lines[i] === label) count++
    return count
  }

  for (const { field, line } of entries) {
    const label = lines[line - 1]
    if (label === undefined) {
      unanchored.push({ field, reason: `the document has no line ${line}` })
      continue
    }
    if (label === '') {
      unanchored.push({ field, reason: `line ${line} carries no label to anchor to` })
      continue
    }
    anchors.push({ field, label, occurrence: occurrenceAt(line - 1) ?? 0, derivedLine: line })
  }

  return { anchors, unanchored }
}

/** A model's payslip answer, anchored — what gets stored. Column flags travel with their row: a format fact. */
export function anchorPayslip(
  template: PayslipLines,
  text: string,
): {
  readonly template: PayslipTemplate
  readonly unanchored: readonly { readonly field: string; readonly reason: string }[]
} {
  const { anchors, unanchored } = anchorFields(payslipFieldLines(template), text)

  const fields: FieldAnchor[] = []
  const deductions: DeductionAnchor[] = []

  for (const anchor of anchors) {
    const index = deductionIndexOf(anchor.field)
    if (index === undefined) {
      fields.push(anchor)
      continue
    }
    const row = template.deductionLines[index]
    if (row === undefined) continue
    deductions.push({
      ...anchor,
      hasEmployerColumn: row.hasEmployerColumn,
      hasBasisColumn: row.hasBasisColumn,
    })
  }

  return { template: { shape: 'payslip', fields, deductions }, unanchored }
}

/**
 * A model's fund-report answer, anchored. Single figures as the payslip's, with an occurrence
 * ordinal for one printed twice. Deposit rows have no labels and a varying count, so the table
 * is anchored once at its heading and rows found by shape (`anchorDepositTable`, D-153).
 */
export function anchorFundReport(
  template: FundReportLines,
  text: string,
): {
  readonly template: FundReportTemplate
  readonly unanchored: readonly { readonly field: string; readonly reason: string }[]
} {
  const { anchors, unanchored } = anchorFields(fundReportFieldLines(template), text)
  const table = anchorDepositTable(template, text)
  return {
    template: {
      shape: 'fundReport',
      fields: anchors,
      ...(table.anchor === undefined ? {} : { depositTable: table.anchor }),
    },
    unanchored: [...unanchored, ...table.unanchored],
  }
}

/**
 * The deposit table's heading with its column order — both or neither: a heading with no order
 * reads nothing, an order with no heading names no table. Says which half was missing.
 */
function anchorDepositTable(
  template: FundReportLines,
  text: string,
): {
  readonly anchor: DepositTableAnchor | undefined
  readonly unanchored: readonly { readonly field: string; readonly reason: string }[]
} {
  const line = template.depositTableHeaderLine
  const columns = template.depositColumns ?? []
  if (line === undefined && columns.length === 0) return { anchor: undefined, unanchored: [] }

  const missing = (reason: string) => ({
    anchor: undefined,
    unanchored: [{ field: DEPOSIT_TABLE_FIELD, reason }],
  })

  if (line === undefined) return missing('a deposit table’s columns were named but its heading was not')
  if (columns.length === 0) {
    return missing('a deposit table’s heading was named but not what its columns hold')
  }

  const { anchors, unanchored } = anchorFields([{ field: DEPOSIT_TABLE_FIELD, line }], text)
  const header = anchors[0]
  if (header === undefined) {
    return { anchor: undefined, unanchored }
  }
  return { anchor: { header, columns }, unanchored: [] }
}

const DEDUCTION_FIELD = /^deduction\[(\d+)\]$/

function deductionIndexOf(field: string): number | undefined {
  const match = DEDUCTION_FIELD.exec(field)
  const index = match?.[1]
  return index === undefined ? undefined : Number(index)
}

// --- Anchors in, this document's lines out ----------------------------------

/**
 * Find each anchored field in a document — a stored template's path, with no model — then the
 * same guards as a model's answer (`resolveFieldLines`). A repeated label resolves by ordinal;
 * if the ordinal is gone but the label is now unique, that line is taken: a month with no loan
 * deduction has fewer rows.
 */
export function resolveAnchors(
  anchors: readonly FieldAnchor[],
  text: string,
): ResolvedTemplate {
  const located: FieldLine[] = []
  const unresolved: { field: string; reason: string }[] = []

  const linesFor = labelIndex(text)

  for (const anchor of anchors) {
    const matches = linesFor.get(anchor.label) ?? []
    const line = matches[anchor.occurrence] ?? (matches.length === 1 ? matches[0] : undefined)
    if (line === undefined) {
      unresolved.push({
        field: anchor.field,
        reason:
          matches.length === 0
            ? `no line reads “${anchor.label}”`
            : `“${anchor.label}” appears ${matches.length} times and none of them is the one this field was on`,
      })
      continue
    }
    located.push({ field: anchor.field, line })
  }

  const resolved = resolveFieldLines(located, text)
  return { fields: resolved.fields, unresolved: [...unresolved, ...resolved.unresolved] }
}

/** Every line a label appears on, one-based, in document order. */
function labelIndex(text: string): ReadonlyMap<string, number[]> {
  const linesFor = new Map<string, number[]>()
  labelsByLine(text).forEach((label, index) => {
    if (label === '') return
    const found = linesFor.get(label)
    if (found === undefined) linesFor.set(label, [index + 1])
    else found.push(index + 1)
  })
  return linesFor
}

/**
 * One anchor's line by label alone, without `resolveFieldLines`' no-digit guard — for the
 * deposit table, whose anchor is its headings (D-153). The only caller that may skip it.
 */
export function resolveAnchorLine(anchor: FieldAnchor, text: string): number | undefined {
  const matches = labelIndex(text).get(anchor.label) ?? []
  return matches[anchor.occurrence] ?? (matches.length === 1 ? matches[0] : undefined)
}
