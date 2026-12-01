import { useMemo } from 'react'

import type { Category } from '@/data/repositories/categoryRepository.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { resolvePalette, type CategoryPalette } from '@/ui/charts/categoryPalette.ts'

/**
 * A category as a dot and a name, never a coloured background (D-314): the name
 * says which, so nothing relies on colour alone. The palette is resolved once
 * over the taxonomy by the caller (`useCategoryPalette`), so a dot cannot
 * disagree with the donut's wedge. It isolates the name itself, because the
 * ellipsis must sit on the `dir="auto"` element or a Hebrew name shows its tail.
 */
export function CategoryMark({
  color,
  children,
  muted = false,
}: {
  /** `palette.colorOf(id)`. */
  readonly color: string
  /** The category's name or path, as it came out of the document. */
  readonly children: string
  readonly muted?: boolean
}) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${muted ? 'text-ink-secondary' : ''}`}>
      <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span title={children} className="flex min-w-0">
        <Bidi className="min-w-0 truncate">{children}</Bidi>
      </span>
    </span>
  )
}

/** The resolved palette for a taxonomy, memoised on the list. */
export function useCategoryPalette(categories: readonly Category[]): CategoryPalette {
  return useMemo(() => resolvePalette(categories), [categories])
}
