/**
 * The uncategorized backlog, one row per merchant. The grouping is SQL in the
 * repository, over every row (D-032); here is the ordering and the hints.
 */

/** One currency's worth of a group. Never added to another — there is no rate (D-003). */
export interface GroupTotal {
  readonly currency: string
  readonly outflowMinor: number
  readonly inflowMinor: number
}

/** How many of this merchant's *already categorized* rows sit in one category. */
export interface CategoryTally {
  readonly categoryId: string
  readonly count: number
}

/**
 * A heading the provider printed on this merchant's rows, and how many rows
 * carry it — a hint, never the user's taxonomy (D-080). An issuer can use
 * several for one shop.
 */
export interface ProviderCategoryTally {
  readonly value: string
  readonly count: number
}

/**
 * One merchant with uncategorized rows, keyed on `merchantNormalized` — what
 * rules match on, so a group and its offered rule cover the same rows.
 * `merchantRaw` is the commonest spelling, for display only.
 */
export interface MerchantGroup {
  readonly merchantNormalized: string
  readonly merchantRaw: string
  /** Uncategorized rows only. This is a backlog, not a report. */
  readonly count: number
  readonly totals: readonly GroupTotal[]
  /** What the user already put other rows of this merchant into — shown, never pre-selected. */
  readonly settled: readonly CategoryTally[]
  /** What the provider called these rows, most common first. Empty where the file has no such column. */
  readonly providerCategories: readonly ProviderCategoryTally[]
}

export type GroupOrder = 'COUNT' | 'AMOUNT' | 'NAME'

/**
 * The biggest outflow this group has in any one currency — never a sum across
 * currencies, whose minor units are not interchangeable (D-003).
 */
export function groupWeight(group: MerchantGroup): number {
  return group.totals.reduce((most, total) => Math.max(most, total.outflowMinor), 0)
}

/**
 * The category most of this merchant's settled rows are in, or nothing. No
 * threshold: the screen shows the count. Ties break on category id.
 */
export function dominantCategory(group: MerchantGroup): CategoryTally | undefined {
  let best: CategoryTally | undefined
  for (const tally of group.settled) {
    if (best === undefined || tally.count > best.count) best = tally
    else if (tally.count === best.count && tally.categoryId < best.categoryId) best = tally
  }
  return best
}

/** How many of this merchant's rows already have a category. */
export function settledCount(group: MerchantGroup): number {
  return group.settled.reduce((total, tally) => total + tally.count, 0)
}

/**
 * The groups in the order the screen lists them. Every order falls through to
 * the normalized merchant, so equal groups never swap between renders.
 */
export function orderGroups(
  groups: readonly MerchantGroup[],
  order: GroupOrder,
): readonly MerchantGroup[] {
  return [...groups].sort((a, b) => {
    const primary =
      order === 'COUNT'
        ? b.count - a.count
        : order === 'AMOUNT'
          ? groupWeight(b) - groupWeight(a)
          : a.merchantNormalized.localeCompare(b.merchantNormalized)

    if (primary !== 0) return primary
    return a.merchantNormalized < b.merchantNormalized
      ? -1
      : a.merchantNormalized > b.merchantNormalized
        ? 1
        : 0
  })
}

/** One heading of By merchant's list grouped by what the provider called the rows. */
export interface ProviderSection {
  /** The provider's category as printed — a rule's pattern — or nothing for the merchants with none. */
  readonly provider: string | undefined
  /** Its merchants, in the order they were given. */
  readonly groups: readonly MerchantGroup[]
  /** Their uncategorized rows, all of them. */
  readonly count: number
}

/**
 * The groups under the provider's headings (D-579), largest first, unnamed
 * merchants last; input order kept within a heading. A merchant goes under its
 * commonest heading only, so one decision never looks like two.
 */
export function sectionsByProvider(groups: readonly MerchantGroup[]): readonly ProviderSection[] {
  const byProvider = new Map<string, MerchantGroup[]>()
  const unnamed: MerchantGroup[] = []
  for (const group of groups) {
    const provider = group.providerCategories[0]?.value
    if (provider === undefined) {
      unnamed.push(group)
      continue
    }
    const members = byProvider.get(provider) ?? []
    members.push(group)
    byProvider.set(provider, members)
  }

  const rows = (members: readonly MerchantGroup[]): number =>
    members.reduce((total, group) => total + group.count, 0)
  const sections: ProviderSection[] = [...byProvider]
    .map(([provider, members]) => ({ provider, groups: members, count: rows(members) }))
    .sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider))
  if (unnamed.length > 0) sections.push({ provider: undefined, groups: unnamed, count: rows(unnamed) })
  return sections
}
