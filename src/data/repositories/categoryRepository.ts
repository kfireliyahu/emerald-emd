import type { Database } from 'sql.js'

import { newId } from '@/core/id.ts'
import { listed } from '@/core/text.ts'
import { MAX_CATEGORY_DEPTH, placementProblem, subtreeOf } from '@/domain/categoryTree.ts'
import { inTransaction, query } from '../db/database.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, restoreRows, takeRows, type TakenRows, updateRow } from './formatRowRepository.ts'
import { refileFixedExpenses } from './relinkRepository.ts'
import { countsCondition, isMovedKind } from './movedRepository.ts'
import { reaimBuckets } from './relinkRepository.ts'
import { spentIn, spentOn } from './monthBasis.ts'

export type CategoryKind = 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'SAVING' | 'DEBT_PAYMENT'

/** Where a category assignment came from. `MANUAL` is never overwritten by anything (D-009). */
export type CategorySource = 'MANUAL' | 'RULE' | 'AI' | 'INHERITED' | 'NONE'

/** Migration 002's id, kept by the conversion (D-268): every transaction already names it. */
export const UNCATEGORIZED_ID = 'cat:uncategorized'

export interface Category {
  readonly id: string
  readonly name: string
  readonly parentId: string | undefined
  /** 1 at the top level, 3 at the deepest (D-348). */
  readonly depth: number
  readonly kind: CategoryKind
  readonly isSystem: boolean
  readonly isArchived: boolean
  /**
   * A `--color-category-*` token name, not a hex: a hex chosen in one theme is wrong in the
   * other (D-088). Undefined means unchosen, and `categoryPalette` picks a stable slot.
   */
  readonly color: string | undefined
  /** An emoji. Unread so far; the chips and the picker are where it lands. */
  readonly icon: string | undefined
  /** `Living → Utilities → Electricity`: every level, top first. Pickers show the path. */
  readonly path: string
}

/** The live taxonomy in the user's order; archived ones only on request (the management screen). */
export function listCategories(
  db: Database,
  options: { readonly includeArchived?: boolean } = {},
): readonly Category[] {
  // Every row, archived included, so a live child of an archived parent still
  // has its path; the filter comes after the tree is built.
  const rows = query(
    db,
    `SELECT id, name, parent AS parent_id, kind, is_system, is_archived, sort_order, color, icon
       FROM fmt_category
      ORDER BY sort_order, name`,
  )
  const byId = new Map(rows.map((row) => [String(row['id']), row]))
  const parentOf = (row: Record<string, unknown>): string | undefined => {
    const parent = row['parent_id']
    return parent === null || parent === undefined || !byId.has(String(parent)) ? undefined : String(parent)
  }
  const childrenOf = new Map<string | undefined, Record<string, unknown>[]>()
  for (const row of rows) {
    const key = parentOf(row)
    const list = childrenOf.get(key)
    if (list === undefined) childrenOf.set(key, [row])
    else list.push(row)
  }

  // **The tree in the user's own order** (D-348): a top-level
  // category, then what is under it, depth first — the order every picker, the
  // Categories screen and Plan's headings read.
  const ordered: Category[] = []
  const seen = new Set<string>()
  const visit = (row: Record<string, unknown>, trail: readonly string[]): void => {
    const id = String(row['id'])
    if (seen.has(id)) return
    seen.add(id)
    const name = String(row['name'])
    const path = [...trail, name]
    if (options.includeArchived === true || Number(row['is_archived']) !== 1) {
      ordered.push({
        id,
        name,
        parentId: parentOf(row),
        depth: path.length,
        kind: String(row['kind']) as CategoryKind,
        isSystem: Number(row['is_system']) === 1,
        isArchived: Number(row['is_archived']) === 1,
        color: row['color'] == null ? undefined : String(row['color']),
        icon: row['icon'] == null ? undefined : String(row['icon']),
        path: path.join(' → '),
      })
    }
    for (const child of childrenOf.get(id) ?? []) visit(child, path)
  }
  // System categories last at the top level, as their group had them:
  // Uncategorized and Internal Transfer are where things land, not headings.
  const tops = [...(childrenOf.get(undefined) ?? [])].sort(
    (a, b) => Number(a['is_system']) - Number(b['is_system']),
  )
  for (const row of tops) visit(row, [])
  // A row in a cycle a hand edit made has no top; it still shows, at the end.
  for (const row of rows) visit(row, [])
  return ordered
}

