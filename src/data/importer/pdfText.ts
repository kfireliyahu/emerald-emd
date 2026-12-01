/**
 * A PDF payslip as the lines a template is written against. A PDF has glyphs at coordinates,
 * not lines, and rebuilding lines wrongly is invisible: the arithmetic can still add up.
 *
 * pdf.js does the fonts, CMaps and bidi — where a hand-rolled reader mangles Hebrew — loaded
 * on demand from the app's own origin (D-124), on the main thread: the shell's CSP has no
 * `worker-src`. A lying document is corrected from its fonts (`repairFromFonts`); a scanned
 * slip with no text layer is said so in a sentence.
 */

import { glyphChartsFromPdf, type GlyphChart } from './pdfFontMap.ts'
import { carriesToHebrew, hebrewOffsetOf, legible, recoverRun } from './glyphOrder.ts'
import { relabel, type OcrWord } from './relabel.ts'


/** One run of text, as pdf.js hands it over: placed by its left edge. */
export interface PdfTextItem {
  readonly text: string
  /** The left edge, in points, from the bottom-left of the page. */
  readonly x: number
  /** The baseline, in points. Larger is higher up the page. */
  readonly y: number
  readonly width: number
  /** The font size, which is what decides whether two runs are on one line. */
  readonly size: number
  /** pdf.js's own answer, from its bidi pass. */
  readonly rtl: boolean
  /** Which font set this run. Two runs of one font share an encoding, or share a broken one. */
  readonly font?: string
}

/**
 * Where one line sits on its page, in PDF user space: points from the bottom-left. Unrotated
 * and unscaled — the viewer converts (`convertToViewportPoint`); viewport pixels would measure
 * a window since resized.
 */
