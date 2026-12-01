/**
 * The ledger as a pack (D-265): its declarations — the `.format.md` files beside this, each
 * the text a text document already is (D-244) — and its seeds, their `## rows` plus the
 * built-in category rules generated from the rule packs.
 *
 * Per document (D-266): a document has the ledger when it declares the ledger's formats; one
 * that does not is never given thirty-four tables. An adopted declaration is the document's own
 * and is never re-adopted over — only growth is added: constraints (D-270), rollups (D-271),
 * aggregates (D-272).
 */

import type { Database } from 'sql.js'

import { err, ok, type Result } from '@/core/result.ts'
import { labelColumn, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { readFormat as readFormatText, readViews, type ParsedFormat } from '@/domain/format/document.ts'
import type { ViewSetting } from '@/domain/format/view/kinds.ts'
import { constraintKey } from '@/domain/format/constraint.ts'
import { rollupText } from '@/domain/format/rollup.ts'
import { sameOwner } from '@/domain/format/owner.ts'
import { SEEDED_UNITS } from '@/domain/format/unit.ts'
import { query } from '../../db/database.ts'
import { BUILT_IN_RULES } from '../../reference/rulepacks/index.ts'
import { BUILT_IN_PREFIX } from '../../reference/rulepacks/packFormat.ts'
import {
  adoptFormat,
  deleteFormat,
  formatsPointingAt,
  listFormats,
  readFormat,
  rowCountOf,
} from '../../repositories/formatRepository.ts'
import { listRows } from '../../repositories/formatRowRepository.ts'
import { listViewSettings, restoreViewSettings } from '../../repositories/formatViewRepository.ts'
import { listSeeds, seedRows, type Seeding } from '../../repositories/formatSeedRepository.ts'
import type { Language } from '@/i18n/language.ts'
import SEEDED_IDS from './seededIds.json'
import SEEDED_HEBREW from './seededIds.he.json'
import VIEWS from './views.md?raw'
import { Format } from '@/domain/format/format.ts'

const SOURCES = import.meta.glob<string>('./formats/*.format.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

let parsed: Result<readonly ParsedFormat[], string> | undefined

/**
 * Every format the pack declares, in adoption order: after every format it links to (D-265).
 * An aggregate points the other way (a fund's balance folds snapshots that link the fund), so
 * each format is read first without its aggregates, then whole; the install adds aggregates
 * in a second pass for the same reason (D-272).
 */
export function ledgerFormats(): Result<readonly ParsedFormat[], string> {
  parsed ??= parseAll()
  return parsed
}

function parseAll(): Result<readonly ParsedFormat[], string> {
  const texts = new Map<string, string>()
  for (const [path, text] of Object.entries(SOURCES)) {
    const name = /([a-z_]+)\.format\.md$/.exec(path)?.[1]
    if (name !== undefined) texts.set(name, text)
  }

  const order = linkOrder(texts)
  if (!order.ok) return order

  const bare: ParsedFormat[] = []
  for (const name of order.value) {
    const read = readFormatText(
      withoutAggregates(texts.get(name) ?? ''),
      SEEDED_UNITS,
      bare.map((each) => each.declaration),
    )
    if (!read.ok) return err(`The ledger's ${name}: ${read.error}`)
    if (read.value.declaration.name !== name) {
      return err(`${name}.format.md declares ${read.value.declaration.name}.`)
    }
    bare.push(read.value)
  }

  // A worked-out column over a format's own row (a debt payment's principal part) may be
  // folded by another format's total, so formats that fold nothing are read first, derived back.
  for (const [index, each] of bare.entries()) {
    const text = texts.get(each.declaration.name) ?? ''
    if (!DERIVED_HEADER.test(text) || AGGREGATE_HEADER.test(text)) continue
    const read = readFormatText(withoutAggregates(text, { keepDerived: true }), SEEDED_UNITS, bare.map((one) => one.declaration))
    if (!read.ok) return err(`The ledger's ${each.declaration.name}: ${read.error}`)
    bare[index] = read.value
  }

  const everyone = bare.map((each) => each.declaration)
  const formats: ParsedFormat[] = []
  for (const each of bare) {
    const text = texts.get(each.declaration.name) ?? ''
    if (text === withoutAggregates(text)) {
      formats.push(each)
      continue
    }
    const read = readFormatText(text, SEEDED_UNITS, everyone)
    if (!read.ok) return err(`The ledger's ${each.declaration.name}: ${read.error}`)
    formats.push(read.value)
  }
  return ok(formats)
}

/**
 * A format's text without its aggregates and rule sets — the first pass — since both name
 * formats link order may not have reached (D-272, D-273). Where it has aggregates, its
 * identities too, which may name one (the paycheck's `net` names `deducted`).
 */
function withoutAggregates(text: string, options: { readonly keepDerived?: boolean } = {}): string {
  let lines = text.split('\n')
  const folds = lines.some((line) => AGGREGATE_HEADER.test(line.trim()))
  // A worked-out column may name a total, or a worked-out column of a format
  // link order has not reached: it waits for the second pass too.
  const headers = [
    AGGREGATE_HEADER,
    /^\|\s*rule set\s*\|/,
    ...(options.keepDerived === true ? [] : [DERIVED_HEADER]),
    ...(folds ? [IDENTITY_HEADER] : []),
  ]
  for (const header of headers) {
    const start = lines.findIndex((line) => header.test(line.trim()))
    if (start === -1) continue
    let end = start
    while (end < lines.length && (lines[end] ?? '').trim().startsWith('|')) end += 1
    lines = [...lines.slice(0, start), ...lines.slice(end)]
    if (header === IDENTITY_HEADER) lines = saysNothingHolds(lines)
  }
  return lines.join('\n')
}

const IDENTITY_HEADER = /^\|\s*(claim|identity)\s*\|/
const AGGREGATE_HEADER = /^\|\s*aggregate\s*\|/m
const DERIVED_HEADER = /^\|\s*derived\s*\|/m

/** The front matter's `claims: none`, which a format with its identities held back needs. */
function saysNothingHolds(lines: readonly string[]): string[] {
  const kept = lines.filter((line) => !/^(claims|checks):/.test(line.trim()))
  const language = kept.findIndex((line) => /^language:/.test(line.trim()))
  return [...kept.slice(0, language + 1), 'claims: none', ...kept.slice(language + 1)]
}

/** The formats, each after the ones its columns point at. Read off the columns table's `link` rows. */
function linkOrder(texts: ReadonlyMap<string, string>): Result<readonly string[], string> {
  const targets = new Map<string, readonly string[]>()
  for (const [name, text] of texts) {
    const pointsAt = text
      .split('\n')
      .map((line) => line.split('|').map((cell) => cell.trim()))
      .filter((cells) => (cells[2] === 'link' || cells[2] === 'links') && cells[3] !== undefined && cells[3] !== name)
      .map((cells) => cells[3] ?? '')
    targets.set(name, pointsAt)
  }

  const order: string[] = []
  const visiting = new Set<string>()
  const visit = (name: string, path: readonly string[]): string | undefined => {
    if (order.includes(name)) return undefined
    if (visiting.has(name)) return `The ledger's formats link in a circle: ${[...path, name].join(' → ')}.`
    const pointsAt = targets.get(name)
    if (pointsAt === undefined) return `${path.at(-1) ?? ''} points at ${name}, which the pack does not declare.`
    visiting.add(name)
    for (const target of pointsAt) {
      const problem = visit(target, [...path, name])
      if (problem !== undefined) return problem
    }
    visiting.delete(name)
    order.push(name)
    return undefined
  }
  for (const name of [...texts.keys()].sort()) {
    const problem = visit(name, [])
    if (problem !== undefined) return err(problem)
  }
  return ok(order)
}

/**
 * The built-in category rules as `category_rule` seeds, from the rule packs. A seed names its
 * category by name (`seededIds.json` maps the ids), and is named by the pack's rule id
 * (`il.fuel.delek`), not the rule's name: `דלק` is two rules, and a seed is keyed by name (D-264).
 */
export function builtInRuleSeeds(declaration: FormatDeclaration, language: Language = 'en'): Result<ParsedFormat, string> {
  const names = seededNames('category', language)
  const rows: ParsedFormat['rows'][number][] = []
  for (const rule of BUILT_IN_RULES) {
    const target = names[rule.targetCategoryId]
    if (target === undefined) {
      return err(`The built-in rule ${rule.name} names ${rule.targetCategoryId}, which the pack does not seed.`)
    }
    rows.push({
      cells: {
        name: rule.id.slice(BUILT_IN_PREFIX.length),
        kind: rule.kind,
        pattern: rule.pattern,
        priority: rule.priority,
        origin: 'BUILT_IN',
        is_enabled: 1,
      },
      links: { target },
    })
  }
  return ok({ declaration, rows })
}

/**
 * Formats the ledger declared once and no longer does (D-308): investments (D-283), category
 * groups — now the top of the category tree (D-348) — and the old funds, now holdings,
 * readings and `reading_deposit` rows (D-389). A document that held them keeps them as its
 * own, at `#/formats`, counted in no total.
 */
export const RETIRED_FORMATS: readonly string[] = [
  'purchase_plan',
  'security_trade',
  'security_position',
  'security',
  'security_price',
  'fx_rate',
  'category_group',
  'fund_deposit',
  'fund_balance_snapshot',
  'fund_account',
]

/**
 * What the pack rebuilds in a document declared before. The install only grows a declaration,
 * so the reconciler would keep columns the pack retired and enum lists it outgrew (D-216);
 * named here, the pack vouches for them and the table is rebuilt:
 *
 * - `RETIRED` — the column goes with what it held; each `why` says why nothing is lost.
 * - `RELISTED` — the enum takes the pack's list, every value kept, or is refused by name.
 */
export const REBUILT_COLUMNS: readonly {
  readonly format: string
  readonly column: string
  readonly change: 'RETIRED' | 'RELISTED'
  readonly why: string
}[] = [
  {
    format: 'holding_place',
    column: 'account',
    change: 'RETIRED',
    // Every writer kept the two together (D-354, D-362): the place that named
    // an account held that account's own cash, and that holding names it still.
    why: 'A place is an account’s because the account’s own cash is in it, and that holding names the account.',
  },
  { format: 'account', column: 'kind', change: 'RELISTED', why: 'An account with holdings is a kind of its own, HOLDINGS.' },
  { format: 'account', column: 'holds_things', change: 'RETIRED', why: 'The kind says it now.' },
  {
    format: 'split_bucket',
    column: 'target_kind',
    change: 'RELISTED',
    why: 'A fund and an account are kinds of their own; FIXED_EXPENSES went with D-319.',
  },
  { format: 'split_plan', column: 'fixed_expense_mode', change: 'RETIRED', why: 'A plan_fixed_expense row says it (D-319).' },
  { format: 'split_plan', column: 'fixed_in_split', change: 'RETIRED', why: 'A plan_fixed_expense row says it (D-319).' },
  { format: 'split_plan', column: 'applied_to_period', change: 'RETIRED', why: 'A plan_month row says it (M31 U4).' },
  {
    format: 'fixed_expense',
    column: 'source',
    change: 'RELISTED',
    why: 'A detected bill not yet answered is worked out on read (billCandidates), never stored as DETECTED_PENDING.',
  },
  { format: 'category', column: 'monthly_target', change: 'RETIRED', why: 'A category’s monthly figure is its Plan bucket (D-327).' },
  { format: 'saving_goal', column: 'emergency_months', change: 'RETIRED', why: 'The cushion holds the months (D-360).' },
  { format: 'saving_goal', column: 'emergency_basis', change: 'RETIRED', why: 'The cushion holds the months (D-360).' },
  // A fund is a holding (D-389): what a line or a bucket pays into is `linked_holding`
  // and `target_holding`, and nothing is carried across — no old document is converted.
  { format: 'deduction_type', column: 'linked_fund_account', change: 'RETIRED', why: 'A fund is a holding: linked_holding (D-389).' },
  { format: 'split_bucket', column: 'target_fund', change: 'RETIRED', why: 'A fund is a holding: target_holding (D-389).' },
  {
    format: 'holding_place',
    column: 'kind',
    change: 'RELISTED',
    why: 'A pension or a study fund is a holding of its own, in no place (D-389).',
  },
]

/** What installing the pack did. */
export interface Installation {
  /** Formats this call declared. A format the document already declares is left as it is. */
  readonly declared: readonly string[]
  readonly seeded: ReadonlyMap<string, Seeding>
  /** Retired formats this call took away: the pack's, and empty. */
  readonly retired?: readonly string[]
  /** Retired formats holding rows, handed to the document: no longer the pack's, and nothing lost. */
  readonly released?: readonly string[]
}

/**
 * Take away what the pack no longer declares (D-308); a retired format the pack still owns is
 * locked (D-269), so leaving it would lock a person out. Empty, it goes; holding rows, it is
 * released to the person. A same-named format a person declared is not touched. Retired
 * formats point at one another, so an empty one goes only with everything pointing at it.
 */
function retire(db: Database, now: number): Result<{ retired: string[]; released: string[] }, string> {
  const owned = RETIRED_FORMATS.map((name) => readFormat(db, name)).filter(
    (each): each is Format => each !== undefined && each.declaration.owner?.pack === 'ledger',
  )
  const empty = new Set(owned.filter((each) => rowCountOf(db, each.declaration) === 0).map((each) => each.name))
  for (let changed = true; changed; ) {
    changed = false
    for (const name of [...empty]) {
      if (formatsPointingAt(db, name).some((other) => !empty.has(other))) {
        empty.delete(name)
        changed = true
      }
    }
  }
  const retired: string[] = []
  const released: string[] = []
  for (const declaration of owned) {
    if (empty.has(declaration.name)) {
      deleteFormat(db, declaration.name)
      retired.push(declaration.name)
      continue
    }
    const { owner: _gone, ...theirs } = declaration.declaration
    const plan = adoptFormat(db, theirs, now)
    if (plan.refusals.length > 0) {
      return err(`The ledger could not hand ${declaration.name} over: ${plan.refusals.map((each) => each.detail).join(' ')}`)
    }
    released.push(declaration.name)
  }
  return ok({ retired, released })
}

/**
 * Give a document the ledger's declarations and seeds. Idempotent. A declaration the
 * reconciler will not adopt stops the install at that format, saying which; those before stay.
 *
 * `language` is what a new ledger is seeded in (D-587); a document already seeded keeps its
 * names (`ledgerLanguageOf`), so opening it in another language adds no second tree (D-576).
 */
export function installLedgerPack(db: Database, now: number, language: Language = 'en'): Result<Installation, string> {
  const formats = ledgerFormats()
  if (!formats.ok) return formats

  const declared: string[] = []
  for (const { declaration } of formats.value) {
    const held = readFormat(db, declaration.name)
    if (held !== undefined) {
      // A document declared before the pack grew a constraint gets it now, and only that
      // (D-270); a rollup the pack added since is the same growth (D-271), changing no table.
      const keys = new Set((held.declaration.constraints ?? []).map(constraintKey))
      // A constraint reading a column the document lacks waits for the step that brings the
      // whole declaration up (D-279), or its trigger would read a missing column. An optional
      // column the pack grew is added (D-319); a required one on existing rows is the
      // reconciler's refusal, not the pack's to force.
      const newColumns = declaration.columns.filter(
        (each) => !held.columns.some((one) => one.name === each.name) && !each.required,
      )
      // A column the pack has since made optional is loosened, every value kept —
      // `holding.holding_place`, since an account's own cash is in no place.
      const loosened = new Map(
        held.columns.flatMap((each) => {
          const theirs = Format.of(declaration).column(each.name)
          return theirs !== undefined && each.required && !theirs.required ? [[each.name, { ...each, required: false }] as const] : []
        }),
      )
      // And what the pack rebuilds: a column it retired goes, with
      // what it held, and an enum it re-listed takes the pack's list.
      const rebuilt = REBUILT_COLUMNS.filter(
        (each) => each.format === declaration.name && held.columns.some((one) => one.name === each.column),
      )
      const retiredHere = new Set(rebuilt.filter((each) => each.change === 'RETIRED').map((each) => each.column))
      const relisted = new Map(
        rebuilt.flatMap((each) => {
          const was = held.column(each.column)
          const theirs = Format.of(declaration).column(each.column)
          return each.change === 'RELISTED' && was !== undefined && theirs !== undefined && was.values.join() !== theirs.values.join()
            ? [[each.column, { ...was, values: theirs.values }] as const]
            : []
        }),
      )
      const holds = new Set([...held.columns, ...newColumns].map((each) => each.name).filter((name) => !retiredHere.has(name)))
      const missing = (declaration.constraints ?? []).filter(
        (each) =>
          !keys.has(constraintKey(each)) &&
          [...each.columns, ...(each.when === undefined ? [] : [each.when])].every((name) => holds.has(name)),
      )
      const rolled = new Set((held.declaration.rollups ?? []).map((each) => each.name))
      const newRollups = (declaration.rollups ?? []).filter((each) => !rolled.has(each.name))
      // And a rollup the pack has reworded since: the pack owns the
      // format (D-269), a rollup changes no table, and the statistics read its
      // filters — so an older sentence would be an older rule for what counts.
      const theirs = new Map((declaration.rollups ?? []).map((each) => [each.name, rollupText(each)]))
      const reworded = (held.declaration.rollups ?? []).some((each) => {
        const now = theirs.get(each.name)
        return now !== undefined && now !== rollupText(each)
      })
      // The lock (D-269): a document declared before the pack owned its formats takes it now,
      // and the pack may reword its sentence.
      const owned = sameOwner(held.declaration.owner, declaration.owner)
      if (
        missing.length === 0 &&
        newRollups.length === 0 &&
        newColumns.length === 0 &&
        loosened.size === 0 &&
        retiredHere.size === 0 &&
        relisted.size === 0 &&
        owned &&
        !reworded
      ) {
        continue
      }
      const grown = {
        ...held.declaration,
        language: Math.max(held.declaration.language, declaration.language),
        columns: [
          ...held.columns
            .filter((each) => !retiredHere.has(each.name))
            .map((each) => relisted.get(each.name) ?? loosened.get(each.name) ?? each),
          ...newColumns,
        ],
        constraints: [...(held.declaration.constraints ?? []).filter((each) => each.columns.every((name) => !retiredHere.has(name))), ...missing],
        ...(newRollups.length === 0 && !reworded
          ? {}
          : {
              rollups: [
                ...(held.declaration.rollups ?? []).map(
                  (each) => (declaration.rollups ?? []).find((one) => one.name === each.name) ?? each,
                ),
                ...newRollups,
              ],
            }),
        ...(declaration.owner === undefined ? {} : { owner: declaration.owner }),
      }
      const plan = adoptFormat(db, grown, now, new Map(), new Set([...retiredHere, ...relisted.keys()]))
      if (plan.refusals.length > 0) {
        return err(`The ledger's ${declaration.name} did not take its new constraints, rollups or lock: ${plan.refusals.map((each) => each.detail).join(' ')}`)
      }
      continue
    }
    // Aggregates, rule sets and identities wait for the second pass: what they name may not be
    // declared yet (D-272, D-273).
    const { ruleSets: _later, derived: _worked, ...withoutRules } = declaration
    const holdBack = declaration.aggregates.length > 0 && declaration.identities.length > 0
    const plan = adoptFormat(
      db,
      {
        ...withoutRules,
        aggregates: [],
        ...(holdBack ? { identities: [], nothingMustHold: true } : {}),
      },
      now,
    )
    if (plan.refusals.length > 0) {
      return err(`The ledger's ${declaration.name} was not declared: ${plan.refusals.map((each) => each.detail).join(' ')}`)
    }
    declared.push(declaration.name)
  }

  // **After the pack's own tables are rebuilt**: a column it retired
  // may be the one pointing at a format it retires — a deduction type's fund —
  // and a format still pointed at is handed over rather than taken away.
  const retirement = retire(db, now)
  if (!retirement.ok) return retirement

  // Every format is declared now, so add the aggregates a format lacks — all on a new
  // document, the grown ones on an older (D-272) — then rule sets (D-273), then identities,
  // which may name an aggregate: only onto a declaration holding every pack column (D-279). A
  // format that folds nothing takes its worked-out columns first, so a total over one finds it.
  const folding = (one: ParsedFormat): number => (one.declaration.aggregates.length === 0 ? 0 : 1)
  for (const { declaration } of [...formats.value].sort((a, b) => folding(a) - folding(b))) {
    const identities = declaration.identities
    const worked = declaration.derived ?? []
    if (
      declaration.aggregates.length === 0 &&
      (declaration.ruleSets ?? []).length === 0 &&
      identities.length === 0 &&
      worked.length === 0
    ) {
      continue
    }
    const held = readFormat(db, declaration.name)
    if (held === undefined) continue
    const folded = new Set(held.declaration.aggregates.map((each) => each.name))
    const grown = declaration.aggregates.filter((each) => !folded.has(each.name))
    const ruled = new Set((held.declaration.ruleSets ?? []).map((each) => each.name))
    const newRules = (declaration.ruleSets ?? []).filter((each) => !ruled.has(each.name))
    const holds = new Set(held.columns.map((each) => each.name))
    const whole = declaration.columns.every((each) => holds.has(each.name))
    const known = new Set(held.declaration.identities.map((each) => each.name))
    const newIdentities = whole ? identities.filter((each) => !known.has(each.name)) : []
    // Worked-out columns come with the totals they may name, and onto
    // a whole declaration only, for the reason an identity does.
    const derivedHeld = new Set((held.declaration.derived ?? []).map((each) => each.name))
    const newDerived = whole ? worked.filter((each) => !derivedHeld.has(each.name)) : []
    if (grown.length === 0 && newRules.length === 0 && newIdentities.length === 0 && newDerived.length === 0) continue
    const plan = adoptFormat(
      db,
      {
        ...held.declaration,
        language: Math.max(held.declaration.language, declaration.language),
        aggregates: [...held.declaration.aggregates, ...grown],
        identities: [...held.declaration.identities, ...newIdentities],
        ...(newIdentities.length === 0 ? {} : { nothingMustHold: false }),
        ...(newRules.length === 0 ? {} : { ruleSets: [...(held.declaration.ruleSets ?? []), ...newRules] }),
        ...(newDerived.length === 0 ? {} : { derived: [...(held.declaration.derived ?? []), ...newDerived] }),
      },
      now,
    )
    if (plan.refusals.length > 0) {
      return err(`The ledger's ${declaration.name} did not take its aggregates, claims, rule sets or computed columns: ${plan.refusals.map((each) => each.detail).join(' ')}`)
    }
  }

  const index = new Map(listFormats(db).map((each) => [each.name, each]))
  const seeded = new Map<string, Seeding>()
  // Asked before the first seed is written, so a new document answers with
  // the language it is being made in and an older one with its own.
  const names = ledgerLanguageOf(db) ?? language
  for (const format of formats.value) {
    const seeds =
      format.declaration.name === 'category_rule'
        ? liveBuiltIns(db, format.declaration, names)
        : ok(seedsIn(format, names))
    if (!seeds.ok) return seeds
    if (seeds.value.rows.length === 0) continue
    const seeding = seedRows(db, seeds.value, index, (key) => seedIdOf(format.declaration.name, key, names))
    if (!seeding.ok) return err(`The ledger's ${format.declaration.name}: ${seeding.error}`)
    seeded.set(format.declaration.name, seeding.value)
  }

  // The questions a conversation starts from: a view the document
  // has none of that kind on that format is the pack's to give, and one it
  // has is its own, as a development document's are (D-303).
  const views = ledgerViews()
  if (!views.ok) return views
  const kept = new Set(listViewSettings(db).map((each) => `${each.format} ${each.view}`))
  restoreViewSettings(db, views.value.filter((each) => !kept.has(`${each.format} ${each.view}`)))

  return ok({
    declared,
    seeded,
    ...(retirement.value.retired.length === 0 ? {} : { retired: retirement.value.retired }),
    ...(retirement.value.released.length === 0 ? {} : { released: retirement.value.released }),
  })
}

/**
 * The id a new seed is written under, where the pack keeps one: a built-in rule's, the `ded:`
 * id of a built-in deduction type (payslip templates and the plugin's guidance name it), and
 * the `cat:` or `inst:` id of a seeded category or institution.
 */
function seedIdOf(format: string, key: string, language: Language): string | undefined {
  if (format === 'category_rule') return `${BUILT_IN_PREFIX}${key}`
  if (!isSeededFormat(format)) return undefined
  const ids = seededNames(format, language)
  return Object.keys(ids).find((id) => ids[id] === key)
}

/**
 * The pack's seeded names in Hebrew (D-587), by the id each keeps (`seededIds.json`), so a rule,
 * a plan or the 50 / 30 / 20 starter names the same row in either language. Institutions and
 * deduction types are not here: they stay English (D-583), and a type has its `hebrew_name`.
 */
const HEBREW: { readonly [F in keyof typeof SEEDED_IDS]?: Readonly<Record<string, string>> } = SEEDED_HEBREW

/** A seeded format's names in a language, by id: English where it has no other. */
function seededNames(format: keyof typeof SEEDED_IDS, language: Language): Readonly<Record<string, string>> {
  const english: Readonly<Record<string, string>> = SEEDED_IDS[format]
  if (language === 'en') return english
  const theirs = HEBREW[format] ?? {}
  return Object.fromEntries(Object.entries(english).map(([id, name]) => [id, theirs[id] ?? name]))
}

/**
 * A format's seeds as a document in `language` gets them: each seeded name, and a link naming
 * one (a category's parent). A row seeded without an id is left as it is.
 */
function seedsIn(format: ParsedFormat, language: Language): ParsedFormat {
  const name = format.declaration.name
  if (language === 'en' || !isSeededFormat(name) || HEBREW[name] === undefined) return format
  const english: Readonly<Record<string, string>> = SEEDED_IDS[name]
  const theirs = seededNames(name, language)
  const translate = (each: string): string => {
    const id = Object.keys(english).find((one) => english[one] === each)
    return id === undefined ? each : (theirs[id] ?? each)
  }
  const naming = labelColumn(format.declaration)?.name
  return {
    ...format,
    rows: format.rows.map((row) => ({
      ...row,
      cells: Object.fromEntries(
        Object.entries(row.cells).map(([column, value]) => [column, column === naming && typeof value === 'string' ? translate(value) : value]),
      ),
      links: Object.fromEntries(
        Object.entries(row.links).map(([column, value]) => {
          const target = Format.of(format.declaration).column(column)?.target
          if (target !== name) return [column, value]
          return [column, typeof value === 'string' ? translate(value) : value.map(translate)]
        }),
      ),
    })),
  }
}

/**
 * Which language this document's seeded names are in (D-587) — asked of its rows, never the
 * app: the pack's seed records, else the categories it holds. Undefined for a new document.
 */
export function ledgerLanguageOf(db: Database): Language | undefined {
  const hebrew = new Set(Object.values(seededNames('category', 'he')))
  const english = new Set(Object.values(SEEDED_IDS.category))
  const answer = (names: readonly string[]): Language | undefined =>
    names.some((each) => hebrew.has(each)) ? 'he' : names.some((each) => english.has(each)) ? 'en' : undefined
  const recorded = answer(listSeeds(db).filter((each) => each.format === 'category').map((each) => each.key))
  if (recorded !== undefined) return recorded
  const category = readFormat(db, 'category')
  return category === undefined ? undefined : answer(listRows(db, category.declaration).map((row) => String(row.cells['name'])))
}

function isSeededFormat(format: string): format is keyof typeof SEEDED_IDS {
  return Object.hasOwn(SEEDED_IDS, format)
}

/**
 * The built-in rules whose category this document has. One naming a deleted or renamed
 * category is not seeded: it was inert (D-046), and a seed linking to nothing refuses the format.
 */
function liveBuiltIns(db: Database, declaration: FormatDeclaration, language: Language): Result<ParsedFormat, string> {
  const seeds = builtInRuleSeeds(declaration, language)
  if (!seeds.ok) return seeds
  const category = readFormat(db, 'category')
  const names = new Set(
    category === undefined ? [] : listRows(db, category.declaration).map((row) => String(row.cells['name'])),
  )
  return ok({ ...seeds.value, rows: seeds.value.rows.filter((row) => names.has(String(row.links['target'] ?? ''))) })
}

/**
 * The views the ledger declares — today its `start` views: transfers to pair, card bills to
 * settle, payments to confirm — or the sentence naming the line that is wrong. Home's waiting
 * list counts the same rows (`startCount`).
 */
export function ledgerViews(): Result<readonly ViewSetting[], string> {
  const read = readViews(VIEWS)
  if (!read.ok) return err(`The ledger's views: ${read.error}`)
  const formats = ledgerFormats()
  if (!formats.ok) return formats
  for (const view of read.value.views) {
    const declaration = formats.value.find((each) => each.declaration.name === view.format)?.declaration
    if (declaration?.columns.some((column) => column.name === view.column) !== true) {
      return err(`The ledger's ${view.format} ${view.view} names ${view.column}, which it has not got.`)
    }
  }
  return ok(read.value.views)
}

/** The names of the pack's formats — what a screen or a tool leaves out when it lists a person's own. */
export function ledgerFormatNames(): ReadonlySet<string> {
  const formats = ledgerFormats()
  return new Set(formats.ok ? formats.value.map((each) => each.declaration.name) : [])
}

/**
 * Whether this document keeps the ledger (D-266): the pack has seeded it. By what only the pack
 * writes, a seed record — a person's own format called `debt` or `account` must not count.
 */
export function documentHasLedger(db: Database): boolean {
  const formats = ledgerFormats()
  if (formats.ok) {
    const names = formats.value.map((each) => each.declaration.name)
    const seeded = query(
      db,
      `SELECT 1 FROM format_seed WHERE format_name IN (${names.map(() => '?').join(', ')}) LIMIT 1`,
      names,
    )
    if (seeded.length > 0) return true
  }
  return false
}
