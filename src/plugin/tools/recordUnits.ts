/** `record_units`: the write half of the unit table (M19 U4a, D-223), beside the development tools. Split from tools/formats.ts (M67 U9). */

import { addUnit, correctUnit, documentCurrency, listUnits, setDocumentCurrency, chosenWeekStart, setDocumentWeekStart } from '@/data/repositories/unitRepository.ts'
import { parseWeekday, weekdayText } from '@/domain/format/clock.ts'
import { parseCurrency } from '@/domain/format/currency.ts'
import { DIMENSIONS, unitRejection, word, type Dimension, type UnitRow } from '@/domain/format/unit.ts'
import { paragraphs, plural, section, table } from '../format.ts'
import { mutatingCall, type Mutation } from '../write.ts'
import { commitArg, ToolInputError, booleanProp, numberProp, requireString, stringProp, PATH_PROP, type PluginTool } from './tool.ts'
import { batchOf, refusalText, type Refused } from './formats/record.ts'

// --- record_units -----------------------------------------------------------

/**
 * How many units one call takes. The same ceiling the column batches use, and
 * for the same reason: a list-taking tool that took one at a time would be a
 * round trip per unit, and round trips are the bill.
 */
const UNITS_MAX = 64

interface UnitPlan {
  readonly adding: readonly UnitRow[]
  readonly correcting: readonly { readonly was: UnitRow; readonly now: UnitRow }[]
  /** The document's currency, when the call chooses or changes it (M29 F3, D-344). */
  readonly currency: { readonly was: string | undefined; readonly now: string } | undefined
  /** The day its weeks start on, when the call chooses or changes it (M53 F6, D-528). */
  readonly weekStart: { readonly was: string | undefined; readonly now: string } | undefined
  readonly refusals: readonly Refused[]
}

/**
 * The word a caller used for a dimension, if it is one this build has.
 *
 * Closed, and handed to a model as an `enum` for the reason every vocabulary in
 * this app is (D-114): a model asked to use an app's vocabulary unaided invents
 * members of it. **Unlike the four reading vocabularies this one is not rows** —
 * a dimension is a thing the engine knows how to be, and a seventh would be
 * code rather than data.
 */
function dimensionOf(offered: unknown): Dimension | undefined {
  return (DIMENSIONS as readonly string[]).includes(String(offered))
    ? (offered as Dimension)
    : undefined
}

