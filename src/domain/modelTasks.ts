/**
 * The questions a local model is allowed to be asked, declared in one place.
 * `electron/generate.ts` is a pipe that enforces ceilings; everything a model is
 * *told* is here (D-114: one job, its vocabulary, a grammar, a budget).
 *
 * - A task returns a mapping template, never a value (D-132): no schema here has
 *   a money field, and that is the property to check before adding one.
 * - Deduction types and the splitter stay out of a model's reach (D-132).
 */

import type { ModelTask } from './modelTask.ts'
import type { ColumnRoleId } from './model/columnRoles.ts'
import type { DepositColumn } from './model/templates.ts'

/** Every reading this pack asks for, so a caller names one rather than writing a prompt. */
export const MODEL_TASKS = [
  'payslip-template',
  'fund-report',
  'statement-columns',
] as const

type ModelTaskId = (typeof MODEL_TASKS)[number]

/**
 * The shape lives in `modelTask.ts`, where the engine reaches it too. The three
 * below are the ledger's readings — `MODEL_TASKS` and `TASKS` enumerate those,
 * not every task that exists.
 */
export type { ModelTask }

/* -------------------------------------------------------------- a payslip */

interface PayslipContext {
  /** The slip's text, as extracted. Hebrew, right to left, with its layout. */
  readonly text: string
}

/**
 * Where each field lives on a payslip, answered as **line numbers**.
 *
 * Lines rather than labels, measured: asked to copy labels under a JSON grammar,
 * qwen3:8b returned `סה` for `סה"כ ברוטו` — a constrained decoder closes the
 * string at the gershayim, which most Hebrew totals carry (`ש"ח`). An integer
 * cannot be truncated; code reads the label off the line (`resolveLines`), so
 * the model gives the location and code the text (D-132).
 *
 * The deduction lines say where a deduction is, never what kind; the user does.
 */
export const payslipTemplate: ModelTask<PayslipContext> = {
  id: 'payslip-template',
  label: 'Reading a payslip’s layout',

  system: () => [
    'You map the layout of an Israeli payslip. You are given one slip, with every line',
    'numbered.',
    '',
    'You answer with LINE NUMBERS and nothing else. You never copy text out of the slip,',
    'and you never report any of the figures on it. If a field is not on the slip, omit it',
    'rather than guessing a line for it.',
    '',
    'Give the line the FIGURE is printed on. A slip often prints a total in a box, with its',
    'name on one line and the number on the line above or below; the line you want is the one',
    'with the number.',
  ].join('\n'),

  schema: () => ({
    type: 'object',
    properties: {
      grossLine: { type: 'integer' },
      netLine: { type: 'integer' },
      employeeDeductionsTotalLine: { type: 'integer' },
      salaryMonthLine: { type: 'integer' },
      payDateLine: { type: 'integer' },
      deductionLines: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            line: { type: 'integer' },
            hasEmployerColumn: { type: 'boolean' },
            hasBasisColumn: { type: 'boolean' },
          },
          required: ['line', 'hasEmployerColumn', 'hasBasisColumn'],
        },
      },
    },
    required: ['grossLine', 'netLine', 'deductionLines'],
  }),

  prompt: ({ text }) =>
    [
      'The payslip, one line per line:',
      '',
      numberLines(text),
      '',
      'Give the line number of each of these:',
      '- grossLine: the total pay before deductions',
      '- netLine: what is actually paid out',
      '- employeeDeductionsTotalLine: the sum of what was deducted from the employee',
      '- salaryMonthLine: the month the pay is for',
      '- payDateLine: the date it was paid',
      '',
      'And one entry in deductionLines for every individual line in the deductions section —',
      'not the total — with its line number, whether that line also carries an employer',
      'amount, and whether it carries a basis amount.',
      '',
      'Do not say what kind of deduction any line is. Only where it is.',
    ].join('\n'),

  // One page in, a couple of dozen integers out: a budget that cannot overrun.
  limits: { maxTokens: 1500, contextTokens: 8192, deadlineMs: 240_000 },
}

/** One-based, because the model is asked to read them and people count from one. */
export function numberLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line, index) => `${index + 1}: ${line}`)
    .join('\n')
}

