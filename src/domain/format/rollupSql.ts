/** A rollup's query: its rows, a derived column's value among them, folded over a range of dates. Moved from ddl.ts so the DDL never imports the derived columns that import it (M67 U9, DUP-25). */

import { moneyColumnNames, ROW_ID_COLUMN, storedColumnsOf, tableNameFor, type ColumnDeclaration, type FormatDeclaration } from './declaration.ts'
import { filterMembers, type AggregateFilter } from './aggregate.ts'
import { type Weekday } from './clock.ts'
import { derivedSelectSql } from './derived.ts'
import type { RollupDeclaration } from './rollup.ts'
import { filterConditionSql, undecidable } from './ddl.ts'
import { quoteIdentifier } from './sqlText.ts'

/* ------------------------------------------------------------- a rollup */

/** The months a rollup is asked for, both ends included, as `YYYY-MM`. */
export interface RollupRange {
  readonly from?: string | undefined
  readonly to?: string | undefined
  /** `YYYY-MM-DD`, for a filter that reads the day (D-472) — the asking runtime's. */
  readonly today?: string | undefined
  /** The document's first day of the week, for `this week` (D-528) — Monday when not said. */
  readonly weekStart?: Weekday | undefined
}

/**
 * A rollup as one `GROUP BY` (M25 E2, D-271) — the aliases are
 * `RollupQueryRow`'s.
 *
 * Grouped by the month, the link and, for money, the currency: a sum across
 * two currencies is not a figure. A row a filter cannot decide is kept in its
 * group and counted as `silent`, as is a row with nothing to fold, so the group
 * can say it is unchecked rather than quietly smaller (D-138). One hop for a
 * filter is a `LEFT JOIN` onto the linked table, and a link that is empty
 * leaves the hop's column `NULL` — undecided, and so silent, too.
 *
 * Every identifier comes from a declaration `rollupRejection` passed, and the
 * members and months are bound parameters; nothing a person typed is spliced.
 */
export function rollupQuerySql(
  declaration: FormatDeclaration,
  each: RollupDeclaration,
  neighbours: readonly FormatDeclaration[],
  range: RollupRange = {},
): { readonly sql: string; readonly params: readonly (string | number)[] } {
  const row = (name: string): string => `"row".${quoteIdentifier(name)}`
  const params: (string | number)[] = []

  const periods = [each.period.column, ...(each.period.fallback === undefined ? [] : [each.period.fallback])]
  const basis = periods.length === 1 ? row(periods[0] ?? '') : `COALESCE(${periods.map(row).join(', ')})`
  const period = each.period.truncate ? `substr(${basis}, 1, 7)` : basis

  const figure = declaration.columns.find((column) => column.name === each.of)
  const money = figure?.type === 'money'
  // A derived figure is read off the rows its view's SQL makes (M29 U4,
  // D-335): the same `SELECT`, so the hours a rollup sums are the hours each
  // row shows.
  const worked =
    figure === undefined && each.of !== '' && (declaration.derived ?? []).some((one) => one.name === each.of)
      ? derivedSelectSql(declaration, neighbours.filter((one) => one.name !== declaration.name), true, range.today)
      : undefined
  const figureSql =
    figure !== undefined
      ? row(money ? moneyColumnNames(figure).minor : figure.name)
      : worked !== undefined
        ? row(each.of)
        : undefined
  const currency = money && figure !== undefined ? row(moneyColumnNames(figure).currency) : 'NULL'

  const joins: string[] = []
  const deciders: { readonly sql: string; readonly filter: AggregateFilter; readonly members: readonly (string | number)[] }[] = []
  for (const filter of each.where) {
    const [first = '', second] = filter.column.split('.')
    let column: ColumnDeclaration | undefined
    let sql: string
    if (second === undefined) {
      column = declaration.columns.find((one) => one.name === first)
      // A money column's figure is its minor units, which is what is empty.
      sql = row(column === undefined ? first : (storedColumnsOf(column)[0] ?? first))
    } else {
      const link = declaration.columns.find((one) => one.name === first)
      const target =
        link?.target === declaration.name ? declaration : neighbours.find((one) => one.name === link?.target)
      column = target?.columns.find((one) => one.name === second)
      const alias = quoteIdentifier(`hop_${first}`)
      if (!joins.some((each) => each.includes(alias)) && target !== undefined) {
        joins.push(
          `LEFT JOIN ${quoteIdentifier(tableNameFor(target))} AS ${alias} ON ${alias}.${quoteIdentifier(ROW_ID_COLUMN)} = ${row(first)}`,
        )
      }
      sql = `${alias}.${quoteIdentifier(column === undefined ? second : (storedColumnsOf(column)[0] ?? second))}`
    }
    deciders.push({
      sql,
      filter,
      members: filterMembers(filter).map((member) =>
        column?.type === 'boolean' ? (member === 'true' ? 1 : 0) : member,
      ),
    })
  }

  // D-260's `is` keeps an empty cell, as silent; `is not` takes it, and an
  // empty test decides it (M36 U04, D-380).
  const where: string[] = []
  for (const decider of deciders) {
    where.push(filterConditionSql(decider.sql, decider.filter, decider.members.map(() => '?'), true, range.today, range.weekStart))
    params.push(...decider.members)
  }
  if (range.from !== undefined) {
    where.push(`${period} >= ?`)
    params.push(range.from)
  }
  if (range.to !== undefined) {
    where.push(`${period} <= ?`)
    params.push(range.to)
  }

  const silentWhen = [
    ...(figureSql === undefined ? [] : [`${figureSql} IS NULL`]),
    ...deciders.filter((decider) => undecidable(decider.filter)).map((decider) => `${decider.sql} IS NULL`),
  ]
  const silent = silentWhen.length === 0 ? '0' : silentWhen.join(' OR ')
  const fold =
    figureSql === undefined
      ? 'NULL'
      : each.kind === 'SUM'
        ? `SUM(${figureSql})`
        : each.kind === 'AVERAGE'
          ? `AVG(${figureSql})`
          : each.kind === 'MINIMUM'
            ? `MIN(${figureSql})`
            : each.kind === 'MAXIMUM'
              ? `MAX(${figureSql})`
              : 'NULL'
  const by = each.by === undefined ? 'NULL' : row(each.by)
  const id = row(ROW_ID_COLUMN)

  const sql = [
    `SELECT ${period} AS "period", ${by} AS "by", ${currency} AS "currency",`,
    `       ${fold} AS "figure", COUNT(*) AS "rows",`,
    `       SUM(CASE WHEN ${silent} THEN 1 ELSE 0 END) AS "silent",`,
    `       MIN(CASE WHEN ${silent} THEN ${id} END) AS "silent_row"`,
    `  FROM ${worked === undefined ? quoteIdentifier(tableNameFor(declaration)) : `(${worked})`} AS "row"`,
    ...joins.map((join) => `  ${join}`),
    ...(where.length === 0 ? [] : [` WHERE ${where.join('\n   AND ')}`]),
    ` GROUP BY 1, 2, 3`,
    ` ORDER BY 1, 2, 3`,
  ].join('\n')
  return { sql, params }
}