export interface LineBox {
  /** 1-based, the way pdf.js numbers pages. */
  readonly page: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** One line of a document, and the box it was read off. */
interface PlacedLine {
  readonly text: string
  /** Absent for the empty line a blank page contributes. */
  readonly box: LineBox | undefined
}

/** A page's own size in points, for a viewer that has to lay one out. */
interface PageSize {
  readonly width: number
  readonly height: number
}

/**
 * Enough to draw the document beside what was read off it (D-168): `lines` is one entry per
 * line of `text`, from the same pass, so a template's line number indexes straight into it.
 */
export interface DocumentLayout {
  readonly pages: readonly PageSize[]
  readonly lines: readonly (LineBox | undefined)[]
}

type PdfExtract =
  | {
      readonly kind: 'text'
      readonly text: string
      readonly pages: number
      /**
       * A font on the page has no readable encoding, so its words are not words. The figures
       * usually survive, so this is a note, not a refusal; a document stating no encoding at
       * all breaks the figures too, and that is `inferredFromGlyphOrder`.
       */
      readonly unreadableLabels: boolean
      /**
       * The document does not say what its text is; this text was worked out from its glyph
       * order (D-146). Where the text came from, for the person confirming — both
       * reconciliation proofs still have to pass.
       */
      readonly inferredFromGlyphOrder: boolean
      /** Where every line of `text` is on its page (D-168), so "taken from line 34" can be shown. */
      readonly layout: DocumentLayout
    }
  /** A scan. Every page rendered and not one glyph in any of them. */
  | { readonly kind: 'noTextLayer'; readonly pages: number }
  | { readonly kind: 'failed'; readonly reason: string }

/**
 * Two runs share a line when their baselines are within this share of a font size. Generous:
 * a Hebrew label and its Latin figure are set in different fonts and sizes.
 */
const SAME_LINE = 0.5

/** A gap smaller than this share of a font size is kerning, not a space. */
const NO_GAP = 0.2

/** And a space is about this wide, which is what turns a gap into a count of them. */
const SPACE = 0.3

/**
 * A gap of more font sizes than this, followed by a word, is a panel edge — a payslip prints
 * payments, deductions and totals side by side at the same heights, and merging them handed a
 * deductions total to the pension row, which no proof checks (D-138). A gap followed by a
 * figure is an empty cell, not an edge. Measured on a real slip: 85% of gaps are under 8.3,
 * panel gaps run 13–55. Splitting a table is harmless; merging panels invents a figure.
 */
const PANEL_GAP = 8

/**
 * Whether any font here sets text that is not text: a subset font with no `ToUnicode` map,
 * whose Hebrew decodes as maths operators and Latin-1 punctuation. Judged per font (only some
 * are broken) and per run, not per character: on a real slip the broken font also set the
 * figures, 353 digits against 93 symbols, and a per-font count passed it.
 */
export function unreadableLabels(items: readonly PdfTextItem[]): boolean {
  const garbled = new Map<string, number>()

  for (const item of items) {
    if (!isGarbled(item.text)) continue
    const font = item.font ?? ''
    garbled.set(font, (garbled.get(font) ?? 0) + 1)
  }

  // Three runs, so a single odd glyph — a currency sign, a bullet, a stray
  // ligature — is never enough to condemn a font that reads perfectly.
  for (const count of garbled.values()) if (count >= 3) return true
  return false
}

/**
 * A run that is not a word and not a number: at least two symbol-block characters,
 * outnumbering everything legible. `ª»«¬ª` qualifies; `€`, `30,900.00` and an em dash do not.
 */
function isGarbled(text: string): boolean {
  let legible = 0
  let symbols = 0
  for (const character of text) {
    if (/\s/.test(character)) continue
    // Tested before the letter check: µ, ø and æ are letters in their own right
    // and are also where a misread encoding lands.
    if (SYMBOL_BLOCK.test(character)) symbols++
    else if (/[\p{L}0-9]/u.test(character)) legible++
  }
  return symbols >= 2 && symbols > legible
}

/**
 * Latin-1 supplement, IPA, general punctuation, arrows and maths — where a misread encoding
 * lands. Some are letters (µ, ø, æ), so this is tested before a letter is.
 */
const SYMBOL_BLOCK = /[\u00a0-\u02ff\u2000-\u23ff]/

/**
 * The lines of a page with the box each was read off (D-168). The text is made out of these —
 * `linesFromItems` is this with the boxes dropped — so a line and its box cannot drift apart.
 * An empty page still contributes one line: the numbering downstream counts it.
 */
export function placeLines(items: readonly PdfTextItem[], page: number): readonly PlacedLine[] {
  const real = items.filter((item) => item.text.trim() !== '')
  if (real.length === 0) return [BLANK]

  const rightToLeft = isRightToLeft(real)

  // Top of the page first: a PDF's y grows upward, and producers emit runs in any order.
  const sorted = [...real].sort((a, b) => b.y - a.y)

  const lines: PdfTextItem[][] = []
  let current: PdfTextItem[] = []
  let baseline = Number.NaN

  for (const item of sorted) {
    const tolerance = Math.max(1, item.size * SAME_LINE)
    if (current.length === 0 || Math.abs(item.y - baseline) <= tolerance) {
      if (current.length === 0) baseline = item.y
      current.push(item)
      continue
    }
    lines.push(current)
    current = [item]
    baseline = item.y
  }
  if (current.length > 0) lines.push(current)

  const placed = lines
    .flatMap((line) => joinLine(line, rightToLeft))
    .map((piece) => ({ text: piece.text, box: boxOf(piece.items, page) }))
  return placed.length === 0 ? [BLANK] : placed
}

const BLANK: PlacedLine = { text: '', box: undefined }

/** The text alone, which is all any reader of a document has ever wanted. */
export function linesFromItems(items: readonly PdfTextItem[]): string {
  return placeLines(items, 1)
    .map((line) => line.text)
    .join('\n')
}

/**
 * How far above and below its baseline a line is drawn, as a share of its largest font —
 * approximate, rather than reading font metrics. Generous on purpose: a short box clips a
 * Hebrew descender and looks misregistered.
 */
const ASCENT = 0.9
const DESCENT = 0.25

function boxOf(items: readonly PdfTextItem[], page: number): LineBox | undefined {
  if (items.length === 0) return undefined

  let left = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let top = Number.NEGATIVE_INFINITY
  let bottom = Number.POSITIVE_INFINITY

  for (const item of items) {
    const size = Math.max(item.size, 1)
    left = Math.min(left, item.x)
    right = Math.max(right, item.x + item.width)
    top = Math.max(top, item.y + size * ASCENT)
    bottom = Math.min(bottom, item.y - size * DESCENT)
  }

  return { page, x: left, y: bottom, width: right - left, height: top - bottom }
}

/**
 * Which way the page reads, decided on runs that carry letters: pdf.js calls digits and
 * punctuation `ltr`, and they are most of a Hebrew payslip's runs.
 */
function isRightToLeft(items: readonly PdfTextItem[]): boolean {
  const words = items.filter((item) => /\p{L}/u.test(item.text))
  if (words.length === 0) return false
  return words.filter((item) => item.rtl).length * 2 >= words.length
}

/**
 * One line's runs in reading order, the gaps as spaces, split where a gap is a panel edge.
 * Descending x on a right-to-left page gives the logical string a `.txt` of the slip has;
 * ascending x would swap the employer and employee columns, which still reconciles (D-138).
 * Gaps stay proportional: the label ends at the first double space, and an empty column is a
 * gap where a figure would be.
 */
function joinLine(
  items: readonly PdfTextItem[],
  rightToLeft: boolean,
): readonly { readonly text: string; readonly items: readonly PdfTextItem[] }[] {
  const ordered = [...items].sort((a, b) => (rightToLeft ? b.x - a.x : a.x - b.x))

  const pieces: { text: string; items: PdfTextItem[] }[] = []
  let line = ''
  let members: PdfTextItem[] = []
  let edge = Number.NaN

  for (const item of ordered) {
    const size = Math.max(item.size, 1)
    if (line !== '') {
      // The distance from where the previous run ended to where this one starts,
      // measured in the direction the line is read.
      const gap = rightToLeft ? edge - (item.x + item.width) : item.x - edge

      if (gap > size * PANEL_GAP && startsWithWord(item.text)) {
        // Another panel: its own line and box, keeping its place in reading order.
        pieces.push({ text: line.trimEnd(), items: members })
        line = ''
        members = []
      } else if (gap > size * NO_GAP) {
        line += ' '.repeat(Math.max(1, Math.round(gap / (size * SPACE))))
      }
    }
    line += item.text
    members.push(item)
    edge = rightToLeft ? item.x : item.x + item.width
  }

  if (line.trimEnd() !== '') pieces.push({ text: line.trimEnd(), items: members })
  return pieces
}

/** Does this run open with a word? A panel starts with its name; a column does not. */
function startsWithWord(text: string): boolean {
  return /^\s*\p{L}/u.test(text)
}

/**
 * What a read is doing now, for a surface to say (D-171). Only the expensive stages: loading
 * the reader (1.7 MB, D-141), the font repair (a second read of the file), and OCR at about
 * four seconds a page (D-147).
 */
export type ReadStage =
  | { readonly kind: 'loading' }
  | { readonly kind: 'reading'; readonly page: number; readonly pages: number }
  | { readonly kind: 'recovering'; readonly page: number }
  | { readonly kind: 'ocr'; readonly page: number }

/**
 * Read a PDF into the text a template runs against. Never throws for anything the document
 * did: encrypted, damaged or a photograph is a sentence the surface says.
 */
export async function extractPdfText(
  bytes: Uint8Array,
  onStage?: (stage: ReadStage) => void,
): Promise<PdfExtract> {
  const stage = (next: ReadStage): void => onStage?.(next)
  stage({ kind: 'loading' })
  let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs')
  try {
    pdfjs = await loadPdfJs()
  } catch (error) {
    return { kind: 'failed', reason: `The PDF reader could not be loaded: ${String(error)}` }
  }

  try {
    const document = await pdfjs.getDocument({
      ...openOptions(bytes),
      // The `ToUnicode` map, which `repairFromFonts` needs to invert when a
      // document turns out to be lying about its own text.
      fontExtraProperties: true,
    }).promise

    // The lines of every page and the pages' sizes; the text is joined out of these.
    const placed: PlacedLine[] = []
    const sizes: PageSize[] = []
    let unreadable = false
    let inferred = false

    // Only read out of the file when the text says it is needed. A document
    // whose fonts tell the truth never pays for this.
    let charts: readonly GlyphChart[] | undefined
    // Hebrew offsets per font, earned on an earlier page: a sparse second page borrows what the
    // dense first page pinned (D-146).
    const offsets = new Map<string, number>()

    for (let number = 1; number <= document.numPages; number++) {
      stage({ kind: 'reading', page: number, pages: document.numPages })
      const page = await document.getPage(number)
      const content = await page.getTextContent()
      let items: readonly PdfTextItem[] = content.items.flatMap(toItem)

      if (unreadableLabels(items)) {
        stage({ kind: 'recovering', page: number })
        charts ??= await glyphChartsFromPdf(bytes).catch(() => [])
        // `getTextContent` leaves the font objects unresolved — only the render pass puts them
        // in `commonObjs`, and asking for one first throws — so run it, on this page only.
        await page.getOperatorList().catch(() => undefined)
        items = await repairFromFonts(items, page, charts)

        // The last rung: no `cmap` in the fonts, no `ToUnicode` in the document — only the
        // glyphs' order is left (D-146).
        if (unreadableLabels(items)) {
          const recovered = repairFromGlyphOrder(items, offsets)
          if (recovered !== undefined) {
            items = recovered
            inferred = true

            // Then the words, from a picture of the page (D-147): the glyph order recovers the
            // figures exactly, the words only as far as pdf.js's segmentation goes. Only on a
            // page whose text the file does not state.
            stage({ kind: 'ocr', page: number })
            const words = await pageWords(page, bytes)
            if (words.length > 0) {
              items = items.map((item) => ({ ...item, text: relabel(item, words) }))
            }
          }
        }
      }

      const size = page.getViewport({ scale: 1 })
      sizes.push({ width: size.width, height: size.height })
      placed.push(...placeLines(items, number))
      unreadable ||= unreadableLabels(items)
    }

    const text = placed.map((line) => line.text).join('\n')
    if (text.trim() === '') return { kind: 'noTextLayer', pages: document.numPages }
    return {
      kind: 'text',
      text,
      pages: document.numPages,
      unreadableLabels: unreadable,
      inferredFromGlyphOrder: inferred,
      layout: { pages: sizes, lines: placed.map((line) => line.box) },
    }
  } catch (error) {
    return { kind: 'failed', reason: reasonFor(error) }
  }
}

/**
 * Put the fonts' own account of their glyphs back over the document's: printed character →
 * its code (inverting the document's `ToUnicode`) → the glyph (the same number in a composite
 * font) → what the font's `cmap` says it is.
 *
 * A chart is kept only when it yields more letters than the font had, so a wrong one is
 * discarded and a readable document cannot get worse. A run that comes back Hebrew is reversed:
 * its glyphs are in visual order, which pdf.js's bidi left alone (`כ"הס` → `סה"כ`).
 */
async function repairFromFonts(
  items: readonly PdfTextItem[],
  page: { commonObjs: { get(name: string): unknown } },
  charts: readonly GlyphChart[],
): Promise<readonly PdfTextItem[]> {
  if (charts.length === 0) return items

  const byFont = new Map<string, PdfTextItem[]>()
  for (const item of items) {
    const font = item.font ?? ''
    const found = byFont.get(font)
    if (found === undefined) byFont.set(font, [item])
    else found.push(item)
  }

  const repaired = new Map<PdfTextItem, PdfTextItem>()

  for (const [font, group] of byFont) {
    if (!unreadableLabels(group)) continue

    const codes = codesOf(page, font)
    if (codes === undefined) continue

    let best: { readonly gain: number; readonly texts: readonly string[] } | undefined
    for (const chart of charts) {
      const texts = group.map((item) => decodeRun(item.text, codes, chart))
      const gain = texts.reduce((total, text, index) => {
        const was = letters(group[index]?.text ?? '')
        return total + (letters(text) - was)
      }, 0)
      if (gain > 0 && (best === undefined || gain > best.gain)) best = { gain, texts }
    }
    if (best === undefined) continue

    group.forEach((item, index) => {
      const text = best.texts[index]
      if (text === undefined || text === item.text) return
      repaired.set(item, { ...item, text, rtl: item.rtl || mostlyHebrew(text) })
    })
  }

  return items.map((item) => repaired.get(item) ?? item)
}

/**
 * How long a page may take to draw, and to be read, before its words are given up. Generous:
 * a real slip draws in under a second and reads in about four; this is for the case that
 * never finishes.
 */
const RENDER_DEADLINE_MS = 20_000
const OCR_DEADLINE_MS = 60_000

/**
 * The promise's value, or a flag saying it never came — not `T | undefined`, since `render`
 * resolves to `undefined` on success.
 */
type Deadline<T> = { readonly done: true; readonly value: T } | { readonly done: false }

async function raceDeadline<T>(work: Promise<T>, ms: number): Promise<Deadline<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work.then((value) => ({ done: true, value }) as const),
      new Promise<{ readonly done: false }>((resolve) => {
        timer = setTimeout(() => resolve({ done: false }), ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Draw one page and read the words off the picture (D-147). Nothing without a `document` (the
 * plugin, the tests): the figures are the same either way. Tesseract's four megabytes arrive
 * behind a dynamic import, fetched only by documents that need them (D-141).
 */
async function pageWords(
  page: {
    getViewport(options: { scale: number }): { width: number; height: number }
    render(options: Record<string, unknown>): { promise: Promise<unknown> }
  },
  bytes: Uint8Array,
): Promise<readonly OcrWord[]> {
  void bytes
  if (typeof document === 'undefined') return []

  try {
    const { readPage, RENDER_SCALE } = await import('./ocr.ts')

    const viewport = page.getViewport({ scale: RENDER_SCALE })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)

    // The reading below does not depend on any of this, so a page that will
    // not draw costs the labels and nothing else.
    if (!(await paintPage(page, canvas, viewport))) return []

    const read = await raceDeadline(readPage(canvas, viewport.height / RENDER_SCALE), OCR_DEADLINE_MS)
    return read.done ? read.value : []
  } catch {
    // A page that would not draw, or a model that would not load. The reading
    // stands on the arithmetic alone, which is what it did before this existed.
    return []
  }
}

/**
 * The rung for a document that states nothing about its text (D-146), applied to every font on
 * the page once one is flagged: an unmapped digit glyph is a C0 control and trips no test. Two
 * passes — each font pins what offset it can by its own width, then a font too small to pin
 * one borrows, only when exactly one earned offset carries all of it onto letters. Nothing is
 * kept that does not read better.
 */
function repairFromGlyphOrder(
  items: readonly PdfTextItem[],
  offsets: Map<string, number>,
): readonly PdfTextItem[] | undefined {
  const byFont = new Map<string, PdfTextItem[]>()
  for (const item of items) {
    const font = item.font ?? ''
    const found = byFont.get(font)
    if (found === undefined) byFont.set(font, [item])
    else found.push(item)
  }

  const codesOfFont = new Map<string, Set<number>>()
  for (const [font, group] of byFont) {
    const codes = new Set<number>()
    for (const item of group) {
      for (const character of item.text) codes.add(character.codePointAt(0) ?? 0)
    }
    codesOfFont.set(font, codes)
    // Pinned by width, and only when a single alignment fits.
    if (offsets.has(font)) continue
    const own = hebrewOffsetOf(codes)
    if (own !== undefined) offsets.set(font, own)
  }

  // What this document has proved anywhere, which is what a thin font may
  // borrow from. Deduplicated: two fonts of one family pin the same offset.
  const earned = new Set(offsets.values())

  const repaired = new Map<PdfTextItem, PdfTextItem>()

  for (const [font, group] of byFont) {
    let offset = offsets.get(font)

    if (offset === undefined) {
      const codes = codesOfFont.get(font) ?? new Set<number>()
      const fits = [...earned].filter((candidate) => carriesToHebrew(codes, candidate))
      // One is an answer. Two is an ambiguity, and none is a font of figures,
      // which the ASCII band handles without an offset at all.
      if (fits.length === 1) offset = fits[0]
    }

    for (const item of group) {
      const text = recoverRun(item.text, offset)
      if (text === item.text) continue
      if (legible(text) <= legible(item.text)) continue
      repaired.set(item, { ...item, text, rtl: item.rtl || mostlyHebrew(text) })
    }
  }

  if (repaired.size === 0) return undefined
  return items.map((item) => repaired.get(item) ?? item)
}

/** The document's `ToUnicode`, inverted: the character it claims → the code. */
function codesOf(
  page: { commonObjs: { get(name: string): unknown } },
  font: string,
): ReadonlyMap<string, number> | undefined {
  let loaded: unknown
  try {
    loaded = page.commonObjs.get(font)
  } catch {
    return undefined
  }

  const map = (loaded as { toUnicode?: { _map?: unknown } } | undefined)?.toUnicode?._map
  if (!Array.isArray(map)) return undefined

  const codes = new Map<string, number>()
  map.forEach((value: unknown, code: number) => {
    if (typeof value !== 'string' || value === '') return
    if (!codes.has(value)) codes.set(value, code)
  })
  return codes.size === 0 ? undefined : codes
}

function decodeRun(
  text: string,
  codes: ReadonlyMap<string, number>,
  chart: GlyphChart,
): string {
  let out = ''
  for (const character of text) {
    const code = codes.get(character)
    const recovered = code === undefined ? undefined : chart.get(code)
    out += recovered ?? character
  }
  // Visual order to logical, only for a run the recovery turned into Hebrew; digits never were.
  return mostlyHebrew(out) ? [...out].reverse().join('') : out
}

function letters(text: string): number {
  let count = 0
  for (const character of text) {
    if (SYMBOL_BLOCK.test(character)) continue
    if (/\p{L}/u.test(character)) count++
  }
  return count
}

function mostlyHebrew(text: string): boolean {
  let hebrew = 0
  let other = 0
  for (const character of text) {
    if (/[\u0590-\u05ff]/.test(character)) hebrew++
    else if (/\p{L}/u.test(character)) other++
  }
  return hebrew > other
}

/**
 * How a document is opened, here and by the page viewer (`pdfPages.ts`).
 *
 * - A copy of the bytes: pdf.js may detach the buffer, and `pdfFontMap` reads the file again.
 * - Fonts set up although the text does not need them (D-147): with `disableFontFace: true`
 *   pdf.js paints outlines, and Tesseract reads fewer words off the rougher page. Never system
 *   fonts, which differ per machine.
 * - Errors only: pdf.js warns about standard-font metrics on every Helvetica document.
 */
export function openOptions(bytes: Uint8Array): {
  readonly data: Uint8Array
  readonly disableFontFace: false
  readonly useSystemFonts: false
  readonly verbosity: 0
} {
  return { data: new Uint8Array(bytes), disableFontFace: false, useSystemFonts: false, verbosity: 0 }
}

/** What `paintPage` needs of a pdf.js page. */
interface Paintable {
  render(options: Record<string, unknown>): { promise: Promise<unknown> }
}

/**
 * Paint a page onto a canvas sized for it, for OCR and the page viewer; false when it did not.
 * White first: an unprinted page is transparent, which Tesseract and a dark theme read as
 * black. Under a deadline: pdf.js draws through `requestAnimationFrame`, which a hidden page
 * never runs, so the render never settles (D-147).
 */
export async function paintPage(
  page: Paintable,
  canvas: HTMLCanvasElement,
  viewport: object,
  transform?: readonly number[],
): Promise<boolean> {
  const context = canvas.getContext('2d')
  if (context === null) return false
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  try {
    const drawn = await raceDeadline(
      page.render({ canvasContext: context, viewport, canvas, ...(transform === undefined ? {} : { transform }) })
        .promise,
      RENDER_DEADLINE_MS,
    )
    return drawn.done
  } catch {
    return false
  }
}

/**
 * pdf.js on the main thread, fetched when a PDF is opened: the dynamic import makes it a
 * chunk, the `pdfjsWorker` global stops it wanting a `Worker`. A hang under a hidden window is
 * `requestAnimationFrame` not running there, not this shim.
 */
export async function loadPdfJs(): Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
  ])
  const global = globalThis as { pdfjsWorker?: unknown }
  global.pdfjsWorker ??= worker
  return pdfjs
}