/** What a payslip template says, before anything has checked it against the document. */
export interface PayslipLines {
  readonly grossLine: number
  readonly netLine: number
  readonly employeeDeductionsTotalLine?: number
  readonly salaryMonthLine?: number
  readonly payDateLine?: number
  readonly deductionLines: readonly {
    readonly line: number
    readonly hasEmployerColumn: boolean
    readonly hasBasisColumn: boolean
  }[]
}

/** A field, resolved to the text the document actually has on that line. */
export interface ResolvedField {
  readonly field: string
  readonly line: number
  readonly text: string
  /**
   * Set when the named line had no figure and the figure was one line away (a
   * boxed total). Carried so the surface can say so, never hidden.
   */
  readonly borrowedFrom?: number
}

export interface ResolvedTemplate {
  readonly fields: readonly ResolvedField[]
  /** Fields whose line the document lacks or holds nothing on. Never silently dropped. */
  readonly unresolved: readonly { readonly field: string; readonly reason: string }[]
}

const SINGLE_FIELDS = [
  'grossLine',
  'netLine',
  'employeeDeductionsTotalLine',
  'salaryMonthLine',
  'payDateLine',
] as const

/** A field and the line a template says it is on. */
export interface FieldLine {
  readonly field: string
  readonly line: number
}

/**
 * A line holding one figure and nothing else — a boxed total once a page is
 * flattened to lines, its name a few points off the same baseline.
 */
function isBareFigure(line: string | undefined): boolean {
  if (line === undefined) return false
  const trimmed = line.trim()
  return trimmed !== '' && /[0-9]/.test(trimmed) && !/\s/.test(trimmed) && !/\p{L}/u.test(trimmed)
}

/**
 * Turn line numbers into the document's own text, and say what did not resolve.
 *
 * A named line is accepted only if the document has it and it is not blank;
 * nothing is repaired or guessed. A wrong line with real text is caught
 * downstream by the slip's own arithmetic. Takes field-and-line pairs because a
 * stored template finds its lines by label and needs the same guards (D-139).
 */
export function resolveFieldLines(
  entries: readonly FieldLine[],
  text: string,
): ResolvedTemplate {
  const lines = text.split(/\r?\n/)
  const fields: ResolvedField[] = []
  const unresolved: { field: string; reason: string }[] = []

  for (const { field, line } of entries) {
    const found = lines[line - 1]
    if (found === undefined) {
      unresolved.push({ field, reason: `the slip has no line ${line}` })
      continue
    }
    if (found.trim() === '') {
      unresolved.push({ field, reason: `line ${line} is blank` })
      continue
    }
    // Every field points at a figure or a date; a line with no digit is a
    // heading — qwen3:8b took the deductions table's headings for a deduction.
    if (!/[0-9]/.test(found)) {
      // Unless the figure is on the next line: on a real slip a boxed total's
      // name and number sat 4.3 points apart with rows 4.5 apart, so no
      // grouping tolerance separates them. Only when exactly one neighbour is a
      // bare figure.
      const above = lines[line - 2]
      const below = lines[line]
      const candidates = [
        { at: line - 1, text: above },
        { at: line + 1, text: below },
      ].filter((entry) => isBareFigure(entry.text))

      const only = candidates.length === 1 ? candidates[0] : undefined
      if (only?.text === undefined) {
        unresolved.push({ field, reason: `line ${line} has no figure on it` })
        continue
      }

      fields.push({ field, line: only.at, text: only.text.trim(), borrowedFrom: line })
      continue
    }
    fields.push({ field, line, text: found.trim() })
  }

  return { fields, unresolved }
}

/**
 * A model's answer as field-and-line pairs, in the order a slip prints them.
 * The one place field names like `deduction[0]` are spelled; code downstream depends on them.
 */
export function payslipFieldLines(template: PayslipLines): readonly FieldLine[] {
  const entries: FieldLine[] = []
  for (const field of SINGLE_FIELDS) {
    const line = template[field]
    if (line !== undefined) entries.push({ field, line })
  }
  template.deductionLines.forEach((entry, index) => {
    entries.push({ field: `deduction[${index}]`, line: entry.line })
  })
  return entries
}

