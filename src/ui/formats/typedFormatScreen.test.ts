import { describe, expect, it } from 'vitest'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { declarationOf, draftOf, draftProblems, newIdentity } from '@/domain/format/draft.ts'
import type { ReconcilePlan } from '@/domain/format/reconcile.ts'
import { readTypedFormats } from '@/domain/format/typedFormat.ts'

import {
  carriedFrom,
  draftOfText,
  existingText,
  formatPaint,
  formatSuggest,
  keptCount,
  onKeysOf,
  readExistingFormat,
  readNewFormat,
  refusalLines,
  textOfDraft,
  type ExistingSays,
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

describe('an existing format typed on its screen (M65 U7)', () => {
  /** A card charge whose figures add up: a claim the short spelling does not say. */
  const CHARGE: FormatDeclaration = (() => {
    const read = draftOfText(
      readTypedFormats('charge title Card charge\nmerchant: text required\nnet: decimal scale 2\ntax: decimal scale 2\ngross: decimal scale 2\nnote: text'),
    )
    return declarationOf({
      ...read,
      identities: [{ ...newIdentity(), name: 'adds_up', expression: 'net + tax = gross', amount: '0.01' }],
    })
  })()
  const OWNED: FormatDeclaration = { ...CHARGE, owner: { pack: 'ledger', written: 'on the Charges screen', columns: ['merchant', 'net'] } }
  const SAYS: ExistingSays = { name: (now) => `name: ${now}`, second: (name) => `second: ${name}` }
  const read = (text: string, before = CHARGE, cursor?: number) =>
    readExistingFormat(text, before, { existing: [before], ...(cursor === undefined ? {} : { cursor }) }, SAYS)
  const lines = (change: (each: string[]) => string[], before = CHARGE): string =>
    change(existingText(draftOf(before)).split('\n')).join('\n')

  it('opens as text that reads back to the same format, its claim kept', () => {
    const text = existingText(draftOf(CHARGE))
    expect(text.split('\n')[0]).toBe('charge title Card charge')
    const reading = read(text)
    expect(reading.shown).toEqual([])
    expect(reading.held).toBe(0)
    expect(reading.draft).toBeDefined()
    expect(declarationOf(reading.draft ?? draftOf(CHARGE))).toEqual(declarationOf(draftOf(CHARGE)))
  })

  it('adds a column and retypes another, and keeps the claim it does not say', () => {
    const reading = read(lines((each) => [...each.map((line) => (line.startsWith('note:') ? 'note: whole number' : line)), 'paid_on: date']))
    expect(reading.shown).toEqual([])
    const after = declarationOf(reading.draft ?? draftOf(CHARGE))
    expect(after.columns.map((each) => [each.name, each.type])).toContainEqual(['paid_on', 'date'])
    expect(after.columns.find((each) => each.name === 'note')?.type).toBe('integer')
    expect(after.identities.map((each) => each.expression)).toEqual(['net + tax = gross'])
  })

  it('refuses another name on the name line, and reads the draft under its own', () => {
    const reading = read(lines((each) => ['payment', ...each.slice(1)]))
    expect(reading.shown).toEqual([expect.objectContaining({ line: 0, message: 'name: payment' })])
    expect(reading.held).toBe(1)
    expect(reading.draft?.name).toBe('charge')
    expect(reading.draft?.identities).toHaveLength(1)
  })

  it('refuses a second format at its name line', () => {
    const reading = read(lines((each) => [...each, '', 'task', 'title: text']))
    expect(reading.shown).toEqual([expect.objectContaining({ line: 7, message: 'second: task' })])
  })

  it('says a change to a pack’s column at that column’s line, and lets a column of your own change', () => {
    const changed = read(lines((each) => each.map((line) => (line.startsWith('merchant:') ? 'merchant: text' : line)), OWNED), OWNED)
    expect(changed.shown.map((each) => [each.line, each.message])).toHaveLength(1)
    expect(changed.shown[0]?.line).toBe(1)
    expect(changed.shown[0]?.message).toContain('merchant is one of its columns')
    const own = read(lines((each) => each.map((line) => (line.startsWith('note:') ? 'note: whole number' : line)), OWNED), OWNED)
    expect(own.shown).toEqual([])
  })

  it('holds the line being typed back as unfinished, and still holds Save on it', () => {
    const text = lines((each) => [...each, 'paid_on:'])
    const reading = read(text, CHARGE, text.length)
    expect(reading.shown).toEqual([])
    expect(reading.held).toBe(1)
  })

  it('draws the plan’s refusals at their lines, a renamed line’s with a rename in Form', () => {
    const renamed = read(lines((each) => each.map((line) => line.replace(/^note:/, 'remark:'))))
    const plan: ReconcilePlan = {
      format: 'charge',
      table: 'fmt_charge',
      steps: [],
      refusals: [
        { column: 'note', reason: 'DROP_WITH_DATA', detail: 'note holds values.' },
        { column: 'net', reason: 'TYPE_CHANGED', detail: 'net would change.' },
      ],
    }
    const placed = refusalLines(plan, CHARGE, renamed, (column) => `rename ${column} in Form.`)
    expect(placed.shown).toEqual([
      expect.objectContaining({ line: 5, message: 'note holds values. rename note in Form.' }),
      expect.objectContaining({ line: 2, message: 'net would change.' }),
    ])
    expect([...placed.said]).toEqual(['note holds values.', 'net would change.'])
    // Its line taken out: said at the name line.
    const gone = read(lines((each) => each.filter((line) => !line.startsWith('note:'))))
    expect(refusalLines(plan, CHARGE, gone, () => 'rename').shown[0]).toMatchObject({ line: 0, message: 'note holds values.' })
  })

  it('keeps the screen’s keys by name, so an unchanged column is no rename and a new name is a new column', () => {
    const base = draftOf(CHARGE)
    const reading = read(lines((each) => each.map((line) => line.replace(/^note:/, 'remark:'))))
    const kept = onKeysOf(reading.draft ?? base, base)
    expect(kept.columns.slice(0, 4).map((each) => each.key)).toEqual(base.columns.slice(0, 4).map((each) => each.key))
    expect(base.columns.some((each) => each.key === kept.columns[4]?.key)).toBe(false)
  })
})