/**
 * Set or clear a category's colour slot and icon together — one popover, one mutation (each
 * snapshots to the crash cache, D-052). The colour is a token name (`category-3`), not a hex
 * (D-088); `ui/charts/categoryColor.ts` owns the legal names and falls back to the hashed slot
 * for any other. `undefined` clears.
 */
export function setCategoryAppearance(
  db: Database,
  id: string,
  appearance: { readonly color: string | undefined; readonly icon: string | undefined },
  _now: number,
): void {
  updateRow(db, declared(db, 'category'), id, {
    color: appearance.color ?? null,
    icon: appearance.icon ?? null,
  })
}

/** Assign a category by hand, as `MANUAL`: no rule, re-import or assistant may overwrite it (D-009). */
export function setCategoryManually(
  db: Database,
  transactionId: string,
  categoryId: string | undefined,
  _now: number,
): void {
  db.run(
    `UPDATE fmt_transaction
        SET category = ?, category_source = ?, matched_rule = NULL
      WHERE id = ?`,
    [categoryId ?? null, categoryId === undefined ? 'NONE' : 'MANUAL', transactionId],
  )
}

/**
 * Assign a category because a rule said so, naming the rule: provenance and "this rule never
 * fires" read `matched_rule_id`, and a `RULE` assignment is the kind a re-apply may revisit
 * (D-009).
 */
export function setCategoryFromRule(
  db: Database,
  transactionId: string,
  categoryId: string,
  ruleId: string,
  _now: number,
): void {
  db.run(
    `UPDATE fmt_transaction
        SET category = ?, category_source = 'RULE', matched_rule = ?
      WHERE id = ?`,
    [categoryId, ruleId, transactionId],
  )
}

/**
 * Assign a category because the assistant said so. `AI` records how the row got here, not a
 * pending state (D-092): a batch stays findable and reversible with no queue.
 *
 * Not through `correctCategories`: its `category_override` rows record a human correcting the
 * machine, and the learning offer would suggest rules from its own output. The caller never
 * points this at a `MANUAL` row (D-009).
 */
export function setCategoryFromAssistant(
  db: Database,
  transactionId: string,
  categoryId: string,
  _now: number,
): void {
  db.run(
    `UPDATE fmt_transaction
        SET category = ?, category_source = 'AI', matched_rule = NULL
      WHERE id = ?`,
    [categoryId, transactionId],
  )
}

// --- Managing the taxonomy (docs/packs/ledger/f02, "Operations") -------------------------

export interface NewCategory {
  readonly name: string
  readonly kind: CategoryKind
  readonly parentId?: string | undefined
}

/**
 * Create a category, last among its siblings — the order is the user's (docs/packs/ledger/f02).
 * A subcategory inherits its parent's kind here, not in a caller, so "Food → Salary" cannot be
 * made by any front end (D-097).
 *
 * Handed what `deleteCategory` took, it makes that category again whole (D-628): its id, place,
 * colour and icon, its built-in rules and what named it.
 */
export function createCategory(db: Database, category: NewCategory | DeletedCategory, _now: number): string {
  if ('deleted' in category) {
    const formats = allDeclared(db)
    const back = category.deleted.rows[0]?.id
    if (back === undefined) throw new Error('the deleted category did not come back')
    inTransaction(db, () => {
      restoreRows(db, declared(db, 'category'), category.deleted, formats.map((each) => each.declaration))
      restoreRows(db, declared(db, 'category_rule'), category.rules, formats.map((each) => each.declaration))
    })
    return back
  }
  const id = newId()
  const parent =
    category.parentId === undefined
      ? undefined
      : listCategories(db, { includeArchived: true }).find((one) => one.id === category.parentId)
  if (category.parentId !== undefined) refuseDepth(db, undefined, category.parentId)
  const parentId = parent?.id ?? category.parentId ?? null
  const kind = parent?.kind ?? category.kind
  refuseTakenName(db, category.name, undefined)

  const siblings = query(
    db,
    'SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM fmt_category WHERE parent IS ?',
    [parentId],
  )

  insertRows(
    db,
    declared(db, 'category'),
    [
      {
        name: category.name,
        parent: parentId,
        kind,
        is_system: 0,
        sort_order: Number(siblings[0]?.['next'] ?? 10),
        is_archived: 0,
      },
    ],
    [id],
  )
  return id
}

