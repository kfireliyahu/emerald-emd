/**
 * The text out of a file a person opened — the one path every label-value
 * document takes, so all of them get the PDF handling: lines from glyph
 * positions (D-141), panels (D-142), two-line boxed totals (D-143), a lying
 * `ToUnicode` (D-144), no encoding at all (D-146, D-147). Its notices come back
 * with the text, for a screen to render.
 */

import {
  extractPdfText,
  type DocumentLayout,
  type ReadStage,
} from '@/data/importer/pdfText.ts'

/**
 * What is happening, in one sentence, for the surface to print (D-171).
 *
 * **Said here rather than in the reader**, for the reason the notices are: what
 * a screen has to *say* is a fact about the document, and the reader's business
 * is stages. Two sentences would drift the first time one of them gained a
 * case.
 */
export function readStageText(stage: ReadStage): string {
  switch (stage.kind) {
    case 'loading':
      return 'Loading the PDF reader…'
    case 'reading':
      return stage.pages === 1
        ? 'Reading the page…'
        : `Reading page ${String(stage.page)} of ${String(stage.pages)}…`
    case 'recovering':
      // D-144 and D-146: the file is lying about its own text, and this is the
      // second pass through it. Worth naming, because it is also the reason the
      // notice underneath will say something surprising afterwards.
      return 'This PDF does not say what its text is — working it out…'
    case 'ocr':
      // The four-second one (D-147). The only stage a person would otherwise
      // wonder about, and the reason this exists at all.
      return `Reading the words off a picture of page ${String(stage.page)}…`
  }
}

/**
 * The document the text came off, kept to look at (D-168) — the `File`, not its
 * bytes: pdf.js may detach a buffer it is handed, and a detached `Uint8Array`
 * reads as an empty document with no error. Only for a PDF.
 */
export interface DocumentSource {
  readonly file: File
  readonly layout: DocumentLayout
}

export type DocumentText =
  | {
      readonly kind: 'text'
      readonly text: string
      readonly notice: string | undefined
      readonly source: DocumentSource | undefined
    }
  | { readonly kind: 'problem'; readonly problem: string }

/** The stronger claim, and the one the user chose to be told (D-146). */
const INFERRED_NOTICE =
  'This PDF does not say what its text is — it carries the shapes of the letters and no record ' +
  'anywhere of what they mean, so no reader can extract it, this one included. The words and ' +
  'figures below were worked out from the order the shapes are stored in. The arithmetic still ' +
  'has to check out, and it is worth reading the figures against the document once.'

/**
 * Said once, plainly, because it looks like the app is broken and it is not
 * (D-144). Everything else still works — the figures are right, the arithmetic
 * checks them, and the template will read next month's document by the same
 * marks.
 */
const UNREADABLE_LABELS_NOTICE =
  'The names in this PDF are not text — the font carries the shapes and no record of what they ' +
  'say, so no reader can turn them back into words. The figures are unaffected. Name what needs ' +
  'naming once below and this format will be read the same way every time.'

const NO_TEXT_LAYER =
  'There is no text in that PDF at all — it is a scan, a photograph, or a file that was ' +
  'printed back to PDF, which turns the page into a picture. Try the original download rather ' +
  'than a printed copy; if this is the original, open it in a viewer and see whether any text ' +
  'can be selected, and if none can, it has to be entered by hand.'

/**
 * A file, whichever of the two it is. The PDF reader is reached only from here,
 * so it stays a chunk nobody who never opens one fetches. A scan or a damaged
 * file is a sentence, never an empty document. `onStage` is what a surface
 * prints while it waits (D-171).
 */
export async function openDocumentText(
  file: File,
  onStage?: (stage: ReadStage) => void,
): Promise<DocumentText> {
  const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf'

  if (!isPdf) {
    const text = await file.text()
    return { kind: 'text', text, notice: undefined, source: undefined }
  }

  const buffer = await file.arrayBuffer()
  const extract = await extractPdfText(new Uint8Array(buffer), onStage)

  if (extract.kind === 'text') {
    // Two different things a document can be wrong about, and they get different
    // sentences because they ask different things of a person.
    const notice = extract.inferredFromGlyphOrder
      ? INFERRED_NOTICE
      : extract.unreadableLabels
        ? UNREADABLE_LABELS_NOTICE
        : undefined
    return {
      kind: 'text',
      text: extract.text,
      notice,
      source: { file, layout: extract.layout },
    }
  }

  return {
    kind: 'problem',
    problem: extract.kind === 'noTextLayer' ? NO_TEXT_LAYER : extract.reason,
  }
}
