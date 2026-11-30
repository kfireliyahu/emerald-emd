import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { lineStarts, placeMarks, placeProblems } from './typedSpans.ts'

const TEXT = 'name: Pancakes\nserves: 4\n\nminutes: soon'

describe('where a line’s spans fall in the text (M65 U2)', () => {
  it('starts a line after each newline', () => {
    expect(lineStarts(TEXT)).toEqual([0, 15, 25, 26])
    expect(lineStarts('')).toEqual([0])
  })

  it('places a mark by its line and columns, in the text’s order', () => {
    const marks = placeMarks(TEXT, [
      { line: 2, from: 8, to: 9, kind: 'value' },
      { line: 1, from: 0, to: 4, kind: 'name' },
    ])
    expect(marks.map((each) => [TEXT.slice(each.from, each.to), each.kind])).toEqual([
      ['name', 'name'],
      ['4', 'value'],
    ])
  })

  it('cuts a span at its line’s end and drops one on a line the text has not got', () => {
    const marks = placeMarks(TEXT, [
      { line: 2, from: 8, to: 40, kind: 'value' },
      { line: 9, from: 0, to: 3, kind: 'name' },
      { line: 3, from: 0, to: 2, kind: 'word' },
    ])
    expect(marks.map((each) => TEXT.slice(each.from, each.to))).toEqual(['4'])
  })

  it('keeps a problem with nothing to underline, its sentence going under its line', () => {
    const [problem] = placeProblems(TEXT, [{ line: 4, from: 9, to: 9, sentence: 'minutes takes a number.' }])
    expect(problem).toMatchObject({ from: TEXT.length - 4, to: TEXT.length - 4, lineEnd: TEXT.length })
  })
})

describe('the editor component is loaded when one is first shown (D-650)', () => {
  const source = readFileSync(fileURLToPath(new URL('./TypedEditor.tsx', import.meta.url)), 'utf8')

  it('reaches it only through a dynamic import, so the first paint does not carry it', () => {
    const staticImports = [...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm)].map((each) => each[1])
    expect(staticImports.filter((from) => from?.startsWith('@codemirror') === true || from === './typedEditorView.ts')).toEqual([])
    expect(source).toContain("import('./typedEditorView.ts')")
  })
})