/**
 * Rename; history follows the id. A name is one category's (D-268) — seeds and text documents
 * name the row by it — so a taken name is refused naming its holder.
 */
export function renameCategory(db: Database, id: string, name: string, _now: number): void {
  refuseTakenName(db, name, id)
  updateRow(db, declared(db, 'category'), id, { name })
}

class CategoryNameTakenError extends Error {
  constructor(readonly taken: Category) {
    super(
      `There is already a category called ${taken.name}` +
        `${taken.parentId === undefined ? '' : ` (${taken.path})`}. Give this one another name, or merge the two.`,
    )
    this.name = 'CategoryNameTakenError'
  }
}

function refuseTakenName(db: Database, name: string, except: string | undefined): void {
  const taken = listCategories(db, { includeArchived: true }).find(
    (one) => one.name === name.trim() && one.id !== except,
  )
  if (taken !== undefined) throw new CategoryNameTakenError(taken)
}

class CategoryDepthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CategoryDepthError'
  }
}

/** The tree as `categoryTree` reads it: every row's id and parent. */
function treeOf(db: Database): readonly { readonly id: string; readonly parentId: string | undefined }[] {
  return query(db, 'SELECT id, parent FROM fmt_category').map((row) => ({
    id: String(row['id']),
    parentId: row['parent'] == null ? undefined : String(row['parent']),
  }))
}

/**
 * The tree is three levels at most (D-348): a category may not go under itself or below it,
 * nor so deep that it or what it carries passes the third level. Pack code, since a row
 * constraint sees one row (D-259); every parent write comes through here. A system category
 * takes no children.
 */
function refuseDepth(db: Database, id: string | undefined, parentId: string): void {
  if (id === parentId) throw new CategoryDepthError('A category cannot be its own parent')
  const parent = query(db, 'SELECT is_system FROM fmt_category WHERE id = ?', [parentId])[0]
  if (parent === undefined) throw new CategoryDepthError('That parent category no longer exists.')
  if (Number(parent['is_system']) === 1) throw new CategoryDepthError('A system category takes no subcategories')
  const problem = placementProblem(treeOf(db), parentId, id)
  if (problem !== undefined) throw new CategoryDepthError(problem)
}

/**
 * Move a category under another parent, or to the top with `undefined`, carrying its children.
 * Within three levels (`refuseDepth`), and only under the same kind: an INCOME category under
 * an EXPENSE one would roll up into its opposite.
 */
export function reparentCategory(
  db: Database,
  id: string,
  parentId: string | undefined,
  _now: number,
): void {
  if (parentId === undefined) {
    updateRow(db, declared(db, 'category'), id, { parent: null })
    return
  }
  refuseDepth(db, id, parentId)
  const kinds = query(db, 'SELECT id, kind FROM fmt_category WHERE id IN (?, ?)', [id, parentId])
  const kindOf = (one: string): unknown => kinds.find((row) => String(row['id']) === one)?.['kind']
  if (kindOf(id) !== kindOf(parentId)) {
    throw new CategoryDepthError('A category goes under one of its own kind')
  }
  updateRow(db, declared(db, 'category'), id, { parent: parentId })
}

export function setCategoryArchived(
  db: Database,
  id: string,
  archived: boolean,
  _now: number,
): void {
  updateRow(db, declared(db, 'category'), id, { is_archived: archived ? 1 : 0 })
}

export interface CategoryUsage {
  readonly transactions: number
  readonly subcategories: number
  readonly isSystem: boolean
  /** A person's rules that assign it; they block a delete as rows do. Built-in ones go with it. */
  readonly rules: number
  /** Plan buckets aimed at it — its budget, in whichever plan holds one (D-327). */
  readonly budgets: number
  /** Fixed expenses filed under it, or matched by it. */
  readonly fixedExpenses: number
  /** Debts whose payments are tracked by it. */
  readonly debts: number
  /** Saving goals whose deposits are its rows. */
  readonly goals: number
}

/** How many rows of `table` name `id` in `column`. */
function countLinking(db: Database, table: string, column: string, id: string): number {
  return Number(query(db, `SELECT COUNT(*) AS n FROM ${table} WHERE "${column}" = ?`, [id])[0]?.['n'] ?? 0)
}

