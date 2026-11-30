/**
 * **Where a line's spans fall in the whole text** (M65 U2, D-650): the typed
 * editor's caller says where a name, a value, a word or a problem is as a line
 * and a span on it, which is how a reader that goes line by line finds them;
 * the editor needs offsets into the whole text. This is that arithmetic, kept
 * apart from the editor so it is tested without one.
 *
 * Lines count from 1 and a span's `from` and `to` are columns on its line,
 * `to` past the last character. A span past its line's end is cut at the end,
 * and one on a line the text has not got is dropped, because the caller's
 * spans can trail the text by a keystroke.
 */

export type TypedMarkKind = 'name' | 'value' | 'word'

export interface TypedSpan {
  /** The line, from 1. */
  readonly line: number
  /** The first column on the line, from 0. */
  readonly from: number
  /** The column after the last one. */
  readonly to: number
}

/** A span the editor colours: a name in strong ink, a value in ink, a word in `ink-secondary`. */
export interface TypedMark extends TypedSpan {
  readonly kind: TypedMarkKind
}

/** A problem: its span in `negative`, and its sentence under its line. */
export interface TypedProblem extends TypedSpan {
  readonly sentence: string
}

export interface Placed {
  readonly from: number
  readonly to: number
  /** Where the span's line ends, which is where a problem's sentence goes under it. */
  readonly lineEnd: number
}

/** The offset each line starts at. Lines end at `\n`, as the editor's do. */
export function lineStarts(text: string): number[] {
  const starts = [0]
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  return starts
}

export function placeSpan(text: string, starts: readonly number[], span: TypedSpan): Placed | undefined {
  const start = starts[span.line - 1]
  if (start === undefined || !Number.isInteger(span.line)) return undefined
  const next = starts[span.line]
  const lineEnd = next === undefined ? text.length : next - 1
  const length = lineEnd - start
  const from = Math.min(Math.max(span.from, 0), length)
  const to = Math.min(Math.max(span.to, from), length)
  return { from: start + from, to: start + to, lineEnd }
}

/** The marks in the text's order, each cut to its line; an empty one draws nothing and is dropped. */
export function placeMarks(text: string, marks: readonly TypedMark[]): (Placed & { readonly kind: TypedMarkKind })[] {
  const starts = lineStarts(text)
  const placed: (Placed & { readonly kind: TypedMarkKind })[] = []
  for (const mark of marks) {
    const at = placeSpan(text, starts, mark)
    if (at !== undefined && at.to > at.from) placed.push({ ...at, kind: mark.kind })
  }
  return placed.sort((a, b) => a.from - b.from || a.to - b.to)
}

/**
 * The problems in the text's order. An empty span is kept: a value that is
 * missing has nowhere to be underlined, and its sentence still goes under the line.
 */
export function placeProblems(text: string, problems: readonly TypedProblem[]): (Placed & { readonly sentence: string })[] {
  const starts = lineStarts(text)
  const placed: (Placed & { readonly sentence: string })[] = []
  for (const problem of problems) {
    const at = placeSpan(text, starts, problem)
    if (at !== undefined) placed.push({ ...at, sentence: problem.sentence })
  }
  return placed.sort((a, b) => a.lineEnd - b.lineEnd || a.from - b.from)
}