function unitMutation(
  offered: readonly Record<string, unknown>[],
  currency?: string | undefined,
  weekStart?: string | undefined,
): Mutation<UnitPlan> {
  return {
    // Whole or not at all, so a refused batch takes no copy of the document to
    // explain that nothing happened (D-217).
    refuses: (plan) => plan.refusals.length > 0,

    plan: (document) => {
      const held = listUnits(document.db)
      const adding: UnitRow[] = []
      const correcting: { was: UnitRow; now: UnitRow }[] = []
      const refusals: Refused[] = []

      offered.forEach((one, index) => {
        const symbol = typeof one['symbol'] === 'string' ? one['symbol'] : ''
        const named = symbol === '' ? 'This entry' : symbol
        const perBase = one['per_base']
        const note = typeof one['note'] === 'string' ? one['note'] : ''
        if (typeof perBase !== 'number') {
          refusals.push({
            index,
            reason: `${named} needs \`per_base\` — how many of the dimension's base unit one of them is.`,
          })
          return
        }

        const was = held.find((each) => each.symbol === symbol)
        if (was !== undefined) {
          // **A correction is a factor and a note and nothing else.** A `tbsp`
          // that became a mass would re-mean every identity that ever converted
          // through it — every figure kept, every figure wrong by a factor, and
          // nothing recording that the meaning moved. That is the reconciler's
          // `UNIT_CHANGED` refusal (D-214) met again in another table.
          const asked = one['dimension']
          if (asked !== undefined && asked !== was.dimension) {
            refusals.push({
              index,
              reason: `${symbol} already measures ${word(was.dimension)} in this document. Changing what a unit measures would re-mean every figure ever converted through it — add a new symbol instead.`,
            })
            return
          }
          const now: UnitRow = { ...was, perBase, note }
          const rejection = unitRejection(now)
          if (rejection !== undefined) refusals.push({ index, reason: rejection })
          else correcting.push({ was, now })
          return
        }

        const dimension = dimensionOf(one['dimension'])
        if (dimension === undefined) {
          refusals.push({
            index,
            reason: `${named} is not in this document yet, so it needs a \`dimension\` — one of ${DIMENSIONS.join(', ')}.`,
          })
          return
        }
        const now: UnitRow = { symbol, dimension, perBase, origin: 'USER', note }
        const rejection = unitRejection(now)
        if (rejection !== undefined) refusals.push({ index, reason: rejection })
        else if (adding.some((each) => each.symbol === symbol)) {
          refusals.push({ index, reason: `${symbol} is in this call twice.` })
        } else adding.push(now)
      })

      // The document's currency, beside its units (M29 F3, D-344).
      let chosen: UnitPlan['currency']
      if (currency !== undefined) {
        const code = parseCurrency(currency)
        if (!code.ok) refusals.push({ index: offered.length, reason: code.error })
        else chosen = { was: documentCurrency(document.db), now: code.value }
      }
      // And the day its weeks start on, the same kind of fact (D-528).
      let week: UnitPlan['weekStart']
      if (weekStart !== undefined) {
        const day = parseWeekday(weekStart)
        if (day === undefined) refusals.push({ index: offered.length, reason: `"${weekStart}" is not a day of the week: say monday, sunday, or another day by name.` })
        else week = { was: chosenWeekStart(document.db), now: weekdayText(day) }
      }

      return { adding, correcting, currency: chosen, weekStart: week, refusals }
    },

    describe: (plan) => {
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'unit')
      return paragraphs(
        `${plural(plan.adding.length, 'unit')} added and ${plural(plan.correcting.length, 'unit')} corrected.`,
        plan.currency === undefined ? undefined : currencyChange(plan.currency),
        plan.weekStart === undefined ? undefined : weekStartChange(plan.weekStart),
        plan.adding.length === 0
          ? undefined
          : section(
              'Added',
              table(
                ['Unit', 'Measures', 'How many of the base', 'Note'],
                plan.adding.map((each) => [
                  each.symbol,
                  word(each.dimension),
                  String(each.perBase),
                  each.note,
                ]),
              ),
            ),
        plan.correcting.length === 0
          ? undefined
          : section(
              'Corrected',
              table(
                ['Unit', 'Was', 'Becomes', 'Note'],
                plan.correcting.map((each) => [
                  each.was.symbol,
                  String(each.was.perBase),
                  String(each.now.perBase),
                  each.now.note,
                ]),
              ),
            ),
        plan.correcting.length === 0
          ? undefined
          : '**Correcting a factor re-judges every claim that converts through it.** No ' +
            'stored figure moves and none is rewritten — a verdict is computed on read, never ' +
            'stored — so what changes is which rows prove and which fail, from the ' +
            'next read onwards.',
      )
    },

    apply: (document, plan) => {
      // **Re-checked here and not only in `describe`.** A commit runs `apply`
      // whatever `refuses` said — the gate decides whether a backup is taken,
      // not whether the work happens — so a mutation that trusted the gate
      // would write half a batch and report the other half as fine. That is
      // D-138 in the write path, and it is the same guard every other mutation
      // in this file makes.
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'unit')

      const now = Date.now()
      for (const unit of plan.adding) {
        addUnit(
          document.db,
          {
            symbol: unit.symbol,
            dimension: unit.dimension,
            perBase: unit.perBase,
            note: unit.note,
          },
          now,
        )
      }
      for (const each of plan.correcting) {
        correctUnit(document.db, each.now.symbol, each.now.perBase, each.now.note)
      }
      if (plan.currency !== undefined) setDocumentCurrency(document.db, plan.currency.now)
      if (plan.weekStart !== undefined) setDocumentWeekStart(document.db, plan.weekStart.now)
      return paragraphs(
        `${plural(plan.adding.length, 'unit')} added and ${plural(plan.correcting.length, 'unit')} corrected.`,
        plan.currency === undefined ? undefined : currencyChange(plan.currency),
        plan.weekStart === undefined ? undefined : weekStartChange(plan.weekStart),
      )
    },
  }
}

