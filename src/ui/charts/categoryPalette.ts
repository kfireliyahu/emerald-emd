import { CATEGORY_COLOR_SLOTS, CATEGORY_COLOR_TOKENS, slotOf, token, UNCATEGORIZED_COLOR_TOKEN } from './categoryColor.ts'

/**
 * What resolving reads of a category — the ledger's `Category` is one. Said
 * here rather than imported, so nothing in `src/ui/charts/` reaches into the
 * pack (`boundary.test.ts`).
 */
interface Category {
  readonly id: string
  readonly name: string
  readonly parentId: string | undefined
  readonly isArchived: boolean
  readonly color?: string | undefined
}

/**
 * Which colour each category is drawn in, resolved against the categories it is
 * drawn beside: an automatic colour is displaced off a taken slot before anyone
 * sees it, so two categories in one donut never share a hue.
 *
 * The peer set is a level of the taxonomy, not a month: which categories one
 * donut shows changes with the month, siblings change only when the taxonomy is
 * edited, so a category stays the same colour in January and in June.
 *
 * Eleven hues cannot cover dozens of categories; above eleven, resolution buys
 * an even spread, and `crowded` is how the appearance popover says the sharing
 * is arithmetic, not an oversight.
 */
export interface CategoryPalette {
  /** The token name — `category-3`, or `category-none` for "no category at all". */
  tokenOf: (id: string | undefined) => string
  /** The same, as something a `fill`, a `stroke` or a `backgroundColor` can take. */
  colorOf: (id: string | undefined) => string
  /** Peers at this category's level already wearing that slot, by name, in order. */
  peersWearing: (id: string, slot: string) => readonly string[]
  /** True when this category's level has more members than there are hues. */
  crowded: (id: string) => boolean
  /** How many categories share this category's level, itself included. */
  levelSize: (id: string) => number
}

/**
 * Resolve the whole taxonomy at once. Archived categories take no slot: the
 * categories screen alone asks for them, and if they took slots a category would
 * be one colour there and another in the donut. `tokenOf` still answers for them.
 */
export function resolvePalette(categories: readonly Category[]): CategoryPalette {
  const live = categories.filter((category) => !category.isArchived)

  /** Level key: a parent's id, or `''` for the top level. */
  const levelKey = (category: { readonly parentId: string | undefined }): string =>
    category.parentId ?? ''

  const levels = new Map<string, Category[]>()
  for (const category of live) {
    const key = levelKey(category)
    const existing = levels.get(key)
    if (existing === undefined) levels.set(key, [category])
    else existing.push(category)
  }

  const chosen = new Map<string, string>()
  const levelOfId = new Map<string, string>()

  for (const [key, members] of levels) {
    // How many members already sit on each slot. An explicit choice counts
    // first and in full: the user's colour is never displaced, only respected.
    const load = new Array<number>(CATEGORY_COLOR_SLOTS).fill(0)
    const indexOfToken = new Map(CATEGORY_COLOR_TOKENS.map((name, index) => [name, index]))

    for (const member of members) {
      levelOfId.set(member.id, key)
      const explicit = member.color === undefined ? undefined : indexOfToken.get(member.color)
      if (explicit !== undefined) {
        chosen.set(member.id, CATEGORY_COLOR_TOKENS[explicit] ?? '')
        load[explicit] = (load[explicit] ?? 0) + 1
      }
    }

    // Then the automatic ones, each into the least loaded slot walking forward
    // from its hash, so a crowded level spreads four-and-four, not six-and-two.
    // By id, not caller order: displacement is order-dependent, and sorting
    // means reordering the taxonomy (`sort_order`) never repaints it.
    for (const member of [...members].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      if (chosen.has(member.id)) continue
      const start = slotOf(member.id)
      let best = start
      for (let step = 0; step < CATEGORY_COLOR_SLOTS; step += 1) {
        const candidate = (start + step) % CATEGORY_COLOR_SLOTS
        if ((load[candidate] ?? 0) < (load[best] ?? 0)) best = candidate
      }
      load[best] = (load[best] ?? 0) + 1
      chosen.set(member.id, CATEGORY_COLOR_TOKENS[best] ?? '')
    }
  }

  // Everyone the list mentions but the levels did not place — archived
  // categories, and nothing else today — keeps the single-category answer:
  // their own colour if they chose one, their hash if they did not. Resolved
  // here rather than on lookup because `tokenOf` is called once per row per
  // render and a scan of the taxonomy inside it is a scan per row.
  for (const category of categories) {
    if (chosen.has(category.id)) continue
    const own = category.color
    chosen.set(
      category.id,
      own !== undefined && CATEGORY_COLOR_TOKENS.includes(own)
        ? own
        : (CATEGORY_COLOR_TOKENS[slotOf(category.id)] ?? CATEGORY_COLOR_TOKENS[0] ?? ''),
    )
  }

  const tokenOf = (id: string | undefined): string => {
    if (id === undefined) return UNCATEGORIZED_COLOR_TOKEN
    return (
      chosen.get(id) ?? CATEGORY_COLOR_TOKENS[slotOf(id)] ?? CATEGORY_COLOR_TOKENS[0] ?? ''
    )
  }

  const membersAt = (id: string): readonly Category[] => {
    const key = levelOfId.get(id)
    if (key === undefined) return []
    return levels.get(key) ?? []
  }

  return {
    tokenOf,
    colorOf: (id) => token(tokenOf(id)),
    peersWearing: (id, slot) =>
      membersAt(id)
        .filter((peer) => peer.id !== id && chosen.get(peer.id) === slot)
        .map((peer) => peer.name),
    crowded: (id) => membersAt(id).length > CATEGORY_COLOR_SLOTS,
    levelSize: (id) => membersAt(id).length,
  }
}
