import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parse } from './artefact.ts'
import { column, DECLARATION_LANGUAGE, type FormatDeclaration } from './declaration.ts'
import { declarationOf, draftOf } from './draft.ts'
import { identity } from './identity.ts'
import {
  formatsText,
  formatText,
  keptSentence,
  readTypedFormats,
  titleFromName,
  typedSuggestions,
  wordsTaken,
} from './typedFormat.ts'

function declarationsIn(folder: URL): readonly FormatDeclaration[] {
  return readdirSync(folder)
    .filter((each) => each.endsWith('.format.md'))
    .sort()
    .map((each) => {
      const parsed = parse(readFileSync(new URL(each, folder), 'utf8'))
      if (!parsed.ok) throw new Error(parsed.error)
      return parsed.value
    })
}

const DEVELOPMENT = declarationsIn(new URL('../../data/packs/development/formats/', import.meta.url))
const SYNTHETIC = declarationsIn(new URL('../../../fixtures/synthetic/', import.meta.url))

/** What the form makes of a declaration — the typed view must make the same. */
function throughTheForm(declaration: FormatDeclaration): FormatDeclaration {
  return declarationOf(draftOf(declaration))
}

describe('a declaration to text and back', () => {
  for (const [name, declarations] of [
    ['the development pack', DEVELOPMENT],
    ['the synthetic fixtures', SYNTHETIC],
  ] as const) {
    it(`reads ${name} back to the declarations it was written from`, () => {
      expect(declarations.length).toBeGreaterThan(0)
      const text = formatsText(declarations)
      const reading = readTypedFormats(text, { existing: declarations, revising: declarations })
      expect(reading.problems).toEqual([])
      expect(reading.formats.map((each) => declarationOf(each.draft))).toEqual(declarations.map(throughTheForm))
      // Every column exactly as declared, not only as the form would make it.
      reading.formats.forEach((each, index) => {
        expect(declarationOf(each.draft).columns).toEqual(declarations[index]?.columns)
      })
      // Text to draft to declaration to text is the same text.
      expect(formatsText(reading.formats.map((each) => declarationOf(each.draft)))).toBe(text)
    })
  }

  it('reads the development pack in either order, each checked against the rest', () => {
    const reversed = [...DEVELOPMENT].reverse()
    const reading = readTypedFormats(formatsText(reversed), { existing: reversed, revising: reversed })
    expect(reading.problems).toEqual([])
  })
})

const RECIPES = [
  'recipe',
  'name: text required unique — What it is called',
  'servings: whole number min 1 max 50',
  'course: choice required of starter, main, dessert',
  'cost: money',
  'weight: number in g',
  'density: number in g per ml',
  'rate: exact decimal scale 3',
  'favourite: link to recipe_line',
  'per_serving = cost / servings — What one serving costs',
  '',
  'recipe_line title Line of a recipe',
  'recipe: link to recipe required',
  'amount: quantity required',
].join('\n')

describe('reading typed formats', () => {
  it('reads a column a line into the draft the form fills', () => {
    const reading = readTypedFormats(RECIPES)
    expect(reading.problems).toEqual([])
    const [recipe, line] = reading.formats
    expect(recipe?.draft.name).toBe('recipe')
    expect(recipe?.draft.title).toBe('Recipe')
    expect(line?.draft.title).toBe('Line of a recipe')
    const declared = recipe === undefined ? undefined : declarationOf(recipe.draft)
    expect(declared?.columns).toEqual([
      column('name', 'text', { required: true, unique: true, note: 'What it is called' }),
      column('servings', 'integer', { minimum: 1, maximum: 50 }),
      column('course', 'enum', { required: true, values: ['starter', 'main', 'dessert'] }),
      column('cost', 'money'),
      column('weight', 'real', { unit: 'g' }),
      column('density', 'real', { unit: 'g', per: 'ml' }),
      column('rate', 'decimal', { scale: 3 }),
      column('favourite', 'link', { target: 'recipe_line' }),
    ])
    expect(declared?.derived).toEqual([
      { name: 'per_serving', expression: 'cost / servings', note: 'What one serving costs' },
    ])
  })

  it('writes what it reads, word for word', () => {
    const reading = readTypedFormats(RECIPES)
    expect(formatsText(reading.formats.map((each) => declarationOf(each.draft)))).toBe(RECIPES)
  })

  it('reads two formats that point at each other in either order', () => {
    const [first = '', second = ''] = RECIPES.split('\n\n')
    expect(readTypedFormats(`${second}\n\n${first}`).problems).toEqual([])
  })

  it('reads the stored word and the screen word, in any case', () => {
    const reading = readTypedFormats('task\ntitle: Text required\ndone: boolean\nsize: Whole Number')
    expect(reading.problems).toEqual([])
    expect(reading.formats[0]?.draft.columns.map((each) => each.type)).toEqual(['text', 'boolean', 'integer'])
  })

  it('places each word, so a screen can colour it', () => {
    const text = 'task\nsize: whole number min 1 — How big'
    const line = readTypedFormats(text).lines[1]
    const words = line?.words.map((each) => [each.role, text.slice(each.from, each.to)])
    expect(words).toEqual([
      ['NAME', 'size'],
      ['TYPE', 'whole number'],
      ['WORD', 'min'],
      ['VALUE', '1'],
      ['WORD', '—'],
      ['NOTE', 'How big'],
    ])
  })

  it('says what a column line looks like at a line that reads as nothing', () => {
    const reading = readTypedFormats('task\ntitle: text\nthis is not a column')
    expect(reading.problems).toHaveLength(1)
    expect(reading.problems[0]?.line).toBe(2)
    expect(reading.problems[0]?.message).toContain('`servings: whole number`')
  })

  it('refuses a word the type does not take, at its line', () => {
    const reading = readTypedFormats('task\nbudget: money in g')
    expect(reading.problems.map((each) => [each.line, each.message])).toEqual([
      [1, expect.stringContaining('takes no `in`')],
    ])
    expect(reading.formats[0]?.draft.columns[0]?.unit).toBe('')
  })

  it('says a type it does not know, naming the ones it does', () => {
    const reading = readTypedFormats('task\nsize: hole number')
    expect(reading.problems[0]?.message).toContain('`hole number` is not a type')
    expect(reading.problems[0]?.message).toContain('`whole number`')
  })

  it("places the declaration's own problems on the line of the column they are about", () => {
    const reading = readTypedFormats('task\ntitle: text\nSize: whole number')
    expect(reading.problems.length).toBeGreaterThan(0)
    expect(reading.problems.every((each) => each.line === 2)).toBe(true)
  })

  it('checks a link against the formats of the document and of the text', () => {
    expect(readTypedFormats('step\nrecipe: link to recipe').problems).not.toEqual([])
    const recipe = { ...throughTheForm(parseOne('recipe\nname: text')), name: 'recipe' }
    expect(readTypedFormats('step\nrecipe: link to recipe', { existing: [recipe] }).problems).toEqual([])
  })

  it('holds the line being typed back as unfinished, not a problem', () => {
    const text = 'task\ntitle: text\nsize: whole numb'
    const reading = readTypedFormats(text, { cursor: text.length })
    expect(reading.problems).toEqual([])
    expect(reading.unfinished.map((each) => each.line)).toEqual([2])
    expect(readTypedFormats(text).problems.map((each) => each.line)).toEqual([2])
  })

  it('reads a word under columns as a column still missing its type', () => {
    const reading = readTypedFormats('task\ntitle: text\nsize')
    expect(reading.formats).toHaveLength(1)
    expect(reading.problems[0]?.message).toContain('size needs a type')
  })
})

