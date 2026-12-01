/**
 * **How the app is laid out inside the frame**, from its width and the height
 * under the strip — out of `Frame.tsx` so the check lays it out as a visitor's.
 * Down to `MOVIE_BELOW`, the app is laid out at least `LAYOUT_LEAST` wide (plus
 * the paper beside it) and drawn scaled to fit, filling the strip's leftover
 * height. Below it, a crop (D-415): the whole app shrunk is unreadable on a
 * phone, so a window at `CROP_SCALE` shows the action (`cropAt`).
 */

/**
 * The narrowest the app is laid out at, in px. Measured: the receipt's sheet is
 * 904 px of fixed columns, beside the 200 px sidebar (expanded, since the tour
 * clicks a format under Formats) and a 10 px scrollbar. Narrower, the sheet
 * scrolls sideways and its `+` and row icons sit off its edge.
 */
export const LAYOUT_LEAST = 1120

/**
 * Below this frame width, in px, a movie drawn as a crop: low enough that a
 * 768-wide tablet with a margin either side (a 719 frame) can still take it over.
 */
export const MOVIE_BELOW = 690

/**
 * The picture beside the app (a receipt being typed in), in the app's own
 * pixels: the app gives up this much width while it shows, so the sheet and the
 * paper sit side by side and neither covers the other. In a crop it is a small
 * card in the corner instead (`frame.css`), since the window is on the sheet.
 */
export const BESIDE_WIDTH = 260

/**
 * **The papers a tour shows beside the app**, as `scripts/make-demo-receipt.cjs`
 * draws them: what each shows, said for a screen reader, and its size in CSS
 * pixels, so the column keeps its height before the picture arrives. Each has
 * a `-dark` version, its own paper rather than an inversion, shown in dark.
 */
export const PAPERS: Readonly<Record<string, { readonly alt: string; readonly width: number; readonly height: number }>> = {
  'receipt.png': { alt: 'A grocery receipt: four lines and the total printed under them', width: 240, height: 386 },
  'timesheet.png': { alt: 'A paper timesheet for September: two days, the second with no end time', width: 240, height: 274 },
}

/** A paper's dark version, by name: `receipt.png` is `receipt-dark.png`. */
export function darkPaper(name: string): string {
  return name.replace(/(\.[a-z]+)$/i, '-dark$1')
}

/**
 * The crop's scale: the app's 13 px text at 9.75 px, which a phone reads, and a
 * window 497 app pixels wide in the host page's 375 column — wide enough for
 * what a charge's row holds, its date, merchant and amount (466 px of text),
 * which is the first thing the tour outlines. At 0.8 the amount was cut.
 */
export const CROP_SCALE = 0.75

/** How tall the app is laid out in a crop: a laptop's window, so it lays out as on one. */
export const CROP_HEIGHT = 720

/** What a crop keeps between a box too big for the window and the window's edge, in app pixels. */
export const CROP_MARGIN = 16

/** How far inside the window's edge a crop keeps the ring's centre, in app pixels: the whole ring and a margin. */
export const RING_ROOM = 2 * CROP_MARGIN

interface AppLayout {
  /** Drawn size over laid-out size; 1 at or above `LAYOUT_LEAST`. */
  readonly scale: number
  /** Watched, never taken over — and drawn as a crop. */
  readonly movie: boolean
  /** The app iframe's own width and height, before it is scaled. */
  readonly width: number
  readonly height: number
  /** The picture's drawn width, or 0 when there is none or it is a card in a crop's corner. */
  readonly beside: number
}

export function layoutOf(frameWidth: number, viewportHeight: number, beside: boolean): AppLayout {
  const width = Math.max(1, frameWidth)
  if (width < MOVIE_BELOW) {
    return {
      scale: CROP_SCALE,
      movie: true,
      width: LAYOUT_LEAST,
      height: Math.round(Math.max(CROP_HEIGHT, Math.max(0, viewportHeight) / CROP_SCALE)),
      beside: 0,
    }
  }
  const scale = Math.min(1, width / (LAYOUT_LEAST + (beside ? BESIDE_WIDTH : 0)))
  const laidOut = width / scale
  return {
    scale,
    movie: false,
    width: Math.round(laidOut - (beside ? BESIDE_WIDTH : 0)),
    height: Math.round(Math.max(0, viewportHeight) / scale),
    beside: beside ? Math.round(BESIDE_WIDTH * scale) : 0,
  }
}

interface Size {
  readonly width: number
  readonly height: number
}

interface Area {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/**
 * **Where a crop's window sits on the app**: its top-left corner, in the app's
 * pixels. The box is centred, or, wider or taller than the window (a whole
 * sheet row), its start is kept a margin from the edge so a row reads from its
 * first cell. Never past the app's edges, except under `held` (viewport pixels
 * the paper's card covers on the right). With no box it stays where it was. The
 * ring wins: the window moves as little as it takes to hold `ring` `RING_ROOM` in.
 */
export function cropAt(
  box: Area | undefined,
  app: Size,
  viewport: Size,
  scale: number,
  was: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
  held = 0,
  ring?: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  if (box === undefined || (box.width === 0 && box.height === 0)) return was
  const window = { width: viewport.width / scale, height: viewport.height / scale }
  const open = Math.max(1, window.width - held / scale)
  const along = (start: number, size: number, room: number, whole: number, point?: number): number => {
    let at = size + 2 * CROP_MARGIN > room ? start - CROP_MARGIN : start + size / 2 - room / 2
    if (point !== undefined) at = Math.min(Math.max(at, point + RING_ROOM - room), point - RING_ROOM)
    return Math.round(Math.min(Math.max(0, at), Math.max(0, whole - room)))
  }
  return {
    x: along(box.left, box.width, open, app.width, ring?.x),
    y: along(box.top, box.height, window.height, app.height, ring?.y),
  }
}