/** The same, for a template that is still line numbers — a model's answer. */
export function resolveLines(template: PayslipLines, text: string): ResolvedTemplate {
  return resolveFieldLines(payslipFieldLines(template), text)
}

/* ----------------------------------------------------------- a fund report */

interface FundReportContext {
  /** The report's text, as extracted. Hebrew, right to left, with its layout. */
  readonly text: string
  /** This document's deposit-table vocabulary, in offer order (D-212, D-208). */
  readonly depositRoles: readonly ColumnRoleId[]
}

/**
 * Where each figure lives on a pension, hishtalmut, provident or savings report
 * — a payslip's task on another document, answered as line numbers (D-137, D-132).
 *
 * The proof is weaker: a report prints its arithmetic only sometimes, so a
 * reading can be uncheckable, and every field but the closing balance is
 * optional. The yield is an amount, not a percentage: תשואה (percent) and רווח
 * (shekels) sit one line apart, and a percentage read as money is the error to
 * avoid.
 */
export const fundReport: ModelTask<FundReportContext> = {
  id: 'fund-report',
  label: 'Reading a fund report’s layout',

  system: () => [
    'You map the layout of an Israeli pension, study fund (קרן השתלמות), provident fund',
    'or savings report. You are given one report, with every line numbered.',
    '',
    'You answer with LINE NUMBERS and nothing else. You never copy text out of the report,',
    'and you never report any of the figures on it. If a figure is not on the report, omit',
    'its field rather than guessing a line for it.',
    '',
    'Give the line the FIGURE is printed on. A report often prints a total in a box, with its',
    'name on one line and the number on the line above or below; the line you want is the one',
    'with the number.',
    '',
    'Amounts only, except where a field asks for a percentage. Where a report prints a percentage',
    'beside an amount — a yield, a fee rate — the line you want is the one carrying the amount in',
    'shekels.',
    '',
    'A report states figures for THIS account and, for information, figures about the market.',
    'Every answer you give is about this account.',
  ].join('\n'),

  schema: ({ depositRoles }) => ({
    type: 'object',
    properties: {
      closingBalanceLine: { type: 'integer' },
      openingBalanceLine: { type: 'integer' },
      depositsLine: { type: 'integer' },
      feesLine: { type: 'integer' },
      yieldLine: { type: 'integer' },
      asOfDateLine: { type: 'integer' },
      employeeComponentLine: { type: 'integer' },
      employerComponentLine: { type: 'integer' },
      severanceComponentLine: { type: 'integer' },
      periodStartLine: { type: 'integer' },
      chargeLines: { type: 'array', items: { type: 'integer' } },
      adjustmentLines: { type: 'array', items: { type: 'integer' } },
      feeRateOnDepositLine: { type: 'integer' },
      feeRateOnAccumulationLine: { type: 'integer' },
      investmentTrackLine: { type: 'integer' },
      employerNameLine: { type: 'integer' },
      expectedPensionLine: { type: 'integer' },
      depositTableHeaderLine: { type: 'integer' },
      depositColumns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer' },
            role: { type: 'string', enum: [...depositRoles] },
          },
          required: ['index', 'role'],
        },
      },
    },
    required: ['closingBalanceLine'],
  }),

  prompt: ({ text }) =>
    [
      'The report, one line per line:',
      '',
      numberLines(text),
      '',
      'Give the line number of each of these that the report prints:',
      '- closingBalanceLine: the total accumulated balance at the END of the period',
      '- openingBalanceLine: the balance at the START of the period',
      '- depositsLine: the total paid in over the period',
      '- feesLine: the MANAGEMENT fee charged over the period, in shekels (דמי ניהול שנגבו)',
      '- yieldLine: what the money earned over the period, in shekels — not the percentage',
      '- asOfDateLine: the date the report is dated, or the end of the period it covers',
      '- periodStartLine: the date the period this report covers begins',
      '',
      'THE MOVEMENTS BLOCK IS EXHAUSTIVE. Between the opening balance and the closing balance,',
      'every line carrying a figure is one of five things: the deposits, the gains, the management',
      'fee, a cost, or an adjustment. Account for all of them:',
      '- chargeLines: every line that takes money out and is NOT the management fee — insurance',
      '  costs (עלות ביטוח לסיכוני נכות, עלות ביטוח למקרה מוות), risk costs, any other charge.',
      '- adjustmentLines: every line that moves the balance and is none of the above — an actuarial',
      '  balance adjustment (מנגנון איזון אקטוארי), a correction.',
      'Leaving one out makes the arithmetic wrong, so list them even when unsure.',
      '',
      'The three components of the balance, if the report breaks the BALANCE down:',
      '- employeeComponentLine, employerComponentLine, severanceComponentLine.',
      'If it breaks down what was PAID IN rather than what the balance is made of, omit all three.',
      '',
      'Then five things about the account rather than about the period:',
      '- feeRateOnDepositLine: the percentage fee charged on deposits (דמי ניהול מהפקדה).',
      '- feeRateOnAccumulationLine: the percentage fee on the balance (דמי ניהול מהצבירה/מחיסכון).',
      '  A report often prints a MARKET AVERAGE beside the account’s own rates, under a heading',
      '  like לידיעתך ממוצע. Those two lines are about other people. Take the lines under the',
      '  account’s own heading (דמי ניהול בקרן) and never the average.',
      '- investmentTrackLine: the line naming the investment track.',
      '- employerNameLine: the line naming the employer (שם המעסיק).',
      '- expectedPensionLine: the expected monthly pension at retirement, if one is stated.',
      '',
      '',
      'Finally, the DEPOSIT TABLE, if the report prints one — a table with one row per deposit',
      'received (פירוט ההפקדות), each row naming a month and an amount. This one is not a line',
      'with a figure on it; it is a table, and you describe it twice over:',
      '- depositTableHeaderLine: the line carrying the table’s COLUMN HEADINGS — not its title,',
      '  and not its first row of data. Omit it if the report prints no such table.',
      '- depositColumns: what each column of that table holds, in the order the heading line reads',
      '  them, one entry per column with its index counting from zero. The roles: employerName,',
      '  depositDate (when the money arrived), salaryMonth (the month the deposit is FOR), salary,',
      '  employee (תגמולי עובד), employer (תגמולי מעסיק), severance (פיצויים), total, and ignore',
      '  for a column none of those fits — a running total, a policy number, a rate.',
      'Give the columns only if you also give the header line, and never list the rows: this',
      'application reads those off the page itself.',
      '',
      'Omit any field the report does not print. Do not say what kind of fund this is.',
    ].join('\n'),

  // A handful of integers; the deposit table adds a line and a short list,
  // never its rows — code reads those (D-153).
  limits: { maxTokens: 900, contextTokens: 8192, deadlineMs: 240_000 },
}

