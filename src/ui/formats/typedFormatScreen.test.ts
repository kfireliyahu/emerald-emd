import { describe, expect, it } from 'vitest'

import { declarationOf, draftProblems, newIdentity } from '@/domain/format/draft.ts'
import { readTypedFormats } from '@/domain/format/typedFormat.ts'

import {
  carriedFrom,
  draftOfText,
  formatPaint,
  formatSuggest,
  keptCount,
  readNewFormat,
  textOfDraft,
} from './typedFormatScreen.ts'

const INGREDIENT = declarationOf(draftOfText(readTypedFormats('ingredient\nname: text required unique')))
const OPTIONS = { existing: [INGREDIENT] }
const twice = (name: string): string => `second: ${name}`

const RECIPE = [
  'recipe',
  'name: text required unique',
  'course: choice required of starter, main, dessert',
  'main_ingredient: link to ingredient',
  'servings: whole number min 1 max 20',
  'double = servings * 2',
].join('\n')

describe('a new format typed on the screen', () => {
  it('reads a choice, a link, a number with bounds and a computed column into one draft the form judges', () => {
    const { reading, shown, held } = readNewFormat(RECIPE, OPTIONS, twice)
    expect(shown).toEqual([])
    expect(held).toBe(0)
    const draft = draftOfText(reading)
    expect(draft.revising).toBeUndefined()
    expect(draftProblems(draft, [INGREDIENT])).toEqual([])
    const declaration = declarationOf(draft)
    expect(declaration.name).toBe('recipe')
    expect(declaration.columns.map((each) => [each.name, each.type])).toEqual([
      ['name', 'text'],
      ['course', 'enum'],
      ['main_ingredient', 'link'],
      ['servings', 'integer'],
    ])
    expect(declaration.columns[1]?.values).toEqual(['starter', 'main', 'dessert'])
    expect(declaration.columns[2]?.target).toBe('ingredient')
    expect(declaration.columns[3]).toMatchObject({ minimum: 1, maximum: 20 })
    expect(declaration.derived?.map((each) => each.name)).toEqual(['double'])
  })

  it('says a misspelt type under its own line, counting lines from 1 as the editor does, and holds Create', () => {
    const text = 'recipe\nservings: whole nubmer'
    const { reading, shown, held } = readNewFormat(text, OPTIONS, twice)
    expect(held).toBe(1)
    const { problems, marks } = formatPaint(text, reading, shown)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ line: 2, from: 'servings: '.length, to: text.split('\n')[1]?.length })
    expect(problems[0]?.sentence).toContain('is not a type')
    // The name line's name is painted strong, on line 1.
    expect(marks[0]).toEqual({ line: 1, from: 0, to: 'recipe'.length, kind: 'name' })
  })

  it('refuses a second format at its name line: this screen makes one', () => {
    const text = `${RECIPE}\n\nstep\nsays: text`
    const { reading, shown, held } = readNewFormat(text, OPTIONS, twice)
    expect(reading.formats).toHaveLength(2)
    expect(shown).toEqual([expect.objectContaining({ line: 7, message: 'second: step' })])
    expect(held).toBe(1)
    // The draft is the first format's.
    expect(draftOfText(reading).name).toBe('recipe')
  })

  it('holds back the line the cursor is on, though Create still waits on it', () => {
    const text = 'recipe\nservings: whole'
    const { shown, held } = readNewFormat(text, { ...OPTIONS, cursor: text.length }, twice)
    expect(shown).toEqual([])
    expect(held).toBeGreaterThan(0)
  })

  it('writes the form’s draft as the text that reads back to it', () => {
    const draft = draftOfText(readTypedFormats(RECIPE, OPTIONS))
    expect(textOfDraft(draft)).toBe(RECIPE)
    expect(textOfDraft(draftOfText(readTypedFormats('')))).toBe('')
  })

  it('suggests the types after a name, a type’s words after it and the formats after `to`, each with its detail', () => {
    const detail = (each: { readonly kind: string; readonly key: string }): string => `${each.kind}:${each.key}`
    const types = formatSuggest('recipe\nservings: who', 'recipe\nservings: who'.length, OPTIONS, detail)
    expect(types?.options.map((each) => each.label)).toEqual(['whole number'])
    expect(types?.options[0]?.detail).toBe('TYPE:integer')
    const words = formatSuggest('recipe\nservings: whole number ', 'recipe\nservings: whole number '.length, OPTIONS, detail)
    expect(words?.options.map((each) => each.label)).toEqual(expect.arrayContaining(['min', 'max', 'required']))
    const targets = formatSuggest('recipe\nfirst: link to ', 'recipe\nfirst: link to '.length, OPTIONS, detail)
    expect(targets?.options.map((each) => each.label)).toEqual(expect.arrayContaining(['ingredient', 'recipe']))
  })

  it('carries what the form added that the lines cannot say, and counts it', () => {
    const form = draftOfText(readTypedFormats(RECIPE, OPTIONS))
    const withClaim = { ...form, identities: [{ ...newIdentity(), name: 'halves', expression: 'servings = double / 2' }] }
    expect(keptCount(withClaim)).toBe(1)
    const carried = carriedFrom(withClaim, [INGREDIENT])
    expect(carried?.name).toBe('recipe')
    const read = draftOfText(readTypedFormats(textOfDraft(withClaim), { ...OPTIONS, revising: carried === undefined ? [] : [carried] }))
    expect(read.identities).toHaveLength(1)
    expect(read.revising).toBeUndefined()
    // Nothing is carried under a name the document already has.
    expect(carriedFrom({ ...withClaim, name: 'ingredient' }, [INGREDIENT])).toBeUndefined()
  })
})
