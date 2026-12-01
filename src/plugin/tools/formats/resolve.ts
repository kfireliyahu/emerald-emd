/**
 * The tools a declaration generates — what makes a format usable **the minute
 * it exists, with no screen at all** (M19 U2, D-210, D-217).
 *
 * ## What "generated from the declaration" turned out to mean
 *
 * The roadmap's words for this unit were *the plugin's tools are generated from
 * the declaration*, and building it found the one thing that sentence cannot
 * mean here: **`tools/list` carries no document.** The server is started by the
 * client with no path, every tool takes a path as an argument because nothing
 * is remembered between calls, and a tool named `add_ingredient` listed before
 * any document is named would be a tool about a table nobody has pointed at —
 * and could then be called against a second document that declares no such
 * thing.
 *
 * So what a declaration generates is **a tool's schema, its vocabulary and its
 * refusals, resolved against the document in the call** — and `formats` is the
 * surface that tells a conversation what exists. The six below are shaped in
 * exactly the sense D-095 means: they can name nothing but a declared format,
 * touch nothing but a `fmt_` table, and accept no SQL from anybody. A caller
 * that asks for a column the format has not got is told which columns it has,
 * in the same sentence, and gets it right next time.
 *
 * ## Why this surface edits and deletes when the rest of the plugin does not
 *
 * The instructions have said *everything here adds; nothing here edits or
 * deletes* since M8, and it was never a rule about safety — it is a rule about
 * where an edit belongs. The ledger's edits are app-side because the app has a
 * screen for each of them, built around what the app itself discovered: the
 * debt review queue, the splitter, the funding link. **A declared format's rows
 * have no screen** — `#/formats` edits the declaration (D-219) and never a row,
 * so a conversation is the only place one gets written, corrected or taken
 * back. A row nobody can correct from the only place it can be written is a row
 * that stops being true the first time a label is misread.
 *
 * `declare_format` is the other half, added by U2b: a format comes into
 * existence from the conversation the columns were worked out in, rather than
 * from a file somebody carries across. **It creates and never alters** — a
 * format that already exists is changed in the editor, where the plan is drawn
 * against the rows the table already holds.
 *
 * The protections are the ones every write here already has: a dry run by
 * default (rows themselves write on the first call since D-573), a `.bak`
 * before the commit, the whole batch or nothing.
 */

import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { type OpenDocument } from '../../document.ts'
import { resolve } from '../../formatLookup.ts'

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

/** What `computed` is (D-334; named `derived` before M33 U3a). */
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
  document: OpenDocument,
  name: string,
  work: (declaration: FormatDeclaration) => T,
): string | T {
  const resolved = resolve(document, name)
  return 'refusal' in resolved ? resolved.refusal : work(resolved.declaration)
}
