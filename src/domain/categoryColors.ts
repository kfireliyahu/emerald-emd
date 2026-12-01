/**
 * The category palette's names; the hues are CSS tokens in
 * src/ui/theme/tokens.css (D-088). A category's colour is stored as one of
 * these names, so a name never changes meaning (D-314).
 */

/** How many hues there are. */
export const CATEGORY_COLOR_SLOTS = 11

/** The token names, in the order the picker offers them. */
export const CATEGORY_COLOR_TOKENS: readonly string[] = Array.from(
  { length: CATEGORY_COLOR_SLOTS },
  (_, index) => `category-${index + 1}`,
)
