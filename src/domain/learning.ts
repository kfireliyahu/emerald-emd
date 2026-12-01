/**
 * Learning from corrections: correcting a category offers to write a rule.
 * Nothing here writes — a rule exists only after the user clicks.
 */

import { asRule, draftProblems, type RuleDraft, type RuleIdentity } from '@/domain/ruleEditing.ts'
import { firstMatch } from '@/domain/categorization.ts'
import type { CategoryRule, RuleSubject } from '@/domain/model/rules.ts'
import { planReapply, type ReapplyCandidate } from '@/domain/reapply.ts'

/** How many corrections of one merchant to one category before the offer stops being a quiet aside. */
export const INSISTENT_AFTER = 3

/** What just happened, and what the rule set currently makes of the same row. */
interface CorrectionFacts {
  /** The corrected transaction, as the engine sees it. */
  readonly subject: RuleSubject
  /** The category the user chose. Undefined when they cleared it instead. */
  readonly categoryId: string | undefined
  /** How many different transactions of this merchant the user has put in this category by hand, this one included. */
  readonly corrections: number
  /** Every live rule, so the offer can tell whether one already says this. */
  readonly rules: readonly CategoryRule[]
}

export interface LearningOffer {
  readonly merchantNormalized: string
  readonly categoryId: string
  readonly corrections: number
  /** The third repeat and beyond: the same offer, said more plainly. */
  readonly insistent: boolean
  /** Exactly what the offer would create, and nothing is created until it is clicked. */
  readonly draft: RuleDraft
}

/**
 * The offer to make after a correction, or nothing when the user cleared the
 * category, when `draftProblems` would refuse the rule, or when the engine
 * already files this exact row there. A correction that overrules a rule still
 * gets the offer.
 */
export function offerForCorrection(facts: CorrectionFacts): LearningOffer | undefined {
  const { subject, categoryId, corrections, rules } = facts
  if (categoryId === undefined) return undefined

  const draft = learnedDraft(subject.merchantNormalized, categoryId)
  if (draftProblems(draft).length > 0) return undefined

  if (firstMatch(rules, subject)?.targetCategoryId === categoryId) return undefined

  return {
    merchantNormalized: subject.merchantNormalized,
    categoryId,
    corrections,
    insistent: corrections >= INSISTENT_AFTER,
    draft,
  }
}

/**
 * What a learned rule is: the merchant name, `CONTAINS`, in that category
 * (D-373). Exact misses quietly every month — `normalizeMerchant` strips only a
 * trailing branch number, and `שופרסל דיל 344 חולון` varies past it; contains
 * can claim too much, but the offer counts the rows it would file first.
 */
export function learnedDraft(merchantNormalized: string, categoryId: string): RuleDraft {
  return {
    name: '',
    kind: 'CONTAINS',
    pattern: merchantNormalized,
    targetCategoryId: categoryId,
    conditions: {},
  }
}

/**
 * The offer for a rule somebody asked for from a row, rather than one a
 * correction prompted (D-373). The category may be empty; the offer asks for it.
 */
export function offerForDraft(merchantNormalized: string, draft: RuleDraft): LearningOffer {
  return {
    merchantNormalized,
    categoryId: draft.targetCategoryId,
    corrections: 0,
    insistent: false,
    draft: { ...draft, kind: 'CONTAINS' },
  }
}

/** The offer's rule as the user has edited it: whatever they typed, in whatever category. */
export function offeredDraft(
  offer: LearningOffer,
  edit: { readonly pattern: string; readonly categoryId: string | undefined },
): RuleDraft {
  return { ...offer.draft, pattern: edit.pattern, targetCategoryId: edit.categoryId ?? '' }
}

/** Where a rule not yet written would sit: last of the learned tier, as `createRule` puts it. */
const OFFERED: RuleIdentity = {
  id: 'offered',
  priority: Number.MAX_SAFE_INTEGER,
  origin: 'LEARNED_FROM_CORRECTION',
  isEnabled: true,
  createdAt: Number.MAX_SAFE_INTEGER,
  hitCount: 0,
  lastMatchedAt: undefined,
}

/**
 * How many rows already here the offered rule would file, by the same
 * `planReapply` the write makes, so the count matches the button. The
 * candidates are the rows nobody chose by hand.
 */
export function pastRows(
  draft: RuleDraft,
  rules: readonly CategoryRule[],
  candidates: readonly ReapplyCandidate[],
): number {
  if (draftProblems(draft).length > 0) return 0
  const offered = asRule(draft, OFFERED)
  const reached = candidates.filter((one) => firstMatch([offered], one.subject) !== undefined)
  return planReapply([...rules, offered], reached).changes.filter((change) => change.ruleId === OFFERED.id)
    .length
}
