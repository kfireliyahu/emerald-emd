/**
 * Re-apply: which rows already in the ledger the current rules would change, and
 * to what. The preview and the change that lands come from this one function.
 *
 * - A manually categorized row is never a candidate (D-009) — filtered in the SQL that gathers rows.
 * - Re-apply never clears a category: deleting a rule does not undo what it did (D-041).
 */

import { firstMatch } from '@/domain/categorization.ts'
import type { CategoryRule, RuleSubject } from '@/domain/model/rules.ts'

/** One row as re-apply sees it: what a rule matches on, and what it already has. */
export interface ReapplyCandidate {
  readonly id: string
  readonly subject: RuleSubject
  /** Undefined means uncategorized. */
  readonly categoryId: string | undefined
}

interface ReapplyChange {
  /** The row that would move: a ledger transaction, or a staged row under review (D-192). */
  readonly rowId: string
  /** What it holds now. Undefined means uncategorized. */
  readonly from: string | undefined
  /** What the rules say it should hold. Never undefined — re-apply does not clear. */
  readonly to: string
  /** The rule that says so, which the row will name afterwards. */
  readonly ruleId: string
}

export interface ReapplyPlan {
  /** How many rows were eligible to be looked at — the first number the preview shows. */
  readonly scanned: number
  readonly changes: readonly ReapplyChange[]
}

/**
 * What running the current rules over these rows would do — `firstMatch`, as an
 * import calls it. Only rows that would move are changes.
 */
export function planReapply(
  rules: readonly CategoryRule[],
  candidates: readonly ReapplyCandidate[],
): ReapplyPlan {
  const changes: ReapplyChange[] = []

  for (const candidate of candidates) {
    const winner = firstMatch(rules, candidate.subject)
    if (winner === undefined) continue
    if (winner.targetCategoryId === candidate.categoryId) continue

    changes.push({
      rowId: candidate.id,
      from: candidate.categoryId,
      to: winner.targetCategoryId,
      ruleId: winner.id,
    })
  }

  return { scanned: candidates.length, changes }
}
