/** **What is wrong with a declaration**, every problem at once and each said in the words the declaration is written in: its name, its columns, its identities, aggregates, rollups, rule sets and derived columns. Split from declaration.ts, which keeps the shape and the names (M67 U9, DUP-25). */

import {
  AGGREGATE_KINDS,
  foldsEvery,
  sourceText,
  isEmptyTest,
  isOrdered,
  isWiderFilter,
  filterMembers,
  filterText,
  word as aggregateWord,
  type AggregateDeclaration,
  type AggregateFilter,
} from './aggregate.ts'
import { type RollupDeclaration } from './rollup.ts'
import { EMPTY, type RuleSetDeclaration } from './rule.ts'
import { columnsNamedBy, identityUnitProblem, parseExpression, parseIdentity, type IdentityDeclaration } from './identity.ts'
import { constraintProblem } from './constraint.ts'
import { compileDerived, derivedProblems } from './derived.ts'
import { parseDecimal } from './decimal.ts'
import { parsePercent, PERCENT_PLACES } from './percent.ts'
import { aType, equationPointProblem, pointProblem, pointSide } from './span.ts'
import { CLOCK_REASON, TODAY } from './clock.ts'
import { foundByRejection, foundByText } from './foundBy.ts'
import { SEEDED_UNITS, unitNamed, type UnitTable } from './unit.ts'
import { column, COLUMN_TYPES, type ColumnDeclaration, type ColumnType, CONSTRAINT_LANGUAGE, DECLARATION_LANGUAGE, DERIVED_LANGUAGE, ELSEWHERE_LANGUAGE, ENUMS_LANGUAGE, EVERY_ROW_LANGUAGE, FILE_LANGUAGE, FILTER_LANGUAGE, FILTER_TESTS_LANGUAGE, type FormatDeclaration, FOUND_BY_LANGUAGE, isChoiceType, isLinkType, isListType, LANGUAGE_6_TYPES, LATEST_DERIVED_LANGUAGE, LATEST_LANGUAGE, LINKS_LANGUAGE, MAX_SCALE, nameRejection, NUMERIC_TYPES, numericName, ONE_PER_LANGUAGE, ORDER_TYPES, OWNED_LANGUAGE, PERCENT_LANGUAGE, resolveName, ROLLUP_LANGUAGE, ROW_ID_COLUMN, RULE_LANGUAGE, storedColumnsOf, TIME_AND_SCALE_LANGUAGE, TIME_LANGUAGE, UNIQUE_LANGUAGE, UNIQUE_TYPES } from './declaration.ts'
import { Format } from './format.ts'

/**
 * One problem with a declaration, and **which column it is about**.
 *
 * The index rather than the name, because the one case where two problems are
 * genuinely about different columns is the case where the two columns are
 * called the same thing. A name would collapse exactly the collision this
 * reports.
 *
 * `columnIndex` is `undefined` for the format's own problems — its name, its
 * title, its language, its having no columns at all.
 */
/**
 * What a problem about the format as a whole is about (T1, D-237).
 *
 * A column's problem already named its column and an identity's named its
 * identity; the four that are about the declaration itself named nothing,
 * because the one screen that read them had one place to draw them. A walk has
 * four, and *which step can fix this* is a fact the code raising the problem
 * knows and nothing downstream can recover. So it is carried rather than
 * guessed at.
 */
export type FormatAspect = 'LANGUAGE' | 'NAME' | 'TITLE' | 'COLUMNS' | 'IDENTITIES'

export interface DeclarationProblem {
  readonly columnIndex: number | undefined
  /** Which part of the declaration itself, when it is about no column at all. */
  readonly about?: FormatAspect | undefined
  /** The identity it is about, the same way and for the same reason (U3). */
  readonly identityIndex?: number | undefined
  /** The aggregate it is about, the same way again (U4b). */
  readonly aggregateIndex?: number | undefined
  /** The row constraint it is about (M24 U7). */
  readonly constraintIndex?: number | undefined
  /** The rollup it is about (M25 E2). */
  readonly rollupIndex?: number | undefined
  /** The rule set it is about (M25 E4). */
  readonly ruleSetIndex?: number | undefined
  /** The derived column it is about (M29 U3b). */
  readonly derivedIndex?: number | undefined
  readonly message: string
}

/**
 * Everything wrong with a declaration, in reading order.
 *
 * **Every rejection names the thing it is about**, because these are read in
 * three places that cannot ask a follow-up question: a person diffing a file, a
 * model being told its last attempt was wrong, and — since D-219 — a field in an
 * editor, which is the one that needs to know *which* field. That is the whole
 * reason this returns a list and `declarationRejection` is one line over it: a
 * text box can only show the first problem, and a form can show each one beside
 * the control that caused it.
 *
 * `neighbours` are the other formats in the document — a declaration is checked
 * against them, not only against itself. **Whole declarations rather than names
 * since U4b** (D-224), because a link has to be checked against what it points
 * at: that the format exists, that a hop through it reaches a real column, and
 * that an aggregate's source really does point back here. A list of names could
 * answer the first of those three and would have made the other two unsayable.
 */
