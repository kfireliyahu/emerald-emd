/**
 * **Proposing a format from an example** (D-221): a local model reads a label, a
 * receipt or a few spreadsheet rows and says what columns that kind of thing has.
 * - The grammar has no numeric leaf, so no figure off the example (not even a bound)
 *   can enter a declaration; a grammar can truncate Hebrew at its gershayim (D-137).
 * - The answer is a draft for the editor, never a declaration or a row.
 * - A proposal is always a new format, never a revision (D-220).
 */

import type { ModelTask } from '../modelTask.ts'

import { COLUMN_TYPES, isChoiceType, type ColumnType } from './declaration.ts'

/**
 * The types a model may propose from an example. Each one left out asks about
 * something the model was never shown: a link's target is a format in the document,
 * which the example does not carry (D-224); `quantity` turns on whether the unit varies
 * from row to row, and an example is one row (D-225); `decimal` needs a scale the
 * grammar has no field for (D-257). A person adds them in the editor.
 */
const PROPOSABLE_TYPES = COLUMN_TYPES.filter(
  // A row in another document is never what an example shows, and a
  // path in an example is text until somebody says it is a file.
  (type) =>
    type !== 'link' && type !== 'links' && type !== 'quantity' && type !== 'decimal' && type !== 'elsewhere' && type !== 'file',
)
import { newColumn, suggestedName, type ColumnDraft, type FormatDraft } from './draft.ts'

/** What the model is shown. One example, as text, whatever file it came off. */
interface ExampleContext {
  readonly text: string
}

/**
 * How much of an example is sent: the first rows say everything about the kind, and
 * the cap lives here so no surface can forget it and overrun the context window.
 */
export const EXAMPLE_MAX_LINES = 60
const EXAMPLE_MAX_CHARS = 6000

interface Excerpt {
  readonly text: string
  /** How many lines the example had, so a surface can say what it sent. */
  readonly lines: number
  readonly truncated: boolean
}

/** The first `EXAMPLE_MAX_LINES` lines, and never more than the character cap. */
export function exampleExcerpt(text: string): Excerpt {
  const lines = text.split('\n')
  const kept = lines.slice(0, EXAMPLE_MAX_LINES).join('\n')
  const clipped = kept.length > EXAMPLE_MAX_CHARS ? kept.slice(0, EXAMPLE_MAX_CHARS) : kept
  return {
    text: clipped,
    lines: lines.length,
    truncated: lines.length > EXAMPLE_MAX_LINES || clipped.length < kept.length,
  }
}

/**
 * What kind of thing this is one of, asked of a local model. The type list is handed
 * over, in the grammar and the prose, because a model left to discover it invents (D-114).
 */
