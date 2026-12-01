/** `format_rollup`: a declared rollup's figures. Split from tools/formats.ts (M67 U9). */

import { groupFigureText, rollupText } from '@/domain/format/rollup.ts'
import { formatMoney, money as moneyAmount } from '@/core/money.ts'
import { runRollup } from '@/data/repositories/formatRollupRepository.ts'
import { listFormats } from '@/data/repositories/formatRepository.ts'
import { readDocument } from '../../document.ts'
import { paragraphs, plural, table } from '../../format.ts'
import { ToolInputError, limitArg, optionalString, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { askedOn } from './read.ts'
import { ROWS_DEFAULT, ROWS_MAX, withFormat } from './resolve.ts'

// --- format_rollup ----------------------------------------------------------


/**
 * **Run a rollup** (M25 E2, D-271): the figure a format declares per month and
 * perhaps per link, as a table. The screen's view of the same thing is the
 * format's own page (`#/formats/<name>`), which shows every rollup it has.
 */
export const formatRollupTool: PluginTool = {
  definition: {
    name: 'format_rollup',
    title: 'A rollup of a declared format',
    description:
      'A rollup a format declares, run: a figure per month, and per linked row. `formats` ' +
      'lists them. A month with a row that cannot answer is `unchecked`, naming it; money ' +
      'stays per currency. Reads only.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name.'),
        rollup: stringProp('By name; optional when there is one.'),
        from: stringProp('First month, `YYYY-MM`.'),
        to: stringProp('Last month, `YYYY-MM`.'),
        limit: { type: 'number', description: `Groups. Default ${String(ROWS_DEFAULT)}.` },
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')
    const limit = limitArg(args, ROWS_DEFAULT, ROWS_MAX)
    const from = optionalString(args, 'from')
    const to = optionalString(args, 'to')
    for (const [key, value] of [['from', from], ['to', to]] as const) {
      if (value !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
        throw new ToolInputError(`\`${key}\` is a month, \`YYYY-MM\` — ${value} is not one.`)
      }
    }

    return readDocument(path, (document) =>
      withFormat(document, name, (declaration) => {
        const declared = declaration.rollups ?? []
        if (declared.length === 0) {
          return `${declaration.name} declares no rollup. \`extend_format\` adds one: \`rollups: [{ name, works_out }]\`.`
        }
        const asked = optionalString(args, 'rollup')
        const chosen = asked ?? (declared.length === 1 ? declared[0]?.name : undefined)
        if (chosen === undefined || !declared.some((each) => each.name === chosen)) {
          throw new ToolInputError(
            `${asked === undefined ? `${declaration.name} declares ${plural(declared.length, 'rollup')}; name one` : `${declaration.name} has no rollup called ${asked}`} — ` +
              declared.map((each) => `\`${each.name}\` (${rollupText(each)})`).join(', ') +
              '.',
          )
        }
        const result = runRollup(document.db, declaration, chosen, listFormats(document.db), {
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
          today: askedOn(),
        })
        if (result === undefined) return 'No rollup resolved.'
        const lead = `**${result.rollup.name}** of ${declaration.name} \u2014 \`${rollupText(result.rollup)}\``
        if (result.groups.length === 0) {
          return paragraphs(lead, (from ?? to) === undefined ? 'No row falls in it yet.' : 'No row falls in it in those months.')
        }
        const shown = result.groups.slice(0, limit)
        const byTitle = result.target?.title ?? result.rollup.by ?? ''
        const moneyOf = (minor: number, currency: string): string => formatMoney(moneyAmount(minor, currency))
        const unchecked = result.groups.filter((group) => group.value.kind === 'UNCHECKED').length
        return paragraphs(
          lead,
          table(
            ['Month', ...(result.rollup.by === undefined ? [] : [byTitle]), 'Figure', 'Rows'],
            shown.map((group) => [
              group.period ?? '(no month)',
              ...(result.rollup.by === undefined
                ? []
                : [group.by === undefined ? '(none)' : (result.labels.get(group.by) ?? group.by)]),
              group.value.kind === 'VALUE'
                ? group.value.figures.map((figure) => groupFigureText(figure, moneyOf)).join(' + ')
                : `unchecked \u2014 ${group.value.reason}`,
              String(group.rows),
            ]),
          ),
          result.groups.length > shown.length
            ? `Showing ${String(shown.length)} of ${plural(result.groups.length, 'group')}; \`from\`, \`to\` or \`limit\` shows the rest.`
            : '',
          unchecked === 0 ? '' : `${plural(unchecked, 'group')} ${unchecked === 1 ? 'is' : 'are'} unchecked, and only ${unchecked === 1 ? 'that one' : 'those'}: every other figure is the whole of its month.`,
        )
      }),
    )
  },
}
