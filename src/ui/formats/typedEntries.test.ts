import { describe, expect, it } from 'vitest'

import { column, type FormatDeclaration } from '@/domain/format/declaration.ts'
import type { InputShape } from '@/domain/format/inputView.ts'
import { readTyped, startingText } from '@/domain/format/typed.ts'

import { editorPaint, entryAsDraft, formAsText, shownProblems, typedKeys, typedSuggest } from './typedEntries.ts'

/**
 * Typed, on a screen — M65 U3, D-647. A recipe's steps, typed on an input
 * view that asks the step and its minutes and sets the recipe itself, and on
 * New entry, which has no view.
 */

const TODAY = '2026-11-30'

const STEP: FormatDeclaration = {
  language: 4,
  name: 'step',
  title: 'Step',
  notes: '',
  columns: [
    column('what', 'text', { required: true }),
    column('minutes', 'integer', { minimum: 0 }),
    column('kind', 'enum', { values: ['prep', 'cook', 'rest'], required: true }),
    column('recipe', 'link', { target: 'recipe' }),
    column('cost', 'money'),
    column('note', 'text'),
  ],
  identities: [],
  aggregates: [],
  nothingMustHold: true,
} as unknown as FormatDeclaration

const VIEW: InputShape = { fields: ['what', 'minutes', 'kind'], defaults: { kind: 'prep', recipe: 'Pancakes' } }

const RECIPES = [{ id: 'r1', label: 'Pancakes' }, { id: 'r2', label: 'Shakshuka', title: 'Eggs in sauce' }]

describe('the one draft, both ways', () => {
  it('writes the form’s draft as the starting text would be written, and reads one entry back', () => {
    const draft = { what: 'Whisk', minutes: '3', kind: 'prep', recipe: 'Pancakes', cost: '', cost_currency: 'ILS', note: '' }
    const order = Object.fromEntries(typedKeys(STEP, VIEW).map((key) => [key, '']))
    const text = formAsText(STEP, draft, order, { view: VIEW })
    // Only what the view asks, in its order: the recipe it sets is never a line.
    expect(text).toBe('what: Whisk\nminutes: 3\nkind: prep')

    const [entry] = readTyped(STEP, text, { today: TODAY, view: VIEW }).entries
    expect(entryAsDraft(STEP, draft, entry?.draft, VIEW)).toEqual(draft)
  })

  it('on New entry, writes what holds a value after the starting lines, a money’s currency beside it', () => {
    const draft = { what: '', minutes: '', kind: 'cook', recipe: '', cost: '4', cost_currency: 'ILS', note: '' }
    const start = { what: '', kind: '' }
    expect(formAsText(STEP, draft, start)).toBe('what: \nkind: cook\ncost: 4\ncost_currency: ILS')
  })

  it('leaves a column the text does not type empty, as clearing its field would', () => {
    const base = { what: 'Whisk', minutes: '3', kind: 'prep', recipe: 'Pancakes' }
    expect(entryAsDraft(STEP, base, { what: 'Fold' }, VIEW)).toEqual({ what: 'Fold', minutes: '', kind: '', recipe: 'Pancakes' })
  })
})

describe('what is drawn', () => {
  it('holds back a column nobody typed and an empty line until Add is pressed', () => {
    const text = startingText(STEP, { view: VIEW })
    expect(text).toBe('what: \nminutes: \nkind: prep')
    const reading = readTyped(STEP, text, { today: TODAY, view: VIEW })
    expect(reading.problems.length).toBeGreaterThan(0)
    expect(shownProblems(reading.problems, false)).toEqual([])
    expect(shownProblems(reading.problems, true)).toEqual(reading.problems)
  })

  it('says a wrong choice under its line at once, and a column the view does not ask at that line', () => {
    const text = 'what: Whisk\nkind: bake\nnote: by hand'
    const reading = readTyped(STEP, text, { today: TODAY, view: VIEW })
    const shown = shownProblems(reading.problems, false)
    const { marks, problems } = editorPaint(text, reading, shown, [], (each) => each.reason)
    const said = [...problems].sort((a, b) => a.line - b.line)
    expect(said.map((each) => [each.line, text.split('\n')[each.line - 1]?.slice(each.from, each.to)])).toEqual([
      [2, 'bake'],
      [3, 'note: by hand'],
    ])
    expect(marks.filter((each) => each.kind === 'name').map((each) => each.line)).toEqual([1, 2])
  })

  it('puts a problem the write found at its entry’s line, and one about the entry at its first line’s end', () => {
    const text = 'what: Whisk\nminutes: 3\n\nwhat: Fold'
    const reading = readTyped(STEP, text, { today: TODAY, view: VIEW })
    const { problems } = editorPaint(text, reading, [], [
      { entry: 0, column: 'minutes', reason: 'Too long.' },
      { entry: 1, column: undefined, reason: 'Already there.' },
    ], (each) => each.reason)
    expect(problems).toEqual([
      { line: 2, from: 9, to: 10, sentence: 'Too long.' },
      { line: 4, from: 10, to: 10, sentence: 'Already there.' },
    ])
  })
})

describe('suggestions at the cursor', () => {
  const detail = (key: string, required: boolean | undefined): string => `${key}${required === true ? ' · required' : ''}`

  it('offers the columns not typed yet, narrowed by what is typed, with a quieter word', () => {
    const text = 'what: Whisk\nmi'
    const found = typedSuggest(STEP, VIEW, text, text.length, () => [], detail)
    expect(found).toEqual({ from: 12, options: [{ label: 'minutes', insert: 'minutes: ', detail: 'minutes' }] })
  })

  it('offers a choice’s members, and a link’s rows by name with their title', () => {
    const choice = 'kind: c'
    expect(typedSuggest(STEP, VIEW, choice, choice.length, () => [], detail)?.options.map((each) => each.label)).toEqual(['cook'])
    const link = 'recipe: sh'
    const found = typedSuggest(STEP, undefined, link, link.length, () => RECIPES, detail)
    expect(found?.options).toEqual([{ label: 'Shakshuka', insert: 'Shakshuka', detail: 'Eggs in sauce' }])
  })
})
