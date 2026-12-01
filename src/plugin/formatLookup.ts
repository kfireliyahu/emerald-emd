/**
 * **The one way the plugin finds a format by name, and refuses** (M67 U8, DUP-8).
 *
 * Every tool that names a format goes through here — as `document.format(name)`,
 * the plugin `Document`'s method (M67 U10, D-667) — so every one refuses the same
 * three things: a name the document does not declare, a format this build cannot
 * read, and a table that does not match its declaration — which the app reconciles
 * on open and this plugin deliberately never does. Written five times before, and
 * three of the copies (arranging views, a dashboard and its blocks) skipped the
 * last two checks and served an unsettled table.
 */

import type { Database } from 'sql.js'

import { listFormats, planFor, unreadableFormats } from '@/data/repositories/formatRepository.ts'
import type { Format } from '@/domain/format/format.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { formatNamed, type FormatNamed } from '@/domain/format/named.ts'
import { planIsSettled, type ReconcilePlan } from '@/domain/format/reconcile.ts'

import { plural, verb } from './format.ts'

/** The format, or the sentence that refuses it. */
export type Resolved = FormatNamed

/**
 * A declared, readable, settled format by name. `declared` is the document's
 * formats when the caller has them already; the path is only for the sentence
 * that says a document declares none yet.
 */
export function resolve(
  document: { readonly db: Database; readonly path: string },
  name: string,
  declared: readonly Format[] = listFormats(document.db),
): Resolved {
  if (!declared.some((one) => one.name === name)) {
    const unreadable = unreadableFormats(document.db).find((one) => one.name === name)
    if (unreadable !== undefined) {
      return { refusal: `This document declares ${name}, but ${unreadable.reason}` }
    }
    if (declared.length === 0) {
      return {
        refusal:
          `${document.path} declares no formats yet. Work out the columns with the user — what ` +
          'one row is, what they will ask of it later, and whether any of its figures relate — ' +
          'and call `declare_format`; it takes a minute. The app has the same thing as a form ' +
          'at `#/formats`.',
      }
    }
  }
  const named = formatNamed(declared, name)
  if ('refusal' in named) return named
  const plan = planFor(document.db, named.format.declaration)
  if (!planIsSettled(plan)) return { refusal: unsettled(named.format.declaration, plan) }
  return named
}

function unsettled(declaration: FormatDeclaration, plan: ReconcilePlan): string {
  const why =
    plan.refusals.length > 0
      ? plan.refusals.map((refusal) => `${refusal.column}: ${refusal.detail}`).join(' ')
      : `${plural(plan.steps.length, 'change')} to its table ${verb(plan.steps.length, 'is', 'are')} outstanding.`
  return (
    `The table behind ${declaration.name} does not match its declaration, so nothing here will ` +
    `touch it. ${why} Open the document in the Emerald app once — it reconciles a declared ` +
    'table on open, and this plugin deliberately never does.'
  )
}