/** What a fund-report template says, before anything has checked it against the document. */
export interface FundReportLines {
  readonly closingBalanceLine: number
  readonly openingBalanceLine?: number
  readonly depositsLine?: number
  readonly feesLine?: number
  readonly yieldLine?: number
  readonly asOfDateLine?: number
  readonly periodStartLine?: number
  readonly employeeComponentLine?: number
  readonly employerComponentLine?: number
  readonly severanceComponentLine?: number
  readonly feeRateOnDepositLine?: number
  readonly feeRateOnAccumulationLine?: number
  readonly investmentTrackLine?: number
  readonly employerNameLine?: number
  readonly expectedPensionLine?: number
  readonly chargeLines?: readonly number[]
  readonly adjustmentLines?: readonly number[]
  /**
   * The line carrying the deposit table's column headings (D-153). Not in
   * `FUND_REPORT_FIELDS`: `resolveFieldLines` rejects a line with no digit, and a
   * heading has none, so this one is resolved by its label alone.
   */
  readonly depositTableHeaderLine?: number
  /** What each column of that table holds, in the order the heading reads them. */
  readonly depositColumns?: readonly DepositColumn[]
}

/** The one place a fund report's field names are spelled. */
const FUND_REPORT_FIELDS = [
  'closingBalanceLine',
  'openingBalanceLine',
  'depositsLine',
  'feesLine',
  'yieldLine',
  'asOfDateLine',
  'periodStartLine',
  'employeeComponentLine',
  'employerComponentLine',
  'severanceComponentLine',
  'feeRateOnDepositLine',
  'feeRateOnAccumulationLine',
  'investmentTrackLine',
  'employerNameLine',
  'expectedPensionLine',
] as const

