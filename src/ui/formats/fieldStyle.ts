/**
 * The class names and words an entry's fields share.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { type ShowAs } from '@/domain/format/view/ways.ts'
import { type LinkedRow } from '@/ui/formats/LinkViews.tsx'

export const NO_LINKED: ReadonlyMap<string, LinkedRow> = new Map()
export const NO_LABELS: ReadonlyMap<string, string> = new Map()

/** What `focusing` holds to focus the first refused field on the page, wherever it is. */
export const FIRST_PROBLEM = ' first-problem'

/**
 * The look of a field on the page: **a hairline under it at rest**, the box
 * drawn when it is pointed at and the accent when it is typed in — the amount
 * input's treatment, so a filled entry still reads as text and an empty one
 * reads as a form (M64 F10, D-627; it was no edge at all until pointed at,
 * D-294, and a new entry's fields could not be found).
 */
export const SEAMLESS =
  'min-h-8 -mx-2 border border-transparent border-b-hairline-strong bg-transparent px-2 py-0.5 outline-none ' +
  'hover:border-hairline-strong focus:border-accent focus:bg-elevated ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * A figure's field as wide as what is in it (or its placeholder), so the figure
 * sits by its name rather than at the far end of a wide box (M64 F10).
 */
export const HUG = 'min-w-16 [field-sizing:content]'

/** The ways a value is typed into, so the hint about leaving the field means something. */
export const TYPED: ReadonlySet<ShowAs> = new Set<ShowAs>([
  'line',
  'mono',
  'figure',
  'large',
  'written',
  'unit',
  'bar',
  'ring',
  'slider',
  'date',
  'relative',
  'both',
  'month',
  'datetime',
  'clock',
])

/**
 * The ways a figure keeps in the line under the title (M53 U3): a figure
 * written as it is. A large figure, a bar, a ring and a slider claim the room
 * of the figures part.
 */
export const IN_LINE: ReadonlySet<ShowAs> = new Set<ShowAs>(['figure', 'written', 'unit'])

/** The ways that open a field when pressed, and are drawn until then (D-402). */
export const PRESSED_OPEN: ReadonlySet<ShowAs> = new Set<ShowAs>(['bar', 'ring', 'unit', 'relative'])