/** What would break if this category went away. The delete button asks this first. */
export function categoryUsage(db: Database, id: string): CategoryUsage {
  const rows = query(
    db,
    `SELECT
       (SELECT COUNT(*) FROM fmt_transaction WHERE category = ?) AS txns,
       (SELECT COUNT(*) FROM fmt_category WHERE parent = ?) AS kids,
       (SELECT is_system FROM fmt_category WHERE id = ?) AS system,
       (SELECT COUNT(*) FROM fmt_category_rule WHERE target = ? AND origin <> 'BUILT_IN') AS rules`,
    [id, id, id, id],
  )

  return {
    transactions: Number(rows[0]?.['txns'] ?? 0),
    subcategories: Number(rows[0]?.['kids'] ?? 0),
    isSystem: Number(rows[0]?.['system'] ?? 0) === 1,
    rules: Number(rows[0]?.['rules'] ?? 0),
    budgets: countLinking(db, 'fmt_split_bucket', 'target_category', id),
    fixedExpenses:
      countLinking(db, 'fmt_fixed_expense', 'category', id) + countLinking(db, 'fmt_fixed_expense', 'match_category', id),
    debts: countLinking(db, 'fmt_debt', 'auto_track_category', id),
    goals: countLinking(db, 'fmt_saving_goal', 'deposit_category', id),
  }
}

/**
 * In use is anything a delete would lose (D-340): a filed row, a person's rule, a subcategory,
 * a budget, a fixed expense, a debt's tracking or a goal's deposits. Corrections, a re-apply's
 * undo, an unfiled review and built-in rules are forgotten with it.
 */
export function isCategoryInUse(usage: CategoryUsage): boolean {
  return (
    usage.transactions > 0 ||
    usage.subcategories > 0 ||
    usage.rules > 0 ||
    usage.budgets > 0 ||
    usage.fixedExpenses > 0 ||
    usage.debts > 0 ||
    usage.goals > 0
  )
}

/** What still uses it, as phrases: `12 rows`, `2 rules`, `1 budget`. Empty when nothing does. */
export function describeCategoryUsage(usage: CategoryUsage): readonly string[] {
  const some = (n: number, one: string, many: string): string | undefined =>
    n === 0 ? undefined : n === 1 ? `1 ${one}` : `${String(n)} ${many}`
  return [
    some(usage.transactions, 'row', 'rows'),
    some(usage.rules, 'rule', 'rules'),
    some(usage.subcategories, 'subcategory', 'subcategories'),
    some(usage.budgets, 'Plan bucket', 'Plan buckets'),
    some(usage.fixedExpenses, 'bill', 'bills'),
    some(usage.debts, 'debt tracked by it', 'debts tracked by it'),
    some(usage.goals, 'saving goal fed by it', 'saving goals fed by it'),
  ].filter((part): part is string => part !== undefined)
}

/** Which tab a kind is on: spending, money moved or income (D-316). */
function familyOf(kind: CategoryKind): 'SPENDING' | 'MOVED' | 'INCOME' {
  return kind === 'INCOME' ? 'INCOME' : isMovedKind(kind) ? 'MOVED' : 'SPENDING'
}

/**
 * Where a category in use can send what uses it before it goes (D-340): a live, non-system
 * category of the same kind, not itself or below it, that can take its subcategories within
 * three levels — and, if this one feeds a goal, not one already feeding another. Empty means
 * the delete is refused.
 */
export function categoryDeleteTargets(db: Database, id: string): readonly Category[] {
  const source = listCategories(db, { includeArchived: true }).find((one) => one.id === id)
  if (source === undefined) return []
  const usage = categoryUsage(db, id)
  const tree = treeOf(db)
  const under = subtreeOf(tree, id)
  return listCategories(db).filter(
    (one) =>
      !under.has(one.id) &&
      !one.isSystem &&
      familyOf(one.kind) === familyOf(source.kind) &&
      (usage.subcategories === 0 || takesChildrenOf(tree, one.id, id)) &&
      (usage.goals === 0 || countLinking(db, 'fmt_saving_goal', 'deposit_category', one.id) === 0),
  )
}

/**
 * Whether `intoId` can take `fromId`'s subcategories when a merge or a delete
 * moves them: each goes under it with what it carries, inside the
 * three levels.
 */
