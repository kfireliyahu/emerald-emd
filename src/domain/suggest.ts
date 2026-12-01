/**
 * What a merchant probably is, learned from what the user already filed — a
 * nearest-neighbour suggestion, no model. Sees only rows `il-core.json` did not
 * file at import (D-122).
 *
 * - A suggestion names the merchant it learned from, and the surface prints it.
 * - Nothing here writes or makes a rule; accepting is picking by hand (D-009).
 */

/** One merchant the user has already filed, and where they filed it. */
export interface LabelledMerchant {
  readonly merchantNormalized: string
  readonly categoryId: string
  /** How many rows of this merchant carry that category. Strength, not proof. */
  readonly count: number
}

export interface MerchantSuggestion {
  readonly merchantNormalized: string
  readonly categoryId: string
  /** The merchant this was learned from, which the surface says out loud. */
  readonly neighbour: string
  /** 0 to 1. How alike the two names are, by the measure below. */
  readonly score: number
  /** Ticked when the batch is offered; the rest are the doubtful rows (D-092). */
  readonly confident: boolean
}

/**
 * Below this, two names are not the same shop. Low on purpose: two branches of
 * one Israeli chain often share one token of three, and that token is the chain.
 */
const SUGGEST_AT = 0.34

/** And above this, it is offered ticked in the batch rather than merely offered. */
const CONFIDENT_AT = 0.6

/** A token shorter than this carries no information about which shop this is. */
const MIN_TOKEN = 2

/**
 * What a token before a star counts for: in `PAYPAL *STEAM` it is the payment
 * processor, not the shop.
 */
const PROCESSOR_WEIGHT = 0.25

/** Words in half the merchant names in the country; sharing one says nothing. */
const NOISE = new Set(['בעמ', 'בע"מ', 'LTD', 'INC', 'THE', 'ישראל'])

/**
 * The suggestions for a backlog, best first, one per merchant; a tie goes to
 * the neighbour with more rows. A merchant with settled rows of its own gets
 * none — it has a stronger hint.
 */
export function suggestFromHistory(
  backlog: readonly { readonly merchantNormalized: string; readonly hasSettled: boolean }[],
  history: readonly LabelledMerchant[],
): readonly MerchantSuggestion[] {
  if (history.length === 0) return []

  const prepared = history.map((entry) => ({
    entry,
    tokens: nameTokens(entry.merchantNormalized),
  }))

  const suggestions: MerchantSuggestion[] = []

  for (const group of backlog) {
    if (group.hasSettled) continue

    const tokens = nameTokens(group.merchantNormalized)
    if (tokens.size === 0) continue

    let best: { entry: LabelledMerchant; score: number } | undefined

    for (const candidate of prepared) {
      // A name is not its own neighbour.
      if (candidate.entry.merchantNormalized === group.merchantNormalized) continue

      const score = similarity(tokens, candidate.tokens)
      if (score < SUGGEST_AT) continue
      if (best === undefined || score > best.score) {
        best = { entry: candidate.entry, score }
        continue
      }
      if (score === best.score && candidate.entry.count > best.entry.count) {
        best = { entry: candidate.entry, score }
      }
    }

    if (best === undefined) continue
    suggestions.push({
      merchantNormalized: group.merchantNormalized,
      categoryId: best.entry.categoryId,
      neighbour: best.entry.merchantNormalized,
      score: best.score,
      confident: best.score >= CONFIDENT_AT,
    })
  }

  return [...suggestions].sort((a, b) => b.score - a.score)
}

/**
 * How alike two names are: weighted containment (shared weight over the
 * smaller name's), not union, since branches carry long location suffixes;
 * plus a credit for agreeing on the first strong word, where a chain's name is.
 */
export function similarity(
  one: ReadonlyMap<string, number>,
  other: ReadonlyMap<string, number>,
): number {
  if (one.size === 0 || other.size === 0) return 0

  let shared = 0
  for (const [token, weight] of one) {
    const twin = other.get(token)
    if (twin !== undefined) shared += Math.min(weight, twin)
  }

  const smaller = Math.min(totalWeight(one), totalWeight(other))
  if (smaller === 0) return 0

  const chain = firstStrong(one) !== undefined && firstStrong(one) === firstStrong(other) ? 0.3 : 0
  return Math.min(1, shared / smaller + chain)
}

function totalWeight(tokens: ReadonlyMap<string, number>): number {
  let total = 0
  for (const weight of tokens.values()) total += weight
  return total
}

/**
 * The words of a name and what each is worth. A token holding a digit goes —
 * a branch number or last four is about the row, not the shop.
 */
export function nameTokens(name: string): ReadonlyMap<string, number> {
  const tokens = new Map<string, number>()
  const starred = name.includes('*')
  let seenStar = false

  for (const raw of name.split(/([*])|[\s\-–—/,.|]+/)) {
    if (raw === undefined) continue
    if (raw === '*') {
      seenStar = true
      continue
    }
    const token = raw.trim()
    if (token.length < MIN_TOKEN) continue
    if (/[0-9]/.test(token)) continue
    if (NOISE.has(token)) continue

    const weight = starred && !seenStar ? PROCESSOR_WEIGHT : 1
    tokens.set(token, Math.max(tokens.get(token) ?? 0, weight))
  }
  return tokens
}

/** The first token that is not a discounted processor — where a chain's name is. */
function firstStrong(tokens: ReadonlyMap<string, number>): string | undefined {
  for (const [token, weight] of tokens) if (weight === 1) return token
  return undefined
}

/**
 * The one category a merchant's settled rows agree on, or nothing: a merchant
 * filed two ways sells two things and teaches nothing.
 */
export function settledCategory(
  tallies: readonly { readonly categoryId: string; readonly count: number }[],
): LabelledMerchant['categoryId'] | undefined {
  if (tallies.length !== 1) return undefined
  return tallies[0]?.categoryId
}
