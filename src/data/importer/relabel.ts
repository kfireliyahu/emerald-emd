/**
 * The page's words from OCR, its figures from the PDF (D-146, D-147). The PDF's glyph ids make
 * every amount exact, but without an encoding pdf.js splits words as if Latin (`ביטוח` arrives
 * as `ביטו`); OCR reads the words whole but got 41 of 45 figures on a real slip. This is the
 * join, pure geometry — no DOM, tesseract or pdf.js. A run keeps its text unless OCR has
 * something for that exact place, so the pass is never worse than not running.
 */

import { containsHebrew } from '@/core/text.ts'

/** A word the OCR pass found, in the page's own coordinates. */
export interface OcrWord {
  readonly text: string
  /** Centre of the word's box, in PDF points from the bottom-left of the page. */
  readonly x: number
  readonly y: number
}

/** The part of a text run this module needs: where it is and what it says. */
export interface PlacedRun {
  readonly text: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly size: number
}

/**
 * How far above the baseline a word's centre may sit and still belong to this
 * run, as a fraction of the font size — and how far below.
 *
 * Asymmetric because a baseline is not the middle of a line: letters rise well
 * above it and only descenders fall below. Measured against a real slip's
 * fourfold render, where a tighter box lost the tall Hebrew forms and a
 * symmetric one stole words from the row beneath.
 */
const ABOVE = 0.9
const BELOW = 0.3

/** A word's centre may sit this far outside a run's horizontal span, in points. */
const SLACK = 1

/**
 * The words that fall inside one run's box, right to left.
 *
 * Right to left because these are Hebrew: the run's own order was never
 * trustworthy — that is the whole reason OCR is here — so the order is taken
 * from the geometry instead, which is the one thing both sides agree on.
 */
export function wordsIn(run: PlacedRun, words: readonly OcrWord[]): readonly OcrWord[] {
  const top = run.y + run.size * ABOVE
  const bottom = run.y - run.size * BELOW
  const left = run.x - SLACK
  const right = run.x + run.width + SLACK

  return words
    .filter((word) => word.y <= top && word.y >= bottom && word.x >= left && word.x <= right)
    .sort((a, b) => b.x - a.x)
}

/**
 * One run's text, from OCR where OCR has any, and unchanged otherwise.
 *
 * **Only runs that came out as Hebrew are offered up.** A run of figures is
 * already exact and has nothing to gain and everything to lose — that is the
 * whole bargain of this module, and it is enforced here rather than trusted to
 * a caller.
 */
export function relabel(run: PlacedRun, words: readonly OcrWord[]): string {
  // A Hebrew test and not a "does it have letters" one, because it is asked of
  // the **recovered** text: an unrecovered run is symbol-block characters that
  // Unicode calls letters, and a run nothing could recover is a run nothing
  // knows the position of, so it must not be handed to OCR either.
  if (!containsHebrew(run.text)) return run.text
  const found = wordsIn(run, words)
  if (found.length === 0) return run.text
  return found.map((word) => word.text).join(' ')
}