/** A model's answer as field-and-line pairs, in the order a report prints them. */
export function fundReportFieldLines(template: FundReportLines): readonly FieldLine[] {
  const entries: FieldLine[] = []
  for (const field of FUND_REPORT_FIELDS) {
    const line = template[field]
    if (line !== undefined) entries.push({ field, line })
  }
  // An index in the field name, so an anchor stays one row's across a re-derivation.
  template.chargeLines?.forEach((line, index) => entries.push({ field: `charge[${index}]`, line }))
  template.adjustmentLines?.forEach((line, index) =>
    entries.push({ field: `adjustment[${index}]`, line }),
  )
  return entries
}

/** The same, for a template that is still line numbers — a model's answer. */
export function resolveFundReportLines(
  template: FundReportLines,
  text: string,
): ResolvedTemplate {
  return resolveFieldLines(fundReportFieldLines(template), text)
}

/* ------------------------------------------------------------ a statement */

export interface StatementContext {
  /** The header row as read, in file order. */
  readonly headers: readonly string[]
  /** A few data rows, so a model can tell a date column from a reference one. */
  readonly sampleRows: readonly (readonly string[])[]
  /** This document's statement-column vocabulary, in offer order (D-212, D-208). */
  readonly roles: readonly ColumnRoleId[]
}

/**
 * Which column holds what. The role vocabulary is preloaded, not discovered
 * (D-114): it comes from the document (D-212), and the system prose and the
 * grammar's `enum` are built from the same array so they cannot drift.
 */
export const statementColumns: ModelTask<StatementContext> = {
  id: 'statement-columns',
  label: 'Reading a statement’s columns',

  system: ({ roles }) => [
    'You map the columns of an Israeli bank or credit-card statement to the roles this',
    'application understands. You are given the header row and a few sample rows.',
    '',
    'You answer with column INDEXES, counting from zero, in the order the columns were given.',
    'You never answer with the values in the cells.',
    '',
    'Only these roles exist. Do not invent one, and do not use a role twice:',
    roles.map((role) => `  ${role}`).join('\n'),
    '',
    'Leave a role out if no column holds it. Most files use only a handful.',
  ].join('\n'),

  schema: ({ roles }) => ({
    type: 'object',
    properties: {
      columns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer' },
            role: { type: 'string', enum: [...roles] },
          },
          required: ['index', 'role'],
        },
      },
      amountConvention: {
        type: 'string',
        enum: ['SIGNED_SINGLE', 'POSITIVE_IS_CHARGE', 'SEPARATE_DEBIT_CREDIT'],
      },
    },
    required: ['columns', 'amountConvention'],
  }),

  prompt: ({ headers, sampleRows }) =>
    [
      'Columns, with their index:',
      ...headers.map((header, index) => `  ${index}: ${header}`),
      '',
      'Sample rows:',
      ...sampleRows.map((row) => `  ${row.join(' | ')}`),
      '',
      'Return one entry per column that has a role, and say which amount convention the file',
      'uses: SIGNED_SINGLE when one column carries a sign, POSITIVE_IS_CHARGE when one column',
      'is always positive and means money out, SEPARATE_DEBIT_CREDIT when money out and money',
      'in are two columns.',
    ].join('\n'),

  limits: { maxTokens: 800, contextTokens: 8192, deadlineMs: 180_000 },
}

/**
 * Every task by id, so a surface names one and a test can walk all of them.
 * Typed loosely: each task's own export keeps its context type.
 */
export const TASKS: Readonly<Record<ModelTaskId, ModelTask<never>>> = {
  'payslip-template': payslipTemplate as ModelTask<never>,
  'fund-report': fundReport as ModelTask<never>,
  'statement-columns': statementColumns as ModelTask<never>,
}