export function declarationProblems(
  format: Format,
  neighbours: readonly Format[] = [],
  units: UnitTable = SEEDED_UNITS,
): readonly DeclarationProblem[] {
  const problems: DeclarationProblem[] = []
  const existingNames = neighbours.map((each) => each.name)
  // What the rules below judge against is the plain form (M67 U21).
  const declared = neighbours.map((each) => each.declaration)
  const wrong = (message: string, columnIndex?: number): void => {
    problems.push({ columnIndex, message })
  }
  const wrongFormat = (message: string, about: FormatAspect): void => {
    problems.push({ columnIndex: undefined, about, message })
  }
  const wrongIdentity = (message: string, identityIndex: number): void => {
    problems.push({ columnIndex: undefined, identityIndex, message })
  }
  const wrongAggregate = (message: string, aggregateIndex: number): void => {
    problems.push({ columnIndex: undefined, aggregateIndex, message })
  }
  const wrongConstraint = (message: string, constraintIndex: number): void => {
    problems.push({ columnIndex: undefined, constraintIndex, message })
  }
  const wrongRollup = (message: string, rollupIndex: number): void => {
    problems.push({ columnIndex: undefined, rollupIndex, message })
  }
  const wrongRuleSet = (message: string, ruleSetIndex: number): void => {
    problems.push({ columnIndex: undefined, ruleSetIndex, message })
  }

  if (format.declaration.language > DECLARATION_LANGUAGE) {
    wrongFormat(
      `This declaration is written in format language ${format.declaration.language}; this build understands ${DECLARATION_LANGUAGE}. Update the app rather than editing it down.`,
      'LANGUAGE',
    )
  } else if (format.declaration.language < 1) {
    wrongFormat('A declaration needs a format language of at least 1.', 'LANGUAGE')
  }

  const nameProblem = nameRejection(format.name, 'format')
  if (nameProblem !== undefined) wrongFormat(nameProblem, 'NAME')
  else if (existingNames.includes(format.name)) {
    wrongFormat(`This document already has a format called ${format.name}.`, 'NAME')
  }
  if (format.declaration.title.trim() === '') {
    wrongFormat(`The format ${format.name} needs a title.`, 'TITLE')
  }
  if (format.columns.length === 0) {
    wrongFormat(
      `The format ${format.name} declares no columns, so there would be nothing to put in it.`,
      'COLUMNS',
    )
  }

  const seen = new Set<string>([ROW_ID_COLUMN])
  format.columns.forEach((column, index) => {
    const problem = columnRejection(column)
    // A column that is already wrong does not also get to collide: its stored
    // names are not registered, so the next column is judged against the ones
    // that would really be there.
    if (problem !== undefined) {
      wrong(problem, index)
      return
    }
    if (column.unique && format.declaration.language < UNIQUE_LANGUAGE) {
      wrong(
        `${column.name} is unique, which format language ${UNIQUE_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (LANGUAGE_6_TYPES.has(column.type) && format.declaration.language < TIME_AND_SCALE_LANGUAGE) {
      wrong(
        `${column.name} is a ${column.type}, which format language ${TIME_AND_SCALE_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'links' && format.declaration.language < LINKS_LANGUAGE) {
      wrong(
        `${column.name} links several rows, which format language ${LINKS_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'percent' && format.declaration.language < PERCENT_LANGUAGE) {
      wrong(
        `${column.name} is a percent, which format language ${PERCENT_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'enums' && format.declaration.language < ENUMS_LANGUAGE) {
      wrong(
        `${column.name} holds several of a list, which format language ${ENUMS_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'elsewhere' && format.declaration.language < ELSEWHERE_LANGUAGE) {
      wrong(
        `${column.name} names a row in another document, which format language ${ELSEWHERE_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'file' && format.declaration.language < FILE_LANGUAGE) {
      wrong(
        `${column.name} is a file on this computer, which format language ${FILE_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (column.type === 'time' && format.declaration.language < TIME_LANGUAGE) {
      wrong(
        `${column.name} is a time of day, which format language ${TIME_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    // A link is checked against the document rather than against itself, which
    // is why it is here and not in `columnRejection` (U4b, D-224).
    if (isLinkType(column.type)) {
      const target = column.target ?? ''
      if (target !== format.name && !existingNames.includes(target)) {
        wrong(
          existingNames.length === 0
            ? `${column.name} points at ${target}, and this document declares no format called that.`
            : `${column.name} points at ${target}, and this document declares ${existingNames.join(', ')}.`,
          index,
        )
        return
      }
    }
    if (column.foundBy !== undefined) {
      if (format.declaration.language < FOUND_BY_LANGUAGE) {
        wrong(
          `${column.name} is found by ${foundByText(column.foundBy)}, which format language ${FOUND_BY_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
          index,
        )
        return
      }
      const pointed =
        column.target === format.name
          ? format.declaration
          : neighbours.find((each) => each.name === column.target)?.declaration
      const found = foundByRejection(column, column.foundBy, format.declaration, pointed)
      if (found !== undefined) {
        wrong(found, index)
        return
      }
    }

    for (const stored of storedColumnsOf(column)) {
      if (seen.has(stored)) {
        wrong(
          stored === column.name
            ? `Two columns are called ${stored}.`
            : `The column ${column.name} would store itself as ${stored}, and something else is already called that.`,
          index,
        )
        return
      }
      seen.add(stored)
    }
  })

  // **The identities are judged against the columns as declared**, not against
  // the table: a format being written for the first time has no table, and an
  // identity naming a column three lines below it is the ordinary case.
  const named = new Set<string>()
  format.declaration.identities.forEach((each, index) => {
    const problem = identityRejection(each, format.declaration, declared, units, format.declaration.aggregates)
    if (problem !== undefined) {
      wrongIdentity(problem, index)
      return
    }
    if (named.has(each.name)) {
      wrongIdentity(`Two claims are called ${each.name}.`, index)
      return
    }
    named.add(each.name)
  })

  // The aggregates, judged the same way and against the same neighbours. They
  // come after the identities because an identity may name one, and a reader
  // following a problem list reads them in the order the format declares them.
  const folded = new Set<string>()
  format.declaration.aggregates.forEach((each, index) => {
    if (each.where !== undefined && format.declaration.language < FILTER_LANGUAGE) {
      wrongAggregate(
        `The total ${each.name} says where, which format language ${FILTER_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (each.where !== undefined && isWiderFilter(each.where) && format.declaration.language < FILTER_TESTS_LANGUAGE) {
      wrongAggregate(
        `The total ${each.name} says where ${filterText(each.where)}, which format language ${FILTER_TESTS_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (foldsEvery(each.over) && format.declaration.language < EVERY_ROW_LANGUAGE) {
      wrongAggregate(
        `The total ${each.name} folds every row of ${each.over.format}, which format language ${EVERY_ROW_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (isOrdered(each.kind) && format.declaration.language < LATEST_LANGUAGE) {
      wrongAggregate(
        `The total ${each.name} is a ${aggregateWord(each.kind)}, which format language ${LATEST_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    const problem = aggregateRejection(each, format.declaration, declared, units)
    if (problem !== undefined) {
      wrongAggregate(problem, index)
      return
    }
    if (folded.has(each.name)) {
      wrongAggregate(`Two aggregates are called ${each.name}.`, index)
      return
    }
    if (format.columns.some((column) => column.name === each.name)) {
      wrongAggregate(
        `The total ${each.name} is called the same thing as a column of this format, so a claim naming it would mean two things.`,
        index,
      )
      return
    }
    folded.add(each.name)
  })

  // The row constraints, against the columns as declared — a renamed column
  // is a refusal here rather than a trigger naming a column that is gone.
  const constraints = format.declaration.constraints ?? []
  const written = new Set<string>()
  constraints.forEach((each, index) => {
    if (format.declaration.language < CONSTRAINT_LANGUAGE) {
      wrongConstraint(
        `This format has a row constraint, which format language ${CONSTRAINT_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    if (each.kind === 'ONE_PER' && format.declaration.language < ONE_PER_LANGUAGE) {
      wrongConstraint(
        `"one row per" is a constraint format language ${ONE_PER_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    const problem = constraintProblem(each, format.columns)
    if (problem !== undefined) {
      wrongConstraint(problem, index)
      return
    }
    const key = JSON.stringify([each.kind, each.columns, each.when, each.is, each.only, each.sign])
    if (written.has(key)) {
      wrongConstraint('The same constraint is declared twice.', index)
      return
    }
    written.add(key)
  })

  // The rollups, against this format's own columns and one hop through its
  // links (D-271). A name is shared with nothing else the format declares,
  // since a view and a column called the same would be one word for two things.
  const rolled = new Set<string>()
  ;(format.declaration.rollups ?? []).forEach((each, index) => {
    if (format.declaration.language < ROLLUP_LANGUAGE) {
      wrongRollup(
        `The rollup ${each.name} is something format language ${ROLLUP_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    const wider = each.where.find(isWiderFilter)
    if (wider !== undefined && format.declaration.language < FILTER_TESTS_LANGUAGE) {
      wrongRollup(
        `The rollup ${each.name} says where ${filterText(wider)}, which format language ${FILTER_TESTS_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    const problem = rollupRejection(each, format.declaration, declared)
    if (problem !== undefined) {
      wrongRollup(problem, index)
      return
    }
    if (rolled.has(each.name)) {
      wrongRollup(`Two rollups are called ${each.name}.`, index)
      return
    }
    if (
      format.columns.some((column) => column.name === each.name) ||
      format.declaration.aggregates.some((aggregate) => aggregate.name === each.name)
    ) {
      wrongRollup(
        `The rollup ${each.name} is called the same thing as a column or an aggregate of this format.`,
        index,
      )
      return
    }
    rolled.add(each.name)
  })

  // The rule sets (M25 E4, D-273), against this format's own columns and the
  // target's. A name is shared with nothing else the format declares.
  const ruled = new Set<string>()
  ;(format.declaration.ruleSets ?? []).forEach((each, index) => {
    if (format.declaration.language < RULE_LANGUAGE) {
      wrongRuleSet(
        `The rule set ${each.name} is something format language ${RULE_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    // A rule set has said `is empty` since 12; `not` and `one of` are 19's.
    const wider = each.where.find((filter) => filter.not === true || filter.oneOf !== undefined)
    if (wider !== undefined && format.declaration.language < FILTER_TESTS_LANGUAGE) {
      wrongRuleSet(
        `The rule set ${each.name} says where ${filterText(wider)}, which format language ${FILTER_TESTS_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        index,
      )
      return
    }
    const problem = ruleSetRejection(each, format.declaration, declared)
    if (problem !== undefined) {
      wrongRuleSet(problem, index)
      return
    }
    if (ruled.has(each.name)) {
      wrongRuleSet(`Two rule sets are called ${each.name}.`, index)
      return
    }
    if (
      format.columns.some((column) => column.name === each.name) ||
      format.declaration.aggregates.some((aggregate) => aggregate.name === each.name) ||
      (format.declaration.rollups ?? []).some((rollup) => rollup.name === each.name)
    ) {
      wrongRuleSet(
        `The rule set ${each.name} is called the same thing as a column, an aggregate or a rollup of this format.`,
        index,
      )
      return
    }
    ruled.add(each.name)
  })

  // Which pack owns it (M25 E5, D-269): a language that can say so, and
  // columns the format has.
  const owner = format.declaration.owner
  if (owner !== undefined) {
    if (format.declaration.language < OWNED_LANGUAGE) {
      wrongFormat(
        `The format ${format.name} says the ${owner.pack} pack owns it, which is something format language ${OWNED_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        'LANGUAGE',
      )
    } else if (owner.pack.trim() === '' || owner.written.trim() === '') {
      wrongFormat(
        `The format ${format.name} says a pack owns it without saying which, or where its rows are written instead.`,
        'NAME',
      )
    } else {
      const stray = owner.columns.find((name) => !format.columns.some((each) => each.name === name))
      if (stray !== undefined) {
        wrongFormat(`The format ${format.name} says ${stray} is its pack's column, and has no column by that name.`, 'COLUMNS')
      }
    }
  }

  // The derived columns (M29 U3b, D-334): parsed, typed and compiled, so one
  // that would not make a view is refused here rather than missing later.
  if ((format.declaration.derived ?? []).length > 0 && format.declaration.language < DERIVED_LANGUAGE) {
    problems.push({
      columnIndex: undefined,
      derivedIndex: 0,
      message: `A computed column is something format language ${DERIVED_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
    })
  } else {
    const picks = new Set(
      format.declaration.aggregates.filter((each) => each.kind === 'LATEST' || each.kind === 'EARLIEST').map((each) => each.name),
    )
    if (picks.size > 0 && format.declaration.language < LATEST_DERIVED_LANGUAGE) {
      ;(format.declaration.derived ?? []).forEach((each, index) => {
        const parsed = parseExpression(each.expression)
        if ('problem' in parsed) return
        const picked = columnsNamedBy({ left: parsed, right: parsed }).find((name) => picks.has(name))
        if (picked === undefined) return
        problems.push({
          columnIndex: undefined,
          derivedIndex: index,
          message: `The computed column ${each.name} names ${picked}, a total that picks one row, which format language ${LATEST_DERIVED_LANGUAGE} says and this declaration's ${format.declaration.language} cannot.`,
        })
      })
    }
    for (const problem of derivedProblems(format.declaration, declared, units)) {
      problems.push({ columnIndex: undefined, derivedIndex: problem.index, message: problem.message })
    }
  }

  // H3: a format with nothing that must hold is allowed, and **since M38 U5 it
  // is the default** — it needs no flag saying so (D-345's prompt is gone). A
  // declaration that says nothing adds up *and* declares an identity is still
  // refused: one or the other.
  if (format.declaration.identities.length > 0 && format.declaration.nothingMustHold) {
    wrongFormat(
      `The format ${format.name} says it makes no claim and then declares ${format.declaration.identities.length === 1 ? 'a claim' : `${format.declaration.identities.length} claims`}. One or the other.`,
      'IDENTITIES',
    )
  }

  return problems
}

/**
 * One identity's own rules: a name, an equation that parses, and columns that
 * exist and hold numbers.
 *
 * **Every column is checked against the declaration it arrived in**, which is
 * what makes a renamed column a refusal rather than a silent `unchecked` on
 * every row for the rest of the format's life. That is the one failure mode an
 * identity has that a `CHECK` does not: it is evaluated later, somewhere else,
 * against data nobody is looking at.
 */
/**
 * A name's column type, through one hop as `resolveName` reads it — what
 * `pointProblem` asks of a date, a time or an instant (M29 U4, D-335).
 */
function pointTypeOf(
  self: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[],
): (name: string) => ColumnType | undefined {
  return (name) => {
    const resolved = resolveName(name, self, neighbours)
    return 'problem' in resolved ? undefined : resolved.column.type
  }
}

function identityRejection(
  identity: IdentityDeclaration,
  self: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[] = [],
  units: UnitTable = SEEDED_UNITS,
  /**
   * Names that are not columns but are numbers all the same — this format's
   * aggregates (U4b).
   *
   * **This is the line that makes an aggregate worth declaring.** A figure the
   * engine worked out across a link is a figure an identity can be written
   * about: `total_kcal / servings = per_serving_kcal` is the sentence a recipe
   * card prints, and until an aggregate could be named here it was a number the
   * app computed and nobody checked.
   */
  computed: readonly { readonly name: string; readonly unit: string | undefined }[] = [],
): string | undefined {
  const nameProblem = nameRejection(identity.name, 'identity')
  if (nameProblem !== undefined) return nameProblem

  const equation = parseIdentity(identity.expression)
  if ('problem' in equation) return `The claim ${identity.name}: ${equation.problem}`

  const names = columnsNamedBy(equation)
  // Today is a question's, never a claim's (M49 U2, D-472).
  if (names.includes(TODAY)) return `The claim ${identity.name} names ${TODAY}, and ${CLOCK_REASON}.`
  if (names.length === 0) {
    return `The claim ${identity.name} names no column, so it says the same thing about every row.`
  }

  // The columns an `in` is judged against — the format's own, plus a stand-in
  // per resolved name so a hop and an aggregate carry their units too (U4a).
  const forUnits: ColumnDeclaration[] = [...self.columns]

  for (const name of names) {
    const computedOne = computed.find((each) => each.name === name)
    if (computedOne !== undefined) {
      forUnits.push(column(name, 'real', { unit: computedOne.unit }))
      continue
    }
    const resolved = resolveName(name, self, neighbours)
    if ('problem' in resolved) return `The claim ${identity.name} ${resolved.problem}`
    const numeric = numericName(`The claim ${identity.name}`, name, resolved.column, forUnits)
    if (numeric !== undefined) return numeric
  }

  // Every `in` it asks for, judged against the units this document knows (U4a,
  // D-223). Here rather than in the evaluator for the reason the column check
  // above is here: an identity is judged later, somewhere else, against rows
  // nobody is looking at, and `weight in g` where `weight` is millilitres is
  // wrong on every row that will ever be typed.
  // A date, a time or an instant is a point, and the one thing it does is
  // `end - start` with another of its kind (M29 U4, D-335).
  // A claim may hold two dates, a side moved by whole days (D-471).
  const typeOf = pointTypeOf(self, neighbours)
  const pointed = equationPointProblem(equation.left, equation.right, typeOf)
  if (pointed !== undefined) return `The claim ${identity.name}: ${pointed}`
  if (identity.tolerance.kind === 'RELATIVE' && pointSide(equation.left, typeOf) !== undefined) {
    return `The claim ${identity.name} holds two points, and how far apart they may be is a number of days, not a percent.`
  }

  const unitProblem = identityUnitProblem(equation, forUnits, units)
  if (unitProblem !== undefined) return `The claim ${identity.name}: ${unitProblem}`

  const tolerance = identity.tolerance
  const amount = tolerance.kind === 'ABSOLUTE' ? tolerance.amount : tolerance.percent
  if (!Number.isFinite(amount) || amount < 0) {
    return `The claim ${identity.name} has a tolerance that is not a number at or above zero.`
  }

  return undefined
}

/**
 * One aggregate's own rules (U4b, D-224).
 *
 * **The source has to point back here, and that is the check worth having.** An
 * aggregate over `recipe_line` summing through a column that points at
 * `ingredient` would fold every line of every recipe into one total, silently,
 * and the figure would look entirely plausible. So the column is resolved, its
 * type is checked, and *what it points at* is compared with the format being
 * declared — which is the one thing a list of format names could never have
 * answered, and the reason `neighbours` carries declarations.
 */
export function aggregateRejection(
  each: AggregateDeclaration,
  self: Pick<FormatDeclaration, 'name' | 'columns'> & Partial<Pick<FormatDeclaration, 'aggregates' | 'derived'>>,
  neighbours: readonly FormatDeclaration[] = [],
  units: UnitTable = SEEDED_UNITS,
): string | undefined {
  const nameProblem = nameRejection(each.name, 'aggregate')
  if (nameProblem !== undefined) return nameProblem

  if (!(AGGREGATE_KINDS as readonly string[]).includes(each.kind)) {
    return `The total ${each.name} is a ${String(each.kind)}, which is not one of ${AGGREGATE_KINDS.join(', ')}.`
  }

  const source: (Pick<FormatDeclaration, 'name' | 'columns'> & Partial<Pick<FormatDeclaration, 'aggregates' | 'derived'>>) | undefined =
    each.over.format === self.name
      ? self
      : neighbours.find((one) => one.name === each.over.format)
  if (source === undefined) {
    return `The total ${each.name} runs over ${each.over.format}, and this document declares no format called that.`
  }

  // **Every row, said on purpose** (M34 U4, D-397): `every course` names no
  // link, so there is no link to check — and the fold the check below exists
  // to stop happening by accident is the one this asks for in a word.
  const over = each.over.column
  if (over !== undefined) {
    const link = source.columns.find((one) => one.name === over)
    if (link === undefined) {
      return `The total ${each.name} runs over ${each.over.format}.${over}, and ${each.over.format} has no such column.`
    }
    // A `links` column is gathered by too (M27 U2, D-300): the rows whose list
    // holds this one — still one hop, from each of them to this row.
    if (!isLinkType(link.type)) {
      return `The total ${each.name} gathers rows by ${each.over.format}.${over}, which is a ${link.type} rather than a link, so it names no row of this format.`
    }
    if (link.target !== self.name) {
      return `The total ${each.name} gathers rows by ${each.over.format}.${over}, which points at ${link.target ?? 'nothing'} rather than at ${self.name}. Every row of ${each.over.format} would be folded into every row of this format — write \`every ${each.over.format}\` if that is what you mean.`
    }
  }

  if (each.where !== undefined) {
    const problem = filterRejection(each, source, neighbours)
    if (problem !== undefined) return problem
  }

  const orderProblem = orderRejection(each, source)
  if (orderProblem !== undefined) return orderProblem

  if (each.kind === 'COUNT') {
    if (each.expression.trim() !== '') {
      return `The total ${each.name} counts rows, so it has nothing to work out on each one. Take the expression out, or make it a sum.`
    }
    if (each.unit !== undefined) {
      return `The total ${each.name} counts rows, and a count of rows is in rows. Leave the unit out.`
    }
    return undefined
  }

  const expression = parseExpression(each.expression)
  if ('problem' in expression) return `The total ${each.name}: ${expression.problem}`

  // **In the source's vocabulary, not this format's.** The expression runs on a
  // line rather than on the recipe, and an author who wrote `servings` into it
  // meant a column of the wrong format — which is a sentence worth printing
  // rather than a name that silently never resolves.
  const names = columnsNamedBy({ left: expression, right: expression })
  if (names.length === 0) {
    return `The ${aggregateWord(each.kind)} ${each.name} names no column of ${each.over.format}, so it would be the same figure on every row.`
  }
  const forUnits: ColumnDeclaration[] = [...source.columns]
  for (const name of names) {
    if (name === TODAY) return `The total ${each.name} names ${TODAY}: a total is what a claim reads, and ${CLOCK_REASON}.`
    // **A worked-out column folds as one the row stores** (M29 F7, D-334): the
    // rows show `earned`, so a total of it is the sum of what they show. A
    // rollup has folded one since U4 (D-335); this is the aggregate agreeing.
    const worked = workedOutOf(name, source, neighbours, units)
    if (worked !== undefined) {
      if ('problem' in worked) return `The total ${each.name} folds ${name}, which ${worked.problem}`
      forUnits.push(worked.column)
      continue
    }
    const resolved = resolveName(name, source, neighbours)
    if ('problem' in resolved) {
      return `The total ${each.name} ${resolved.problem.replace('this format', each.over.format)}`
    }
    const numeric = numericName(`The total ${each.name}`, name, resolved.column, forUnits)
    if (numeric !== undefined) return numeric
  }

  const pointed = pointProblem(expression, pointTypeOf(source, neighbours))
  if (pointed !== undefined) return `The total ${each.name}: ${pointed}`

  const unitProblem = identityUnitProblem(
    { left: expression, right: expression },
    forUnits,
    units,
  )
  if (unitProblem !== undefined) return `The total ${each.name}: ${unitProblem}`

  if (each.unit !== undefined && unitNamed(units, each.unit) === undefined) {
    return `The total ${each.name} is in ${each.unit}, which is not a unit this document knows. Add it, or say what it is in a unit this document has.`
  }

  return undefined
}

/**
 * A derived column of the rows a total gathers, as the column it would be if
 * the rows stored it — money, or a figure in what it comes out in — or why it
 * cannot be folded. `undefined` when the name is not one (M29 F7).
 */
function workedOutOf(
  name: string,
  source: Pick<FormatDeclaration, 'name' | 'columns'> & Partial<Pick<FormatDeclaration, 'aggregates' | 'derived'>>,
  neighbours: readonly FormatDeclaration[],
  units: UnitTable,
): { readonly column: ColumnDeclaration } | { readonly problem: string } | undefined {
  if (name.includes('.') || source.columns.some((one) => one.name === name)) return undefined
  if (!(source.derived ?? []).some((one) => one.name === name)) return undefined
  const { compiled, problems } = compileDerived(
    { name: source.name, columns: source.columns, aggregates: source.aggregates ?? [], derived: source.derived ?? [] },
    neighbours.filter((one) => one.name !== source.name),
    units,
  )
  const found = compiled.find((one) => one.declaration.name === name)
  if (found === undefined) {
    const at = (source.derived ?? []).findIndex((one) => one.name === name)
    const own = problems.find((one) => one.index === at) ?? problems[0]
    return { problem: `is a computed column that does not compute: ${own?.message ?? 'it does not compile.'}` }
  }
  if (found.clock) return { problem: `reads ${TODAY}: a total is what a claim reads, and ${CLOCK_REASON}.` }
  return {
    column:
      found.type.kind === 'MONEY'
        ? column(name, 'money')
        : found.type.kind === 'DATE'
          ? column(name, 'date')
          : column(name, 'real', { unit: found.type.unit }),
  }
}

/**
 * What a `latest` or `earliest` picks by (M25 E3, D-272): a column of the
 * source's own row — never a hop, which would be ordering by a second table —
 * of a type whose stored values sort the way they mean. Every other kind folds
 * every row, and an order on one would be a word that changes nothing.
 */
function orderRejection(
  each: AggregateDeclaration,
  source: Pick<FormatDeclaration, 'name' | 'columns'>,
): string | undefined {
  if (!isOrdered(each.kind)) {
    return each.by === undefined
      ? undefined
      : `The total ${each.name} is a ${aggregateWord(each.kind)}, which folds every row, so there is nothing for "by ${each.by}" to do. Only latest and earliest pick by an order.`
  }
  const kind = aggregateWord(each.kind)
  if (each.by === undefined || each.by.trim() === '') {
    return `The total ${each.name} is the ${kind} row of ${each.over.format}, and says by what. Name the column that orders them — ${sourceText(each.over)} by as_of.`
  }
  if (each.by.includes('.')) {
    return `The total ${each.name} picks by ${each.by}, which reaches through a link. It picks by a column of ${each.over.format}'s own rows, and no further.`
  }
  const order = source.columns.find((column) => column.name === each.by)
  if (order === undefined) {
    return `The total ${each.name} picks by ${each.by}, and ${each.over.format} has no such column.`
  }
  if (!ORDER_TYPES.has(order.type)) {
    return `The total ${each.name} picks by ${each.by}, which is a ${order.type}. The ${kind} is by a date, a month, an instant or an integer.`
  }
  return undefined
}

/**
 * An aggregate's filter against its source (M24 U8, D-260): one enum or boolean,
 * of the source row or one hop through its link, and a member it really has.
 *
 * **A member the column does not have is the refusal worth having.** `OUTFLOW`
 * spelled `OUTFLOWS` would match no row, and a sum of no rows is zero — a
 * figure, not a complaint, and the one an identity would then fail on for a
 * reason nobody could find.
 */
function filterRejection(
  each: AggregateDeclaration,
  source: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[],
): string | undefined {
  if (each.where === undefined) return undefined
  if (each.where.clock !== undefined) {
    return `The total ${each.name} says where ${filterText(each.where)}: a total is what a claim reads, and ${CLOCK_REASON}.`
  }
  return filterProblem(`The total ${each.name}`, each.where, source, neighbours)
}

/** One filter against the format whose rows it decides — an aggregate's source, or a rollup's own. */
function filterProblem(
  who: string,
  filter: AggregateFilter,
  source: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[],
): string | undefined {
  const text = `where ${filterText(filter)}`
  if (filter.column.split('.').length > 2) {
    return `${who} says ${text}, which reaches two hops. A filter reads the row, or one hop through its link, and no further.`
  }
  const resolved = resolveName(filter.column, source, neighbours)
  if ('problem' in resolved) {
    return `${who}'s filter ${resolved.problem.replace('this format', source.name)}`
  }
  const decider = resolved.column
  // A window around today is a date's (D-472) — a computed date's too, which
  // only the row's own SQL can say, so a filter here names a typed one.
  if (filter.clock !== undefined) {
    return decider.type === 'date'
      ? undefined
      : `${who} says ${text}, and ${filter.column} is ${aType(decider.type)}. A window around today is a date's.`
  }
  // Whether a cell holds anything is a question of any column but a list,
  // whose members are rows of a table of their own (M36 U04).
  if (isEmptyTest(filter)) {
    return isListType(decider.type)
      ? `${who} says ${text}, and ${filter.column} is a list. Whether a list is empty is not something a filter reads.`
      : undefined
  }
  const members = filterMembers(filter)
  if (decider.type === 'boolean') {
    return members.every((member) => member === 'true' || member === 'false')
      ? undefined
      : `${who} says ${text}, and ${filter.column} is a boolean: true or false.`
  }
  if (decider.type !== 'enum') {
    return `${who} says ${text}, and ${filter.column} is a ${decider.type}. A filter is decided by an enum or a boolean, equal to a member — or by whether a column is empty.`
  }
  const unknown = members.find((member) => !decider.values.includes(member))
  if (unknown !== undefined) {
    return `${who} says ${text}, and ${filter.column} is one of ${decider.values.join(', ')}.`
  }
  return undefined
}

/** The column types a rollup folds: the ones SQL can sum exactly as stored. */
const ROLLUP_FIGURE_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  'integer',
  'real',
  'decimal',
  'money',
])

/**
 * One rollup's own rules (M25 E2, D-271): the column it folds holds a figure,
 * the period is a month or a date truncated to one, the link is a link, and
 * every filter is D-260's.
 */
export function rollupRejection(
  each: RollupDeclaration,
  self: Pick<FormatDeclaration, 'name' | 'columns'> & Partial<Pick<FormatDeclaration, 'aggregates' | 'derived'>>,
  neighbours: readonly FormatDeclaration[] = [],
): string | undefined {
  const nameProblem = nameRejection(each.name, 'rollup')
  if (nameProblem !== undefined) return nameProblem
  const who = `The rollup ${each.name}`
  const columnOf = (name: string): ColumnDeclaration | undefined =>
    self.columns.find((column) => column.name === name)

  if (each.kind === 'COUNT') {
    if (each.of !== '') {
      return `${who} counts rows, so it folds no column. Write \`count by …\`, or make it a sum of ${each.of}.`
    }
  } else {
    if (each.of === '') {
      return `${who} is a ${aggregateWord(each.kind)} of nothing. Say which column: \`${each.kind.toLowerCase()} of amount by …\`.`
    }
    const figure = columnOf(each.of)
    // A derived column folds too, when it is a figure (M29 U4, D-335): the
    // rollup reads it out of the same SQL its view is, so `sum of hours by
    // month of date` is the hours a person sees on each row, added up.
    const worked = (self.derived ?? []).find((one) => one.name === each.of)
    if (figure === undefined && worked !== undefined) {
      const compiled = compileDerived(
        { name: self.name, columns: self.columns, aggregates: self.aggregates ?? [], derived: self.derived ?? [] },
        neighbours,
      ).compiled.find((one) => one.declaration.name === each.of)
      if (compiled?.type.kind === 'MONEY') {
        return `${who} folds ${each.of}, which is computed as money, and a rollup folds a computed column only when it is a number. Fold the money columns it is made of.`
      }
      if (compiled?.type.kind === 'DATE') {
        return `${who} folds ${each.of}, which is computed as a date, and a rollup folds a computed column only when it is a number.`
      }
    } else {
      if (figure === undefined) return `${who} folds ${each.of}, and ${self.name} has no such column.`
      if (figure.type === 'quantity') {
        return `${who} folds ${each.of}, a quantity, whose rows may be in different units — and a rollup adds what is stored rather than converting it. Fold it with an aggregate, which converts.`
      }
      if (!ROLLUP_FIGURE_TYPES.has(figure.type)) {
        return `${who} folds ${each.of}, which is a ${figure.type}. Only integer, real, decimal and money columns hold figures — or a column computed from them.`
      }
      if (figure.type === 'money' && each.kind === 'AVERAGE') {
        return `${who} is an average of ${each.of}, which is money — and an average of money is not an amount anybody paid. Declare the sum and the count.`
      }
    }
  }

  const periodType = each.period.truncate ? 'date' : 'month'
  const periods = [each.period.column, ...(each.period.fallback === undefined ? [] : [each.period.fallback])]
  for (const name of periods) {
    const column = columnOf(name)
    if (column === undefined) return `${who} is by ${name}, and ${self.name} has no such column.`
    if (column.type === 'instant') {
      return `${who} is by ${name}, an instant — and which month a moment falls in depends on a time zone this document does not hold. Group by a date or a month.`
    }
    if (column.type !== periodType) {
      return each.period.truncate
        ? `${who} is by month of ${name}, which is a ${column.type}. \`month of\` takes a date column.`
        : column.type === 'date'
          ? `${who} is by ${name}, which is a date. Write \`month of ${name}\` to group its rows by month.`
          : `${who} is by ${name}, which is a ${column.type}. A rollup is by a month column, or by \`month of\` a date column.`
    }
  }

  if (each.by !== undefined) {
    const link = columnOf(each.by)
    if (link === undefined) return `${who} is by ${each.by}, and ${self.name} has no such column.`
    if (link.type !== 'link') {
      return `${who} is by ${each.by}, which is a ${link.type}. Besides the month, a rollup groups by one link — the rows it names are what the figure is per.`
    }
  }

  const said = new Set<string>()
  for (const filter of each.where) {
    const problem = filterProblem(who, filter, self, neighbours)
    if (problem !== undefined) return problem
    if (said.has(filter.column)) {
      return `${who} filters on ${filter.column} twice. One member each; a filter has no \`or\`.`
    }
    said.add(filter.column)
  }
  return undefined
}

/** The types a rule set may order its rules by: a whole number, a day, a month, a moment, or an enum's declared order. */
const RULE_ORDER_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>(['integer', 'date', 'month', 'instant', 'enum'])

/**
 * One rule set's own rules (M25 E4, D-273): what it sets and what it sets it
 * from point at one format, what it reads is text, the kind is on the list,
 * the order is required, and the source is an enum holding both members.
 * `self` is the rule format and the target is a neighbour — a document holding
 * the rules and not what they set is refused rather than half-declared.
 */
function ruleSetRejection(
  each: RuleSetDeclaration,
  self: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[] = [],
): string | undefined {
  const nameProblem = nameRejection(each.name, 'rule set')
  if (nameProblem !== undefined) return nameProblem
  const who = `The rule set ${each.name}`
  const own = (name: string): ColumnDeclaration | undefined => self.columns.find((column) => column.name === name)

  if (each.target === self.name) {
    return `${who} sets ${self.name}'s own rows. A rule set's rows are rules, and what they set is another format.`
  }
  const target = neighbours.find((format) => format.name === each.target)
  if (target === undefined) return `${who} sets ${each.target}, and this document declares no such format.`
  const theirs = (name: string): ColumnDeclaration | undefined =>
    Format.of(target).column(name)

  const sets = theirs(each.sets)
  if (sets === undefined) return `${who} sets ${each.target}.${each.sets}, and ${each.target} has no such column.`
  if (sets.type !== 'link') {
    return `${who} sets ${each.target}.${each.sets}, which is a ${sets.type}. A rule set sets a link — the row a rule names.`
  }
  const from = own(each.from)
  if (from === undefined) return `${who} sets it from ${each.from}, and ${self.name} has no such column.`
  if (from.type !== 'link' || from.target !== sets.target) {
    return `${who} sets ${each.target}.${each.sets}, which points at ${sets.target ?? 'nothing'}, from ${each.from}, which ${from.type === 'link' ? `points at ${from.target ?? 'nothing'}` : `is a ${from.type}`}. Both have to name rows of one format.`
  }

  for (const name of each.reads) {
    const read = theirs(name)
    if (read === undefined) return `${who} reads ${each.target}.${name}, and ${each.target} has no such column.`
    if (read.type !== 'text') {
      return `${who} reads ${each.target}.${name}, which is a ${read.type}. A pattern matches text.`
    }
  }
  if (new Set(each.reads).size !== each.reads.length) return `${who} reads one column twice.`

  const pattern = own(each.pattern)
  if (pattern === undefined) return `${who} matches ${each.pattern}, and ${self.name} has no such column.`
  if (pattern.type !== 'text') {
    return `${who} matches ${each.pattern}, which is a ${pattern.type}. A pattern is a text column of the rule's row.`
  }

  if (!('fixed' in each.kind)) {
    const kind = own(each.kind.column)
    if (kind === undefined) return `${who} is by ${each.kind.column}, and ${self.name} has no such column.`
    if (kind.type !== 'enum') {
      return `${who} is by ${each.kind.column}, which is a ${kind.type}. A rule's kind is an enum whose members are named against the list — or one kind for every rule, \`as contains\`.`
    }
    if (each.kind.members.length === 0) return `${who} names no member of ${each.kind.column} as a kind it reads.`
    const seen = new Set<string>()
    for (const [member] of each.kind.members) {
      if (!kind.values.includes(member)) {
        return `${who} reads ${each.kind.column} ${member}, and ${each.kind.column} is one of ${kind.values.join(', ')}.`
      }
      if (seen.has(member)) return `${who} names ${member} twice.`
      seen.add(member)
    }
  }

  for (const name of each.order) {
    const column = own(name)
    if (column === undefined) return `${who} is first by ${name}, and ${self.name} has no such column.`
    if (!RULE_ORDER_TYPES.has(column.type)) {
      return `${who} is first by ${name}, which is a ${column.type}. Rules are ordered by a whole number, a date, a month, an instant or an enum's declared order.`
    }
    if (!column.required) {
      return `${who} is first by ${name}, which may be empty — and a rule with no place in the order is one the engine would have to place by guessing. Make ${name} required.`
    }
  }
  if (new Set(each.order).size !== each.order.length) return `${who} orders by one column twice.`

  const said = new Set<string>()
  for (const filter of each.where) {
    if (filter.column.includes('.')) {
      return `${who} filters on ${filter.column}. A rule set's filter reads the rule's own row.`
    }
    // `scope_account is empty`: a rule that carries a condition this sentence
    // cannot say is left to whoever can (D-273).
    if (filter.is === EMPTY) {
      if (own(filter.column) === undefined) return `${who} filters on ${filter.column}, and ${self.name} has no such column.`
      if (said.has(filter.column)) return `${who} filters on ${filter.column} twice.`
      said.add(filter.column)
      continue
    }
    const problem = filterProblem(who, filter, self, neighbours)
    if (problem !== undefined) return problem
    if (said.has(filter.column)) return `${who} filters on ${filter.column} twice.`
    said.add(filter.column)
  }

  const source = theirs(each.source)
  if (source === undefined) {
    return `${who} is recorded in ${each.target}.${each.source}, and ${each.target} has no such column.`
  }
  if (source.type !== 'enum') {
    return `${who} is recorded in ${each.target}.${each.source}, which is a ${source.type}. Where a value came from is an enum, with a member for a rule and one for a person.`
  }
  for (const member of [each.ruleMember, each.personMember]) {
    if (!source.values.includes(member)) {
      return `${who} writes ${member} into ${each.target}.${each.source}, which is one of ${source.values.join(', ')}.`
    }
  }
  if (each.ruleMember === each.personMember) {
    return `${who} records a rule's value and a person's as one member, ${each.ruleMember} — and then nothing could tell them apart.`
  }

  if (each.noting !== undefined) {
    const noting = theirs(each.noting)
    if (noting === undefined) {
      return `${who} notes the rule in ${each.target}.${each.noting}, and ${each.target} has no such column.`
    }
    if (noting.type !== 'link' || noting.target !== self.name) {
      return `${who} notes the rule in ${each.target}.${each.noting}, which has to be a link to ${self.name}.`
    }
  }
  const written = [each.sets, each.source, ...(each.noting === undefined ? [] : [each.noting])]
  if (new Set(written).size !== written.length) return `${who} writes one column of ${each.target} for two things.`
  if (each.reads.some((name) => written.includes(name))) return `${who} reads a column it writes.`
  return undefined
}

/**
 * Why a declaration cannot be accepted, in a sentence, or nothing.
 *
 * The first problem, which is what a reader with one line to spend wants: the
 * artefact parser, the plugin's refusal, a model's retry.
 */
export function declarationRejection(
  format: Format,
  neighbours: readonly FormatDeclaration[] = [],
  units: UnitTable = SEEDED_UNITS,
): string | undefined {
  return declarationProblems(format, neighbours.map((each) => Format.of(each)), units)[0]?.message
}

/** One column's own rules, which are the ones that become `CHECK`s. */
function columnRejection(column: ColumnDeclaration): string | undefined {
  const nameProblem = nameRejection(column.name, 'column')
  if (nameProblem !== undefined) return nameProblem

  if (!(COLUMN_TYPES as readonly string[]).includes(column.type)) {
    return `The column ${column.name} has type ${String(column.type)}, which is not one of ${COLUMN_TYPES.join(', ')}.`
  }

  if (isChoiceType(column.type)) {
    if (column.values.length === 0) {
      return `The column ${column.name} is an ${column.type} and names no values, so nothing could ever be stored in it.`
    }
    const members = new Set<string>()
    for (const value of column.values) {
      if (value.trim() === '') return `The column ${column.name} has an empty value in its list.`
      if (members.has(value)) return `The column ${column.name} lists ${value} twice.`
      members.add(value)
    }
  } else if (column.values.length > 0) {
    return `The column ${column.name} lists values but is a ${column.type}, not an enum or enums.`
  }

  if (column.unique && !UNIQUE_TYPES.has(column.type)) {
    return `The column ${column.name} is unique but is a ${column.type}; only ${[...UNIQUE_TYPES].join(', ')} can be.`
  }

  if (column.type === 'decimal') {
    if (column.scale === undefined) {
      return `The column ${column.name} is a decimal and does not say how many places it keeps. Give it a scale from 1 to ${MAX_SCALE} — 2 for a price, 6 for a rate.`
    }
    if (!Number.isInteger(column.scale) || column.scale < 1 || column.scale > MAX_SCALE) {
      return `The column ${column.name} keeps ${String(column.scale)} places; a decimal keeps from 1 to ${MAX_SCALE}. A figure with none is an integer.`
    }
  } else if (column.scale !== undefined) {
    return `The column ${column.name} has a scale but is a ${column.type}; only a decimal keeps a count of places.`
  }

  const bounded = NUMERIC_TYPES.has(column.type)
  if (!bounded && (column.minimum !== undefined || column.maximum !== undefined)) {
    return `The column ${column.name} has a bound but is a ${column.type}; only integer, real, decimal and percent can be bounded.`
  }
  if (column.minimum !== undefined && !Number.isFinite(column.minimum)) {
    return `The column ${column.name} has a minimum that is not a number.`
  }
  if (column.maximum !== undefined && !Number.isFinite(column.maximum)) {
    return `The column ${column.name} has a maximum that is not a number.`
  }
  if (
    column.minimum !== undefined &&
    column.maximum !== undefined &&
    column.minimum > column.maximum
  ) {
    return `The column ${column.name} has a minimum of ${column.minimum} above its maximum of ${column.maximum}.`
  }
  if (column.type === 'integer') {
    if (column.minimum !== undefined && !Number.isInteger(column.minimum)) {
      return `The column ${column.name} is an integer with a fractional minimum.`
    }
    if (column.maximum !== undefined && !Number.isInteger(column.maximum)) {
      return `The column ${column.name} is an integer with a fractional maximum.`
    }
  }
  // A decimal's bound is compiled onto the stored integer, so it has to be a
  // figure the column could hold: `0.001` on a column of two places is a bound
  // the CHECK could only write as a fraction of the thing it compares.
  if (column.type === 'decimal' && column.scale !== undefined) {
    for (const [word, bound] of [
      ['minimum', column.minimum],
      ['maximum', column.maximum],
    ] as const) {
      if (bound !== undefined && !parseDecimal(String(bound), column.scale).ok) {
        return `The column ${column.name} keeps ${column.scale} places and has a ${word} of ${bound}, which it could not hold.`
      }
    }
  }

  // A time of day is not in anything either (M29 U4, D-335): what it is in
  // comes out of `end - start`, in hours.
  if (column.type === 'time' && column.unit !== undefined) {
    return `The column ${column.name} is a time of day, which is not in ${column.unit}. Leave the unit out; the span of two times comes out in hours.`
  }

  // A percent's bound is a percent — `maximum: 100` — and compiles onto the
  // stored millionths, so it has to be one the column could hold.
  if (column.type === 'percent') {
    for (const [word, bound] of [
      ['minimum', column.minimum],
      ['maximum', column.maximum],
    ] as const) {
      if (bound !== undefined && !parsePercent(String(bound)).ok) {
        return `The column ${column.name} is a percent and has a ${word} of ${bound}%, which it could not hold — a percent keeps ${PERCENT_PLACES} places.`
      }
    }
    // A share of something is not *in* anything (D-333). A unit here would be
    // read by `identityUnitProblem` and by nothing else, and a `per` needs one.
    if (column.unit !== undefined) {
      return `The column ${column.name} is a percent — a share, which is not in ${column.unit}. Leave the unit out; a figure in ${column.unit} is a real or a decimal.`
    }
  }

  // A currency lives in the row, not in the declaration: one ingredient bought
  // abroad and one bought here are two rows of one format. A `unit` on a money
  // column would be a second, quieter place for the currency to be written, and
  // the two would disagree.
  if (column.type === 'money' && column.unit !== undefined) {
    return `The column ${column.name} is money, so its currency is stored per row rather than declared as a unit.`
  }
  // An id is not *in* anything (U4b, D-224). The same shape of refusal as money
  // one line up, and worth making for the same reason: a unit on a link would
  // be read by `identityUnitProblem` and by nothing else, so it would look like
  // it meant something.
  if (isLinkType(column.type) && column.unit !== undefined) {
    return `The column ${column.name} is a link, so it holds the id of a row rather than a figure in ${column.unit}.`
  }
  // **A row elsewhere names its document in the value** (M47 U4, D-461), so
  // there is nothing here for a unit or a target to say.
  if (column.type === 'elsewhere' && column.unit !== undefined) {
    return `The column ${column.name} names a row in another document, which is not in ${column.unit}. Leave the unit out.`
  }
  if (column.type === 'elsewhere' && column.target !== undefined) {
    return `The column ${column.name} names a row in another document, and the value says which: the document's path and the row's name. Leave out what it points at.`
  }
  // A file is where it is, which the value says (M37 U6).
  if (column.type === 'file' && column.unit !== undefined) {
    return `The column ${column.name} is a file, which is not in ${column.unit}. Leave the unit out.`
  }
  if (column.type === 'file' && column.target !== undefined) {
    return `The column ${column.name} is a file, and the value says where it is. Leave out what it points at.`
  }
  if (!isLinkType(column.type) && column.target !== undefined) {
    return `The column ${column.name} points at ${column.target} but is a ${column.type}, not a link.`
  }
  // **Empty is what most rows of a `links` column hold** — a unit blocked by
  // nothing — and no `NOT NULL` could say *at least one*: the members are rows
  // of another table (M27 U2, D-300).
  if (column.type === 'links' && column.required) {
    return `The column ${column.name} links several rows, and none is a real answer, so it cannot be required.`
  }
  // **The same for several of a list** (M34 U5, D-398): a recipe with no tags
  // is a real answer, and the members are rows of a table of their own.
  if (column.type === 'enums' && column.required) {
    return `The column ${column.name} holds several of a list, and none is a real answer, so it cannot be required.`
  }
  // A word of a list is not in anything, as an enum's is not.
  if (column.type === 'enums' && column.unit !== undefined) {
    return `The column ${column.name} holds members of a list, which are not in ${column.unit}. Leave the unit out.`
  }
  if (column.unit !== undefined && column.unit.trim() === '') {
    return `The column ${column.name} has an empty unit. Leave it out rather than blank.`
  }

  // A quantity's unit is in the row, which is the whole of what the type is for
  // (U4c, D-225). One declared on the column would be a second, quieter place
  // for it to be written, and the two would disagree on the row where it
  // matters — the same refusal money gets, for the same reason.
  if (column.type === 'quantity' && column.unit !== undefined) {
    return `The column ${column.name} is a quantity, so what each figure is in is stored per row rather than declared once. That is the difference between it and a real column in ${column.unit}.`
  }

  if (column.per !== undefined) {
    if (column.per.trim() === '') {
      return `The column ${column.name} has an empty per. Leave it out rather than blank.`
    }
    // A ratio is a number, and it is *this unit per that one*. Both halves or
    // neither: a `per` with nothing above it is half a fact, and the identity
    // that bridged through it would be multiplying by a figure in nothing.
    if (!NUMERIC_TYPES.has(column.type)) {
      return `The column ${column.name} is ${column.unit ?? 'something'} per ${column.per} but is a ${column.type}. A ratio between two units is a number, so it is an integer, a real or a decimal.`
    }
    if (column.unit === undefined) {
      return `The column ${column.name} is per ${column.per} and has no unit of its own, which is half a fact. A ratio says what it is *of* as well as what it is *per* — g per ml.`
    }
    if (column.unit === column.per) {
      return `The column ${column.name} is ${column.unit} per ${column.per}, which is the number one however it was measured.`
    }
  }

  return undefined
}