function takesChildrenOf(
  tree: readonly { readonly id: string; readonly parentId: string | undefined }[],
  intoId: string,
  fromId: string,
): boolean {
  return tree
    .filter((one) => one.parentId === fromId)
    .every((child) => placementProblem(tree, intoId, child.id) === undefined)
}

export class CategoryInUseError extends Error {
  constructor(
    readonly usage: CategoryUsage,
    message = 'This category is still in use. Merge it into another one, or archive it.',
  ) {
    super(message)
    this.name = 'CategoryInUseError'
  }
}

/**
 * Delete a category (D-340). Unused, it goes; in use, it is refused unless `moveTo` names one
 * of `categoryDeleteTargets` to take its rows, rules, subcategories, budgets, fixed expenses,
 * debts' tracking and goals' deposits. A system category is never deletable.
 *
 * Moving is a merge's move, so `MANUAL` stays `MANUAL` (D-009). Removed, not soft-deleted
 * (D-266); built-in rules go through the engine, recorded removed so no build brings them back.
 */
export function deleteCategory(
  db: Database,
  id: string,
  _now: number,
  moveTo?: string,
): DeletedCategory | undefined {
  const usage = categoryUsage(db, id)
  if (usage.isSystem) {
    throw new CategoryInUseError(usage, 'A system category cannot be deleted — the ledger relies on it.')
  }
  if (isCategoryInUse(usage)) {
    const using = listed(describeCategoryUsage(usage), 'nothing')
    const targets = categoryDeleteTargets(db, id)
    if (targets.length === 0) {
      throw new CategoryInUseError(
        usage,
        `It still has ${using}, and there is no other category of its kind to move them to. ` +
          'Make one, or archive this one instead.',
      )
    }
    if (moveTo === undefined) {
      throw new CategoryInUseError(usage, `It still has ${using}. Choose a category to move them to.`)
    }
    if (!targets.some((one) => one.id === moveTo)) {
      throw new CategoryInUseError(
        usage,
        'That category cannot take them: it has to be live, of the same kind, not under this one, and with room for its subcategories within three levels.',
      )
    }
    inTransaction(db, () => {
      moveEverything(db, id, moveTo)
      deleteRows(db, declared(db, 'category'), [id], allDeclared(db).map((each) => each))
    })
    return undefined
  }
  return inTransaction(db, () => {
    const builtIns = query(db, 'SELECT id FROM fmt_category_rule WHERE target = ?', [id]).map((row) =>
      String(row['id']),
    )
    const formats = allDeclared(db)
    const categories = declared(db, 'category')
    const rules = declared(db, 'category_rule')
    // Read before anything is forgotten, so Undo can put all of it back.
    const deleted: DeletedCategory = {
      deleted: takeRows(db, categories, [id], formats.map((each) => each.declaration)),
      rules: takeRows(db, rules, builtIns, formats.map((each) => each.declaration)),
    }
    forgetCategory(db, id, builtIns)
    if (builtIns.length > 0) deleteRows(db, rules, builtIns, formats.map((each) => each))
    deleteRows(db, categories, [id], formats.map((each) => each))
    return deleted
  })
}

/**
 * What deleting an unused category took — it and its built-in rules — for `createCategory` to
 * put back (D-628). A delete that moved things has none: the move is not undone.
 */
export interface DeletedCategory {
  readonly deleted: TakenRows
  readonly rules: TakenRows
}

/**
 * What still names an empty category, taken off it before it goes (D-275). A correction to it
 * goes; one from it keeps the person's choice. A re-apply's undo row back into it is dropped,
 * and a transaction a built-in rule filed elsewhere names no rule once the rules go.
 */
function forgetCategory(db: Database, id: string, rules: readonly string[]): void {
  db.run('DELETE FROM fmt_category_override WHERE new_category = ?', [id])
  db.run('UPDATE fmt_category_override SET previous_category = NULL WHERE previous_category = ?', [id])
  db.run('DELETE FROM fmt_reapply_change WHERE previous_category = ?', [id])
  // A review in progress forgets it too: its rows are not filed anywhere yet.
  db.run('UPDATE fmt_staged_row SET suggested_category = NULL, suggested_rule = NULL WHERE suggested_category = ?', [id])
  db.run('UPDATE fmt_staged_row SET chosen_category = NULL WHERE chosen_category = ?', [id])
  forgetRules(db, rules)
}