/** pdf.js's text items, with the marked-content entries dropped. */
function toItem(entry: unknown): PdfTextItem[] {
  if (typeof entry !== 'object' || entry === null) return []
  const item = entry as {
    str?: unknown
    width?: unknown
    height?: unknown
    dir?: unknown
    transform?: unknown
    fontName?: unknown
  }
  if (typeof item.str !== 'string') return []

  const transform = item.transform
  if (!Array.isArray(transform) || transform.length < 6) return []

  const [scaleX, skewY, , , x, y] = transform as number[]
  // The size from the text matrix, not `height`: an angled run's height is not its size, and
  // empty runs between fonts have height zero.
  const size = Math.hypot(scaleX ?? 0, skewY ?? 0)

  return [
    {
      text: item.str,
      x: x ?? 0,
      y: y ?? 0,
      width: typeof item.width === 'number' ? item.width : 0,
      size: size > 0 ? size : Number(item.height) || 10,
      rtl: item.dir === 'rtl',
      ...(typeof item.fontName === 'string' ? { font: item.fontName } : {}),
    },
  ]
}

function reasonFor(error: unknown): string {
  const name = (error as { name?: unknown })?.name
  if (name === 'PasswordException') {
    return 'That PDF is password-protected. Open it, save an unprotected copy, and try again.'
  }
  if (name === 'InvalidPDFException') return 'That file is not a PDF this reader can open.'
  return `The PDF could not be read: ${String((error as { message?: unknown })?.message ?? error)}`
}
