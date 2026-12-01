/**
 * The tools a declaration generates (D-210, D-217). **`tools/list` carries no document**
 * — every tool takes a path — so a declaration generates a tool's schema, vocabulary and
 * refusals, resolved against the document in the call; `formats` says what exists. They
 * name only a declared format, touch only a `fmt_` table and take no SQL (D-095), and
 * they edit and delete, since a conversation is the only place a format's row is written.
 */

import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { type Document } from '../../document.ts'

/** One call. Beyond this the thing to reconsider is the batch, not the ceiling. */
export const BATCH_MAX = 200

/**
 * Columns in one declaration. The vault's widest note has twenty-five, and a
 * format past this is a sign that two kinds of thing are being described as one.
 */
export const COLUMNS_MAX = 64

export const ROWS_DEFAULT = 25
export const ROWS_MAX = 200

/** What `rule_sets` is, said once for both tools that take it (D-273). */
export const RULE_SETS_DESCRIPTION =
  'Rows of this format as rules setting a link of another, each `{ name, sets, note }`: ' +
  '`note.topic from target when title matches pattern by kind (EXACT equals, PART ' +
  'contains) first by priority, recorded in topic_source as RULE, never over MANUAL`. Kinds: ' +
  'equals, contains, starts with, regex. `apply_rules` runs them.'

/** What `computed` is (D-334). */
export const DERIVED_DESCRIPTION =
  'Computed columns, worked out rather than typed, each `{ name, works_out, note }`: a claim\u2019s ' +
  'expression with no `=` \u2014 `price * (1 + vat)`, `amount in g`, `link.column`, an aggregate\u2019s ' +
  'name, another computed column, `end - start` of two times or dates, `due - 3 days`, `due - today`. Money stays money; empty ' +
  'when an input is.'

/** What `rollups` is, said once for both tools that take it (D-271). */
export const ROLLUPS_DESCRIPTION =
  'Figures per month over this format’s rows, each `{ name, works_out, note }`: ' +
  '`sum of minutes by month of done_on or started_on and project where status ' +
  'is DONE` — sum, count, average, minimum or maximum; `of` one number or money ' +
  'column (none for count); `by` a month column or `month of` a date, one `or` fallback; ' +
  'optionally `and` one link; `where` filters as an aggregate’s, joined by `and`.'

// --- resolving a format, which every tool here does first -------------------

/** Run `work` against a resolved format, or answer with the refusal. */
export function withFormat<T extends string | Promise<string>>(
  document: Document,
  name: string,
  work: (declaration: FormatDeclaration) => T,
): string | T {
  const resolved = document.format(name)
  return 'refusal' in resolved ? resolved.refusal : work(resolved.format.declaration)
}