export const formatFromExample: ModelTask<ExampleContext> = {
  id: 'format-from-example',
  label: 'Working out the columns from an example',

  system: () =>
    [
      'You are given one example of a kind of thing — a product label, a receipt, a note, a few',
      'rows of a spreadsheet — and you describe the KIND, not the example.',
      '',
      'You answer with a list of COLUMNS: what facts one of these has, what each one is called',
      'and what it holds. You never copy a figure, a price, a date or a name out of the example.',
      'The example is there to tell you what facts exist; the facts themselves are typed in',
      'afterwards by the person who owns them.',
      '',
      'Only these types exist. Do not invent one:',
      '  text    — words: a name, a brand, a source, a note',
      '  integer — a whole number',
      '  real    — a number with a fraction',
      '  date    — a calendar date',
      '  month   — a month as a period, like a billing period: 2026-09',
      '  instant — a moment with its time of day and timezone',
      '  boolean — yes or no',
      '  enum    — one of a small fixed set of words, which you list',
      '  enums   — several of a small fixed set of words, which you list: tags, allergens',
      '  money   — a price, or any amount of money. Always money for a price, never real.',
      '  percent — a rate printed with %: VAT, a fee, a discount. Never real for a rate.',
      '  time    — a time of day, 09:30: a shift start, an opening hour. Never text for an hour.',
      '',
      'A column name is lower-case English, ASCII, with underscores between words, and it carries',
      'its unit: sat_fat_g, sodium_mg, energy_kcal, best_before, brand.',
      '',
      'Rules that decide whether the table is usable:',
      '  - One column per fact. “Sodium 0.4 g” is one column, not a number and a unit.',
      '  - Give the unit the example prints, never a converted one.',
      '  - Required means one of these cannot exist without it. Most columns are not.',
      '  - Use enum or enums only when the example makes the whole set of values plain. If you',
      '    would be guessing at the members, it is text.',
      '  - Leave out what belongs to the paper rather than to the thing: a till number, a page',
      '    number, a document reference.',
      '  - Between three and twenty-five columns. If the example carries more facts than that,',
      '    keep the ones somebody would look the thing up for.',
    ].join('\n'),

  /** No leaf is a number, so `minimum` and `maximum` are deliberately absent. */
  schema: () => ({
    type: 'object',
    properties: {
      name: { type: 'string' },
      title: { type: 'string' },
      columns: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            type: { type: 'string', enum: [...PROPOSABLE_TYPES] },
            unit: { type: 'string' },
            required: { type: 'boolean' },
            values: { type: 'array', items: { type: 'string' } },
            note: { type: 'string' },
          },
          required: ['name', 'type'],
        },
      },
    },
    required: ['name', 'title', 'columns'],
  }),

  prompt: ({ text }) =>
    [
      'The example:',
      '',
      exampleExcerpt(text).text,
      '',
      'Describe the kind of thing this is one of:',
      '- name: what the table is called — lower-case English, underscores, singular:',
      '  ingredient, receipt, workout, book',
      '- title: what a person calls one of these, in ordinary words',
      '- columns: one entry per fact, each with its name, its type, its unit where it has one,',
      '  whether it is required, its values when it is an enum or enums, and a short note saying what it',
      '  means when the name does not say so on its own',
      '',
      'Describe the kind. Do not report anything the example says.',
    ].join('\n'),

  limits: { maxTokens: 1500, contextTokens: 8192, deadlineMs: 240_000 },
}

/**
 * A model's answer as a draft, or `undefined` when no column survives. Lenient where
 * the editor can show a problem (a bad name is kept and drawn in red), strict where it
 * cannot: a column of an unknown type is dropped, never silently re-typed to `text`.
 */
export function toProposedDraft(value: unknown): FormatDraft | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>

  const title = text(record['title'])
  const named = text(record['name'])
  // The name falls back to the title's slug, as the editor does for a person.
  const name = named === '' ? suggestedName(title) : named

  const rows = record['columns']
  if (!Array.isArray(rows)) return undefined

  const columns: ColumnDraft[] = []
  for (const entry of rows) {
    const column = toColumnDraft(entry)
    if (column !== undefined) columns.push(column)
  }
  if (columns.length === 0) return undefined

  // No identities (D-222): a model is never asked what has to add up — that is
  // for the person who owns the data.
  return {
    name,
    title,
    notes: '',
    columns,
    identities: [],
    // No aggregates (D-224): one names another format, which the model never saw.
    aggregates: [],
    revising: undefined,
  }
}

function toColumnDraft(value: unknown): ColumnDraft | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>

  const declared = record['type']
  if (typeof declared !== 'string' || !(PROPOSABLE_TYPES as readonly string[]).includes(declared)) {
    return undefined
  }
  const type = declared as ColumnType

  // Whatever the type cannot carry is cleared, not trusted: a `text` column holding
  // a unit nobody can see is a hidden second state (D-138).
  return {
    ...newColumn(),
    name: text(record['name']),
    type,
    unit: type === 'money' ? '' : text(record['unit']),
    required: record['required'] === true,
    values: isChoiceType(type) ? members(record['values']) : '',
    note: text(record['note']),
  }
}

/** The enum's members as the form holds them — comma-separated, as typed. */
function members(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .filter((each): each is string => typeof each === 'string' && each.trim() !== '')
    .map((each) => each.trim())
    .join(', ')
}

/** A string, or nothing at all. Never a number stringified into a name. */
function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