/**
 * A rule about to be removed, taken off every row that names it (D-275). The category stays; a
 * `RULE` assignment with no rule shows as a rule since deleted.
 */
export function forgetRules(db: Database, ids: readonly string[]): void {
  for (const id of ids) {
    db.run('UPDATE fmt_transaction SET matched_rule = NULL WHERE matched_rule = ?', [id])
    db.run('UPDATE fmt_reapply_change SET previous_rule = NULL WHERE previous_rule = ?', [id])
    db.run('UPDATE fmt_staged_row SET suggested_rule = NULL WHERE suggested_rule = ?', [id])
  }
}

/**
 * Fold one category into another: everything that links to it follows (`moveEverything`) —
 * never a silent cascade — and the source is deleted. `MANUAL` stays `MANUAL` (D-009).
 */
export function mergeCategories(db: Database, fromId: string, intoId: string, _now: number): void {
  if (fromId === intoId) throw new Error('A category cannot be merged into itself')

  const usage = categoryUsage(db, fromId)
  if (usage.isSystem) throw new CategoryInUseError(usage)
  if (usage.goals > 0 && countLinking(db, 'fmt_saving_goal', 'deposit_category', intoId) > 0) {
    throw new Error('Both categories feed a saving goal, and a category feeds one goal. Point one goal elsewhere first.')
  }

  inTransaction(db, () => {
    moveEverything(db, fromId, intoId)
    deleteRows(db, declared(db, 'category'), [fromId], allDeclared(db).map((each) => each))
  })
}

/**
 * Everything that names `fromId`, named `intoId` instead — a merge's move, and
 * a delete's when something still uses what it deletes (D-340).
 */
function moveEverything(db: Database, fromId: string, intoId: string): void {
  db.run('UPDATE fmt_transaction SET category = ? WHERE category = ?', [intoId, fromId])
  // The history follows the rows: a correction into the merged category was
  // a correction into the survivor, and an undo puts a row back there.
  db.run('UPDATE fmt_category_override SET new_category = ? WHERE new_category = ?', [intoId, fromId])
  db.run('UPDATE fmt_category_override SET previous_category = ? WHERE previous_category = ?', [intoId, fromId])
  db.run('UPDATE fmt_reapply_change SET previous_category = ? WHERE previous_category = ?', [intoId, fromId])
  // And a review in progress, whose rows are about to be filed.
  db.run('UPDATE fmt_staged_row SET suggested_category = ? WHERE suggested_category = ?', [intoId, fromId])
  db.run('UPDATE fmt_staged_row SET chosen_category = ? WHERE chosen_category = ?', [intoId, fromId])
  // A fixed expense filed or matched here follows, and a split bucket aimed here.
  refileFixedExpenses(db, fromId, intoId)
  reaimBuckets(db, fromId, intoId)
  // A debt tracked by it and a goal fed by it follow too (D-340): a link names
  // a row that is there, so either would otherwise refuse the removal.
  if (countLinking(db, 'fmt_debt', 'auto_track_category', fromId) > 0) {
    const debts = declared(db, 'debt')
    for (const row of query(db, 'SELECT id FROM fmt_debt WHERE auto_track_category = ?', [fromId])) {
      updateRow(db, debts, String(row['id']), { auto_track_category: intoId })
    }
  }
  if (countLinking(db, 'fmt_saving_goal', 'deposit_category', fromId) > 0) {
    const goals = declared(db, 'saving_goal')
    for (const row of query(db, 'SELECT id FROM fmt_saving_goal WHERE deposit_category = ?', [fromId])) {
      updateRow(db, goals, String(row['id']), { deposit_category: intoId })
    }
  }
  const category = declared(db, 'category')
  const rules = declared(db, 'category_rule')
  // Subcategories come along rather than being orphaned, with what they
  // carry, which the cap allows when the target has room for them within the
  // three levels — and never under one of their own.
  const children = query(db, 'SELECT id FROM fmt_category WHERE parent = ?', [fromId])
  if (children.length > 0) {
    const tree = treeOf(db)
    if (subtreeOf(tree, fromId).has(intoId)) {
      throw new CategoryDepthError('A category cannot go into one of its own subcategories')
    }
    if (!takesChildrenOf(tree, intoId, fromId)) {
      throw new CategoryDepthError(
        `Categories nest ${String(MAX_CATEGORY_DEPTH)} levels at most, and its subcategories would go past that`,
      )
    }
  }
  for (const child of children) {
    updateRow(db, category, String(child['id']), { parent: intoId })
  }
  // Every rule that assigned it assigns the survivor now — through the
  // engine, so a built-in retargeted is the person's from here on.
  for (const rule of query(db, 'SELECT id FROM fmt_category_rule WHERE target = ?', [fromId])) {
    updateRow(db, rules, String(rule['id']), { target: intoId })
  }
}

