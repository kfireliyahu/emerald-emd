import type { Category, CategoryKind, NewCategory } from '@/data/repositories/categoryRepository.ts'

/**
 * The two decisions behind *create the category you just typed* (D-158), kept
 * out of `CategoryPicker` so a test can hold them: both fail silently — a
 * missing offer looks like a missing feature, a twin looks like success.
 */

/**
 * Whether to offer to create `typed`: unless the name is taken (a category's own
 * name or full path) — not "unless something matched", since the picker filters
 * by substring and `Coffee` is a fair sibling of `Coffee shops`. Case- and
 * whitespace-insensitive.
 */
export function offersCreate(categories: readonly Category[], typed: string): boolean {
  const needle = typed.trim().toLocaleLowerCase()
  if (needle === '') return false
  return !categories.some(
    (category) =>
      category.name.toLocaleLowerCase() === needle || category.path.toLocaleLowerCase() === needle,
  )
}

/**
 * The category this create would duplicate: same name under the same parent.
 * `createCategory` does not check, so the form does, and chooses the existing
 * one rather than refusing. The parent compares as `id ?? ''` on both sides:
 * the form holds the top level as `''`, a top-level category as `undefined`.
 */
export function twinOf(
  categories: readonly Category[],
  name: string,
  parentId: string | undefined,
): Category | undefined {
  const needle = name.trim().toLocaleLowerCase()
  if (needle === '') return undefined
  return categories.find(
    (category) =>
      category.name.toLocaleLowerCase() === needle &&
      (category.parentId ?? '') === (parentId ?? ''),
  )
}

/**
 * What the picker's create form asks `createCategory` for: the form
 * holds the top level as `''`, as a select's value must be. Under a parent the
 * kind is the parent's — `createCategory` enforces it whatever it is sent.
 */
export function inlineCategory(draft: {
  readonly name: string
  readonly kind: CategoryKind
  readonly parentId: string
}): NewCategory {
  const name = draft.name.trim()
  if (draft.parentId !== '') return { name, kind: draft.kind, parentId: draft.parentId }
  return { name, kind: draft.kind }
}
