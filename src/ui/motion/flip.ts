/**
 * What a FLIP does (First, Last, Invert, Play), decided with no DOM so it can be
 * tested. Pieces are laid out once, in their new places, and played back by a
 * transform — nothing animates `top` or `height`, so five hundred rows lay out
 * once per change, not once per frame.
 */

export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

interface FlipPlan {
  /** Present before and after, somewhere else: played back from where it was. */
  readonly moves: readonly { readonly key: string; readonly dx: number; readonly dy: number }[]
  /** New since the last measure: grows into place. */
  readonly enters: readonly string[]
  /** Gone since the last measure: shrinks out of where it was. */
  readonly exits: readonly string[]
}

const NOTHING: FlipPlan = { moves: [], enters: [], exits: [] }

/**
 * Less than half a pixel is a rounding difference, not a move — and a move that
 * small would cost an animation per row on every change for nothing visible.
 */
const STILL = 0.5

/**
 * The plan for one change. `before` is the pieces in view before it; `after` is
 * every one still there plus whatever is in view now. `existed` is every key
 * there was, measured or not: a row scrolled into view by a removal above is
 * not new, and one pushed out of view is not gone.
 *
 * A crowd is a list being replaced, not a row being made (D-167): more than
 * `crowd` pieces entering or leaving at once and nothing animates, moves
 * included. `parents` names the keyed piece a piece sits in, so a cell plays
 * only its own delta on top of its row's.
 */
export function planFlip({
  before,
  after,
  existed,
  crowd,
  parents = new Map(),
}: {
  before: ReadonlyMap<string, Box>
  after: ReadonlyMap<string, Box>
  existed: ReadonlySet<string>
  crowd: number
  parents?: ReadonlyMap<string, string>
}): FlipPlan {
  const enters = [...after.keys()].filter((key) => !existed.has(key))
  const exits = [...before.keys()].filter((key) => !after.has(key))
  if (enters.length + exits.length > crowd) return NOTHING

  const delta = new Map<string, { dx: number; dy: number }>()
  for (const [key, last] of after) {
    const first = before.get(key)
    if (first === undefined) continue
    delta.set(key, { dx: first.left - last.left, dy: first.top - last.top })
  }
  const moves: { key: string; dx: number; dy: number }[] = []
  for (const [key, own] of delta) {
    const parent = parents.get(key)
    const carried = parent === undefined ? undefined : delta.get(parent)
    const dx = own.dx - (carried?.dx ?? 0)
    const dy = own.dy - (carried?.dy ?? 0)
    if (Math.abs(dx) >= STILL || Math.abs(dy) >= STILL) moves.push({ key, dx, dy })
  }
  return { moves, enters, exits }
}

/**
 * Whether a box is worth measuring: inside the part of the scroller you can
 * see, or within one margin of it — a row just below the edge slides up into
 * view when one above it goes, and should not pop. Everything further away
 * changes place unseen, so a five-hundred-row sheet animates the thirty you can
 * see and not the rest.
 */
export function inView(box: Box, view: Box, margin: number): boolean {
  return (
    box.top + box.height >= view.top - margin &&
    box.top <= view.top + view.height + margin &&
    box.left + box.width >= view.left - margin &&
    box.left <= view.left + view.width + margin
  )
}
