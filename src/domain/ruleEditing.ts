/**
 * A rule while it is being written, and the rules screen's list operations.
 * `asRule` turns a draft into a `CategoryRule` so `validateRule` stays the one
 * judge, and the editor checks the object it saves. Amounts arrive parsed.
 */

import {
  containsMerchant,
  takesPattern,
  validateRule,
  type RuleProblem,
} from '@/domain/categorization.ts'
import type { CategoryRule, RuleConditions, RuleKind, RuleOrigin } from '@/domain/model/rules.ts'

/** Everything a user can type into the editor, and nothing else. */
export interface RuleDraft {
  readonly name: string
  readonly kind: RuleKind
  readonly pattern: string
  readonly targetCategoryId: string
  readonly conditions: RuleConditions
}

/**
 * A rule apart from what was typed: identity, order, an import's counters, and
 * `isEnabled` — a row action on the list, not a form field.
 */
export interface RuleIdentity {
  readonly id: string
  readonly priority: number
  readonly origin: RuleOrigin
  readonly isEnabled: boolean
  readonly createdAt: number
  readonly hitCount: number
  readonly lastMatchedAt: number | undefined
}

/** A new rule starts as `CONTAINS`: it survives a branch number, a space or a spelling. */
export const BLANK_DRAFT: RuleDraft = {
  name: '',
  kind: 'CONTAINS',
  pattern: '',
  targetCategoryId: '',
  conditions: {},
}

const DRAFT_IDENTITY: RuleIdentity = {
  id: '',
  priority: 0,
  origin: 'USER',
  isEnabled: true,
  createdAt: 0,
  hitCount: 0,
  lastMatchedAt: undefined,
}

export function draftOf(rule: CategoryRule): RuleDraft {
  return {
    name: rule.name,
    kind: rule.kind,
    pattern: rule.pattern,
    targetCategoryId: rule.targetCategoryId,
    conditions: rule.conditions,
  }
}

/**
 * A rule pre-filled from a transaction: `CONTAINS` over the normalized merchant,
 * with the row's category. Opens the editor; saves nothing.
 */
export function draftFromMerchant(
  merchantNormalized: string,
  categoryId: string | undefined,
): RuleDraft {
  return {
    ...BLANK_DRAFT,
    kind: 'CONTAINS',
    pattern: merchantNormalized,
    targetCategoryId: categoryId ?? '',
  }
}

/**
 * A rule pre-filled from part of a merchant name (D-173). Undefined when the
 * selection would not match its own row once normalized (D-083) — `344` off a
 * stripped branch number, say. The pattern stays as selected, so the person
 * recognises it; `containsMerchant` normalizes at match time.
 */
export function draftFromSelection(
  selection: string,
  merchantNormalized: string,
  categoryId: string | undefined,
): RuleDraft | undefined {
  const pattern = selection.trim()
  if (pattern === '' || !containsMerchant(merchantNormalized, pattern)) return undefined
  return {
    ...BLANK_DRAFT,
    kind: 'CONTAINS',
    pattern,
    targetCategoryId: categoryId ?? '',
  }
}

/**
 * A rule pre-filled from what the provider called this row, as printed — not
 * through `normalizeMerchant`, since a category's trailing digits are part of
 * its name. It claims rows nobody has looked at, so it stays behind the editor
 * and out of the one-click correction offer (D-042).
 */
export function draftFromProviderCategory(
  providerCategory: string,
  categoryId: string | undefined,
): RuleDraft {
  return {
    ...BLANK_DRAFT,
    kind: 'PROVIDER_CATEGORY',
    pattern: providerCategory,
    targetCategoryId: categoryId ?? '',
  }
}

/**
 * Change the kind, dropping only what it cannot use. Conditions survive — they
 * AND onto every kind (D-037); a pattern does not survive a condition-only kind,
 * where it would be stored invisibly.
 */
export function withKind(draft: RuleDraft, kind: RuleKind): RuleDraft {
  return { ...draft, kind, pattern: takesPattern(kind) ? draft.pattern : '' }
}

/** The draft as the engine would see it; `identity` is a placeholder when only validating. */
export function asRule(draft: RuleDraft, identity: RuleIdentity = DRAFT_IDENTITY): CategoryRule {
  return {
    ...identity,
    name: resolvedName(draft),
    kind: draft.kind,
    pattern: takesPattern(draft.kind) ? draft.pattern.trim() : '',
    targetCategoryId: draft.targetCategoryId,
    conditions: draft.conditions,
  }
}

/** What is wrong with the draft, in the engine's own words. Empty means it saves. */
export function draftProblems(draft: RuleDraft): readonly RuleProblem[] {
  return validateRule(asRule(draft))
}

/** What the rule will be listed as: the typed name, else the pattern, which names most rules. */
export function resolvedName(draft: RuleDraft): string {
  const typed = draft.name.trim()
  if (typed !== '') return typed

  if (takesPattern(draft.kind)) {
    const pattern = draft.pattern.trim()
    return pattern === '' ? 'New rule' : pattern
  }
  return draft.kind === 'ACCOUNT' ? 'Account rule' : 'Amount rule'
}

/**
 * The same ids with one moved to a position, clamped — for a drag and for the
 * keyboard. An order; priorities are renumbered on save (D-037).
 */
export function moveTo(ids: readonly string[], id: string, index: number): readonly string[] {
  const from = ids.indexOf(id)
  if (from === -1) return ids

  const to = Math.max(0, Math.min(ids.length - 1, index))
  if (to === from) return ids

  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

/** How long a rule has to sit unused before never having fired means something. */
export const QUIET_DAYS = 90

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * A rule that has never fired and is old enough for that to mean something:
 * `hitCount` moves only when an import or re-apply runs.
 */
export function neverFires(rule: CategoryRule, now: number): boolean {
  return rule.hitCount === 0 && now - rule.createdAt >= QUIET_DAYS * DAY_MS
}