/**
 * Move a category one place among its siblings by swapping two sort orders — never a renumber,
 * which could leave two at one position.
 */
export function moveCategory(db: Database, id: string, direction: -1 | 1, _now: number): void {
  const rows = query(
    db,
    `SELECT id, sort_order FROM fmt_category
      WHERE parent IS (SELECT parent FROM fmt_category WHERE id = ?)
      ORDER BY sort_order, name`,
    [id],
  )

  const index = rows.findIndex((row) => String(row['id']) === id)
  const swapWith = rows[index + direction]
  const current = rows[index]
  if (index < 0 || swapWith === undefined || current === undefined) return

  const category = declared(db, 'category')
  inTransaction(db, () => {
    updateRow(db, category, id, { sort_order: Number(swapWith['sort_order']) })
    updateRow(db, category, String(swapWith['id']), { sort_order: Number(current['sort_order']) })
  })
}

interface CategoryTotal {
  readonly categoryId: string | undefined
  readonly name: string
  readonly outflowMinor: number
  readonly currency: string
  readonly count: number
}

/** Spend per category for a period, uncategorized as its own visible row (docs/packs/ledger/08). */
export function categoryTotals(db: Database, period: string): readonly CategoryTotal[] {
  const rows = query(
    db,
    `SELECT t.category AS category_id, t.amount_currency AS currency,
            COALESCE(g.name || ' → ' || p.name || ' → ' || c.name, p.name || ' → ' || c.name, c.name, 'Uncategorized') AS label,
            COUNT(*) AS n,
            SUM(CASE WHEN t.amount_minor < 0 THEN -t.amount_minor ELSE 0 END) AS outflow
       FROM fmt_transaction t
       LEFT JOIN fmt_category c ON c.id = t.category
       LEFT JOIN fmt_category p ON p.id = c.parent
       LEFT JOIN fmt_category g ON g.id = p.parent
      WHERE ${countsCondition('t')}
        AND ${spentIn('t')} = ?
      GROUP BY t.category, t.amount_currency
      ORDER BY outflow DESC`,
    [period],
  )

  return rows.map((row) => ({
    categoryId: row['category_id'] === null ? undefined : String(row['category_id']),
    name: String(row['label']),
    currency: String(row['currency']),
    count: Number(row['n']),
    outflowMinor: Number(row['outflow'] ?? 0),
  }))
}
export interface CategoryActivity {
  /** Every transaction filed here, ever. Its own, not its children's. */
  readonly transactions: number
  /** What was spent here since the cutoff, per currency. Empty means nothing was. */
  readonly recent: readonly { readonly currency: string; readonly outflowMinor: number }[]
  /** The last date anything was filed here, or `undefined` if nothing ever was. */
  readonly lastUsed: string | undefined
}

/**
 * How much each category is used, for the whole taxonomy in one query — what to merge or
 * archive. `categoryUsage` is the one-category version. `since` is an ISO date the caller
 * computes; this layer knows no clock.
 *
 * Excluded rows are out of the recent spend, as from every total, but still count as filed here.
 */