/** A declaration from typed text, for a test that needs one in the document. */
function parseOne(text: string): FormatDeclaration {
  const format = readTypedFormats(text).formats[0]
  if (format === undefined) throw new Error('no format')
  return declarationOf(format.draft)
}

describe('what the short spelling does not say', () => {
  const recipe: FormatDeclaration = {
    language: DECLARATION_LANGUAGE,
    name: 'recipe',
    title: 'Recipe',
    notes: 'What we cook.',
    columns: [column('price', 'real'), column('portion', 'real'), column('serves', 'real')],
    identities: [identity('price_adds_up', 'portion * serves = price'), identity('serves_positive', 'serves = serves')],
    aggregates: [],
    nothingMustHold: false,
  }

  it('counts it in one sentence', () => {
    expect(keptSentence(recipe)).toBe('2 claims and the notes are kept as they are.')
    expect(keptSentence({ ...recipe, notes: '', identities: recipe.identities.slice(0, 1) })).toBe(
      '1 claim is kept as it is.',
    )
    expect(keptSentence({ ...recipe, notes: '', identities: [] })).toBeUndefined()
  })

  it('carries it from the format the text revises, untouched', () => {
    const text = formatText(recipe)
    expect(text).not.toContain('price_adds_up')
    const reading = readTypedFormats(text, { existing: [recipe], revising: [recipe] })
    expect(reading.problems).toEqual([])
    expect(reading.formats[0]?.kept).toBe('2 claims and the notes are kept as they are.')
    expect(declarationOf(reading.formats[0]?.draft ?? draftOf(recipe))).toEqual(throughTheForm(recipe))
  })
})

describe('what may come next', () => {
  const at = (text: string, options = {}) => typedSuggestions(text, text.length, options)

  it('offers the types after a name, as their English screen words', () => {
    const next = at('task\nsize: ')
    expect(next?.items.map((each) => each.insert)).toContain('whole number')
    expect(next?.items.find((each) => each.insert === 'whole number')?.key).toBe('integer')
  })

  it('narrows the types to what was typed', () => {
    const text = 'task\nsize: whole n'
    const next = at(text)
    expect(next?.items.map((each) => each.key)).toEqual(['integer'])
    expect(text.slice(next?.from, next?.to)).toBe('whole n')
  })

  it('offers only the words a type takes after it, and no unit on money', () => {
    const money = at('task\nbudget: money ')?.items.map((each) => each.insert)
    expect(money).toEqual(['required', '—'])
    const figure = at('task\nsize: whole number min 1 ')?.items.map((each) => each.insert)
    expect(figure).toEqual(['in', 'per', 'max', 'required', 'unique', '—'])
    expect(wordsTaken('enum')).toContain('of')
  })

  it('offers nothing while a value is being written', () => {
    expect(at('task\nsize: whole number min ')).toBeUndefined()
    expect(at('task\nshelf: choice of top, bot')).toBeUndefined()
    expect(at('task\nsize: whole number — a no')).toBeUndefined()
  })

  it("offers the document's formats and the text's own after a link", () => {
    const document = [parseOne('ingredient\nname: text')]
    const next = at('recipe\nname: text\n\nrecipe_line\nfood: link to ', { existing: document })
    expect(next?.items.map((each) => each.insert)).toEqual(['ingredient', 'recipe', 'recipe_line'])
    expect(next?.items[0]?.says).toBe('Ingredient')
  })

  it("offers this format's columns in a computed line", () => {
    const next = at('recipe\ncost: money\nservings: whole number\nper_serving = co')
    expect(next?.items.map((each) => each.insert)).toEqual(['cost'])
  })
})

describe('the name line', () => {
  it('leaves out a title that is the name in words', () => {
    expect(titleFromName('open_question')).toBe('Open question')
    expect(formatText(parseOne('recipe_line\nname: text'))).toBe('recipe_line\nname: text')
  })
})
