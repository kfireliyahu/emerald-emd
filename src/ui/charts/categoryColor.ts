/**
 * Which colour a category is drawn in — a CSS variable reference, never a hex:
 * the tokens (`tokens.css`) have a lifted variant for the dark page, and a hex
 * chosen against one theme is wrong on the other. Nothing relies on colour
 * alone: every segment is also named beside the chart (docs/11).
 *
 * This module cannot see the rest of the chart; `categoryPalette.ts` resolves
 * a whole taxonomy so two categories never share a hue.
 */

import { CATEGORY_COLOR_SLOTS, CATEGORY_COLOR_TOKENS } from '@/domain/categoryColors.ts'

export { CATEGORY_COLOR_SLOTS, CATEGORY_COLOR_TOKENS }

/** Uncategorized: visible, and deliberately not a hue. */
export const UNCATEGORIZED_COLOR_TOKEN = 'category-none'

/**
 * `var(--color-category-3)`, which is what an SVG attribute wants.
 *
 * Check the variable is actually emitted before reaching for one here: Tailwind
 * v4 ships only the `@theme` variables a class name uses, so anything else
 * resolves to nothing, silently and in one theme only (D-088). The category
 * palette is plain `:root` for that reason.
 */
export function token(name: string): string {
  return `var(--color-${name})`
}

/**
 * A stable slot from an id. FNV-1a rather than a sum of char codes: ids like
 * `cat:groceries` and `cat:gifts` would sum to near-identical numbers, exactly
 * where two adjacent segments must not share a hue. `categoryPalette.ts`
 * starts its search here, so a taxonomy that never collides keeps its hashed
 * colours.
 */
export function slotOf(id: string): number {
  let hash = 0x81_1c_9d_c5
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index)
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0
  }
  return hash % CATEGORY_COLOR_SLOTS
}