export function categoryActivity(
  db: Database,
  since: string,
): ReadonlyMap<string, CategoryActivity> {
  const counts = query(
    db,
    `SELECT category AS category_id,
            COUNT(*) AS n,
            MAX(${spentOn()}) AS last_used
       FROM fmt_transaction
      WHERE category IS NOT NULL
      GROUP BY category`,
  )

  const spend = query(
    db,
    `SELECT category AS category_id, amount_currency AS currency,
            SUM(CASE WHEN amount_minor < 0 THEN -amount_minor ELSE 0 END) AS outflow
       FROM fmt_transaction
      WHERE category IS NOT NULL
        AND ${countsCondition()}
        AND ${spentOn()} >= ?
      GROUP BY category, amount_currency
      HAVING outflow > 0`,
    [since],
  )

  const recentOf = new Map<string, { currency: string; outflowMinor: number }[]>()
  for (const row of spend) {
    const id = String(row['category_id'])
    const entry = { currency: String(row['currency']), outflowMinor: Number(row['outflow'] ?? 0) }
    const existing = recentOf.get(id)
    if (existing === undefined) recentOf.set(id, [entry])
    else existing.push(entry)
  }

  const activity = new Map<string, CategoryActivity>()
  for (const row of counts) {
    const id = String(row['category_id'])
    activity.set(id, {
      transactions: Number(row['n'] ?? 0),
      recent: recentOf.get(id) ?? [],
      lastUsed: row['last_used'] == null ? undefined : String(row['last_used']),
    })
  }
  return activity
}

/**
 * The categories a person files into most — By merchant's number keys. By rows held, not recent
 * filings, so it works on day one. Never a system, archived or empty heading category.
 */
export function usualCategories(db: Database, limit: number): readonly string[] {
  return query(
    db,
    `SELECT t.category AS id, COUNT(*) AS n
       FROM fmt_transaction t
       JOIN fmt_category c ON c.id = t.category
      WHERE c.is_system = 0 AND c.is_archived = 0 AND t.category <> ?
      GROUP BY t.category
      ORDER BY n DESC, c.name
      LIMIT ?`,
    [UNCATEGORIZED_ID, limit],
  ).map((row) => String(row['id']))
}

/**
 * Spend per category over `span` months ending at `end` (`YYYY-MM`), oldest first, in one
 * query. The document's currency only; excluded rows out; an empty month is `0`, so the series
 * is always `span` long. `flow` is `OUT` for spending, `IN` for an income category.
 */
export function categorySeries(
  db: Database,
  end: string,
  span: number,
  currency: string,
  flow: 'OUT' | 'IN' = 'OUT',
): ReadonlyMap<string, readonly number[]> {
  const [year, month] = end.split('-').map(Number) as [number, number]
  const periods = Array.from({ length: span }, (_, index) => {
    const at = year * 12 + (month - 1) - (span - 1 - index)
    return `${String(Math.floor(at / 12))}-${String((at % 12) + 1).padStart(2, '0')}`
  })

  const rows = query(
    db,
    `SELECT category AS id, ${spentIn()} AS period,
            SUM(CASE WHEN ${flow === 'OUT' ? 'amount_minor < 0 THEN -amount_minor' : 'amount_minor > 0 THEN amount_minor'} ELSE 0 END) AS outflow
       FROM fmt_transaction
      WHERE category IS NOT NULL AND ${countsCondition()} AND amount_currency = ?
        AND ${spentIn()} BETWEEN ? AND ?
      GROUP BY category, period`,
    [currency, periods[0] ?? end, end],
  )

  const series = new Map<string, number[]>()
  for (const row of rows) {
    const id = String(row['id'])
    const at = periods.indexOf(String(row['period']))
    if (at < 0) continue
    const line = series.get(id) ?? periods.map(() => 0)
    line[at] = Number(row['outflow'] ?? 0)
    series.set(id, line)
  }
  return series
}

interface CategoryMerchant {
  readonly merchantRaw: string
  readonly count: number
  readonly outflowMinor: number
}

/**
 * Where a category's money goes: its merchants, largest first, over the months
 * given. Raw names as the document spelled them; the document's currency only.
 */
export function categoryMerchants(
  db: Database,
  categoryId: string,
  from: string,
  to: string,
  currency: string,
  limit: number,
): readonly CategoryMerchant[] {
  return query(
    db,
    `SELECT merchant_normalized AS merchant, MIN(merchant_raw) AS raw, COUNT(*) AS n,
            SUM(CASE WHEN amount_minor < 0 THEN -amount_minor ELSE 0 END) AS outflow
       FROM fmt_transaction
      WHERE category = ? AND ${countsCondition()} AND amount_currency = ?
        AND ${spentIn()} BETWEEN ? AND ?
      GROUP BY merchant_normalized
      ORDER BY outflow DESC
      LIMIT ?`,
    [categoryId, currency, from, to, limit],
  ).map((row) => ({
    merchantRaw: String(row['raw']),
    count: Number(row['n']),
    outflowMinor: Number(row['outflow'] ?? 0),
  }))
}
