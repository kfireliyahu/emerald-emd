/**
 * Recovering text from a document that never says what its text is (D-146): no `ToUnicode`
 * and no font `cmap` anywhere, so no conforming reader can extract it. Only the glyph ids are
 * left, in the subsetter's original order, which is fixed in two places:
 *
 * - ASCII: Macintosh standard order makes glyphs 3–31 ASCII at `glyph + 0x1D` — the figures.
 * - Hebrew: א–ת are 27 consecutive code points, so a run exactly 27 wide pins the offset per
 *   font (a real slip: +0x330 for Arial, +0x537 for Miriam). Never hardcoded.
 *
 * Inference, checked twice: an offset only when it is the only one that fits, a run only when
 * it becomes more legible. `PdfExtract.inferredFromGlyphOrder` tells the person so.
 */

/** א through ת: 27 consecutive code points, and the anchor the width pins. */
const HEBREW_FIRST = 0x05d0
const HEBREW_LAST = 0x05ea
const HEBREW_SPAN = HEBREW_LAST - HEBREW_FIRST

/**
 * Macintosh standard glyph order is ASCII from `space` to `at`: 3 `space`, 15 `comma`,
 * 17 `period`, 19–28 the digits, 29 `colon`. On a real slip glyph 19 occurred 139 times — `0`.
 */
const ASCII_FIRST_GLYPH = 3
/**
 * Stops at 31: glyphs 3–31 arrive as C0 controls, never text, so nothing real is overwritten.
 * From 32 on they arrive as printable ASCII, where a real character and an unmapped glyph are
 * the same byte (a literal space came back as `=`). For the same reason a Latin-script
 * document cannot be helped: its broken letters read as plausible words.
 */
const ASCII_LAST_GLYPH = 0x1f
const ASCII_SHIFT = 0x1d

/**
 * Where an unmapped non-Latin glyph lands: past ASCII, below any script this app reads. Wide,
 * since real slips put Hebrew at 0x2a0 in one font and 0x99 in another.
 */
const SUSPECT_FIRST = 0x7f
const SUSPECT_LAST = 0x2ff

/**
 * How many of the 27 letters a window needs, with both ends present. Fifteen, because one
 * employer's slips a month apart used 21 and 18 letters; a higher bar would measure the month.
 */
const DENSE_ENOUGH = 15

/**
 * The offset that lays a font's glyph ids onto the Hebrew alphabet, when exactly one does.
 * Two candidates mean none: the notice is what remains.
 */
export function hebrewOffsetOf(codes: Iterable<number>): number | undefined {
  // The ASCII band is excluded: space through colon is itself a 27-wide window, and at a
  // threshold of sixteen a real slip's Miriam qualified twice and recovered nothing.
  const seen = new Set<number>()
  for (const code of codes) if (isSuspect(code)) seen.add(code)

  let found: number | undefined

  for (const low of seen) {
    if (!seen.has(low + HEBREW_SPAN)) continue

    let present = 0
    for (let at = low; at <= low + HEBREW_SPAN; at++) if (seen.has(at)) present++
    if (present < DENSE_ENOUGH) continue

    // A second fit is an ambiguity, not a better answer.
    if (found !== undefined) return undefined
    found = HEBREW_FIRST - low
  }

  return found
}

/**
 * Whether this offset carries every unrecovered code of a font onto a Hebrew letter — how a
 * font too small to pin its own width (a slip's Arial Bold: thirteen glyphs) borrows an offset
 * another font in the document earned.
 */
export function carriesToHebrew(codes: Iterable<number>, offset: number): boolean {
  let any = false
  for (const code of codes) {
    // Only broken codes are evidence: one literal space must not veto a correct offset.
    if (!isSuspect(code)) continue
    const moved = code + offset
    if (moved < HEBREW_FIRST || moved > HEBREW_LAST) return false
    any = true
  }
  return any
}

function isAsciiGlyph(code: number): boolean {
  return code >= ASCII_FIRST_GLYPH && code <= ASCII_LAST_GLYPH
}

/** A code that cannot be text as it stands, and so is a candidate to be moved. */
function isSuspect(code: number): boolean {
  return code >= SUSPECT_FIRST && code <= SUSPECT_LAST
}

/** One run, recovered. The Hebrew offset is optional: most of a payslip's runs are figures. */
export function recoverRun(text: string, hebrewOffset: number | undefined): string {
  let out = ''
  let hebrew = 0

  for (const character of text) {
    const code = character.codePointAt(0) ?? 0

    if (isAsciiGlyph(code)) {
      out += String.fromCodePoint(code + ASCII_SHIFT)
      continue
    }

    if (hebrewOffset !== undefined && isSuspect(code)) {
      const moved = code + hebrewOffset
      if (moved >= HEBREW_FIRST && moved <= HEBREW_LAST) {
        out += String.fromCodePoint(moved)
        hebrew++
        continue
      }
    }

    out += character
  }

  // Visual order to logical — pdf.js saw no Hebrew here to reorder — only for a run the
  // recovery turned into Hebrew.
  return hebrew > 0 ? [...out].reverse().join('') : out
}

/**
 * How much of a run a person could read — digits as well as letters, since here the figures
 * are broken too.
 */
export function legible(text: string): number {
  let count = 0
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    // C0 controls are what an unmapped glyph id looks like at the bottom of the
    // range, and they are never text.
    if (code < 0x20) continue
    // The symbol block is excluded though Unicode calls much of it letters: an unmapped Hebrew
    // glyph lands on `ʣ` (U+02A3) or `ʲ` (U+02B2), and counting those kept the breakage.
    if (SYMBOL_BLOCK.test(character)) continue
    if (/[\p{L}\p{N}]/u.test(character)) count++
  }
  return count
}

/** Where a misread encoding lands. Kept in step with `pdfText.ts`'s own copy. */
const SYMBOL_BLOCK = /[ -˿ -⏿]/