/** A currency chosen or changed, in a sentence. */
function currencyChange(change: NonNullable<UnitPlan['currency']>): string {
  if (change.was === change.now) return `The document's currency is already ${change.now}.`
  return change.was === undefined
    ? `The document's currency becomes ${change.now}: a new amount on a screen starts in it.`
    : `The document's currency moves from ${change.was} to ${change.now}. No amount already kept changes.`
}

/** A week start chosen or changed, in a sentence. */
function weekStartChange(change: NonNullable<UnitPlan['weekStart']>): string {
  if (change.was === change.now) return `This document's weeks already start on ${change.now}.`
  return `This document's weeks start on ${change.now}${change.was === undefined ? '' : `, not ${change.was}`}: \`this week\` and \`last week\` name its weeks from there, here and on a screen. No row changes.`
}

/**
 * The write half of the unit table (M19 U4a, D-223).
 *
 * **This tool is why the table is rows rather than an array in the build.** A
 * vocabulary compiled into the binary cannot name a thing a real document
 * measures in, and a missing word should never wait for a release (D-208,
 * D-212). Somebody who buys bread in slices, doses in IU or keeps a 20 ml
 * tablespoon should not be waiting for one.
 */
export const recordUnitsTool: PluginTool = {
  definition: {
    name: 'record_units',
    title: 'Add or correct a unit of measure, or set the currency',
    description:
      'Teach this document a unit it does not know — `slice`, `IU`, a tablespoon that is 20 ml ' +
      'in this kitchen. A unit is what a declared column says its figures are in and what a ' +
      "claim's `in` converts into, so a conversion the document cannot make is a conversion " +
      'this fixes. **The engine converts inside a dimension and never across one**: grams to ' +
      'kilograms is arithmetic, millilitres to grams needs a density, and a density is a column ' +
      'of the format rather than a unit. A symbol the document already has is corrected — its ' +
      'factor and its note, never what it measures. `currency` sets the document’s currency — ' +
      'what a new amount on a screen starts in; a row still names its own. `week_starts_on` is ' +
      'what `this week` counts from (Monday). `formats` lists them. ' +
      'Returns the diff and writes nothing until `commit: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        units: {
          type: 'array',
          description: `One object per unit. Up to ${String(UNITS_MAX)} in a call; none for a setting alone.`,
          items: {
            type: 'object',
            properties: {
              symbol: stringProp(
                'As it is written on a column and after an `in` — `slice`, `µg`, `tbsp`. ' +
                  'Letters and digits, no spaces, no arithmetic. Case matters: mg is not Mg.',
              ),
              dimension: {
                type: 'string',
                enum: [...DIMENSIONS],
                description:
                  'What it measures. Needed for a unit this document has not got, and refused ' +
                  'for one it has.',
              },
              per_base: numberProp(
                "How many of that dimension's base unit one of these is — g, ml, mm, s, kJ, " +
                  'each. A kilogram is 1000. Above zero.',
              ),
              note: stringProp(
                'What it is, or which convention it follows. A tablespoon is 15 ml here and ' +
                  '20 ml in Australia, and this is what tells the next reader which.',
              ),
            },
            required: ['symbol', 'per_base'],
            additionalProperties: false,
          },
        },
        currency: stringProp('The document’s currency, a three-letter code: `ILS`.'),
        week_starts_on: stringProp('A day by name: `sunday`.'),
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const currency = typeof args['currency'] === 'string' ? args['currency'] : undefined
    const weekStart = typeof args['week_starts_on'] === 'string' ? args['week_starts_on'] : undefined
    const settingOnly = currency !== undefined || weekStart !== undefined
    const units = settingOnly && args['units'] === undefined ? [] : batchOf(args, 'units', 'unit')
    if (units.length > UNITS_MAX) {
      throw new ToolInputError(
        `${String(units.length)} units is more than the ${String(UNITS_MAX)} this takes in one call.`,
      )
    }
    return mutatingCall(path, commitArg(args), unitMutation(units, currency, weekStart))
  },
}
