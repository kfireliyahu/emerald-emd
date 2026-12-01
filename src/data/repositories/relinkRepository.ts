/**
 * **Links pointed elsewhere when what they name is removed or merged** — a split bucket aimed at a
 * goal, a debt, a category, a holding or an account; a plan based on a paycheck; a fixed expense
 * filed under a category. Plain writes over one table each, importing no other repository, so the
 * repositories that remove or merge those rows can all reach them without an import cycle
 * (moved from splitPlanRepository.ts and fixedExpenseRepository.ts, M67 U9, DUP-25).
 */

import type { Database } from 'sql.js'
import { query } from '../db/database.ts'
import { declared } from '../packs/ledger/tables.ts'
import { updateRow } from './formatRowRepository.ts'

/**
 * Point every bucket aimed at a goal, a debt or a category that is about to be
 * removed at nothing — free money, which is what an allocation to a
 * destination that no longer exists is. The old table left the id dangling
 * and the splitter called the bucket orphaned; a link cannot dangle.
 */
export function unaimBuckets(
  db: Database,
  column: 'target_category' | 'target_saving_goal' | 'target_debt' | 'target_holding' | 'target_account',
  targetId: string,
): void {
  const buckets = declared(db, 'split_bucket')
  for (const row of query(db, `SELECT id FROM fmt_split_bucket WHERE ${column} = ?`, [targetId])) {
    updateRow(db, buckets, String(row['id']), { target_kind: 'FREE', [column]: null })
  }
}

/** Every bucket aimed at one account or fund, aimed at another instead — a merge's half. */
export function reaimBucketLink(
  db: Database,
  column: 'target_holding' | 'target_account',
  fromId: string,
  intoId: string,
): void {
  const buckets = declared(db, 'split_bucket')
  for (const row of query(db, `SELECT id FROM fmt_split_bucket WHERE ${column} = ?`, [fromId])) {
    updateRow(db, buckets, String(row['id']), { [column]: intoId })
  }
}

/**
 * Take a paycheck about to be removed off every plan based on it. The plan
 * keeps its kind and says its basis is unavailable, which is what the splitter
 * said of a plan whose slip was soft-deleted before M25 U7.
 */
export function unbasePlans(db: Database, paycheckId: string): void {
  const plans = declared(db, 'split_plan')
  for (const row of query(db, 'SELECT id FROM fmt_split_plan WHERE basis_paycheck = ?', [paycheckId])) {
    updateRow(db, plans, String(row['id']), { basis_paycheck: null })
  }
}

/** Every bucket aimed at one category, aimed at another instead — a merge's half. */
export function reaimBuckets(db: Database, fromCategoryId: string, intoCategoryId: string): void {
  const buckets = declared(db, 'split_bucket')
  for (const row of query(db, 'SELECT id FROM fmt_split_bucket WHERE target_category = ?', [fromCategoryId])) {
    updateRow(db, buckets, String(row['id']), { target_category: intoCategoryId })
  }
}

/**
 * A category about to be removed or merged, taken off every expense that
 * names it — as filed, and as matched (M25 U7). Merged, both follow it into
 * the other category; removed, the filing is cleared and an expense matched by
 * it becomes one matched by hand, which is what it is once there is nothing to
 * match.
 */
export function refileFixedExpenses(db: Database, fromCategoryId: string, intoCategoryId?: string): void {
  const expenses = declared(db, 'fixed_expense')
  const into = intoCategoryId ?? null
  for (const row of query(db, 'SELECT id FROM fmt_fixed_expense WHERE category = ?', [fromCategoryId])) {
    updateRow(db, expenses, String(row['id']), { category: into })
  }
  for (const row of query(db, 'SELECT id FROM fmt_fixed_expense WHERE match_category = ?', [fromCategoryId])) {
    updateRow(
      db,
      expenses,
      String(row['id']),
      into === null ? { match_kind: 'MANUAL_ONLY', match_category: null } : { match_category: into },
    )
  }
}
