import { describe, expect, it } from 'vitest'

import { column, type FormatDeclaration } from './declaration.ts'
import type { InputShape } from './inputView.ts'
import { coerceProblems } from './row.ts'
import {
  readTyped,
  rowSuggestions,
  startingDraft,
  startingText,
  suggestionsAt,
  typedText,
  type TypedReading,
} from './typed.ts'

/**
 * An entry typed as lines — M65 U1, D-647. A task, declared with a column of
 * every type, typed the way the row block of a text document writes a row.
 */

const TODAY = '2026-03-10'

const TASK: FormatDeclaration = {
  language: 4,
  name: 'task',
  title: 'Task',
  notes: '',
  columns: [
    column('title', 'text', { required: true }),
    column('steps', 'integer', { minimum: 0 }),
    column('ratio', 'real'),
    column('hours', 'decimal', { scale: 2 }),
    column('done_share', 'percent'),
    column('due', 'date'),
    column('starts_at', 'time'),
    column('month', 'month'),
    column('logged', 'instant'),
    column('urgent', 'boolean'),
    column('state', 'enum', { values: ['open', 'done', 'דחוף'], required: true }),
    column('tags', 'enums', { values: ['quick', 'home', 'בית'] }),
    column('cost', 'money'),
    column('flour', 'quantity', { unit: 'g' }),
    column('project', 'link', { target: 'project' }),
    column('needs', 'links', { target: 'task' }),
    column('source', 'elsewhere'),
    column('attachment', 'file'),
  ],
  identities: [],
  aggregates: [],
  derived: [{ name: 'week', expression: 'due' }],
  nothingMustHold: true,
} as unknown as FormatDeclaration

/** The text a range covers, so a test reads the span it is about rather than its offsets. */
function covered(text: string, range: { readonly from: number; readonly to: number }): string {
  return text.slice(range.from, range.to)
}

function read(text: string, extra: Partial<Parameters<typeof readTyped>[2]> = {}): TypedReading {
  return readTyped(TASK, text, { today: TODAY, ...extra })
}

const TWO = [
  'title: Buy flour',
  'state: open',
  'cost: 12.90',
  'cost_currency: ILS',
  'flour: 500',
  'flour_unit: g',
  'due: today',
  'tags: ["quick", "בית"]',
  '',
  '',
  'title: לאפות לחם',
  'state: דחוף',
  'urgent: true',
  'hours: 1.25',
  'done_share: 40%',
  'starts_at: 9:30',
  'month: 2026-03',
  'logged: 2026-03-10T08:00:00Z',
  'steps: 3',
  'ratio: 0.5',
  'project: Kitchen',
  'needs: ["Buy flour"]',
  'source: F:/elsewhere/other.emd S1 U5',
  'attachment: C:/recipes/bread.md',
].join('\n')

describe('lines into row drafts', () => {
  it('reads each entry as a draft of the text as typed, a blank line starting the next', () => {
    const { entries, problems } = read(TWO)
    expect(problems).toEqual([])
    expect(entries).toHaveLength(2)
    expect(entries[0]?.draft).toEqual({
      title: 'Buy flour',
      state: 'open',
      cost: '12.90',
      cost_currency: 'ILS',
      flour: '500',
      flour_unit: 'g',
      due: 'today',
      tags: '["quick", "בית"]',
    })
    expect(entries[1]?.draft.title).toBe('לאפות לחם')
    expect(entries[1]?.draft.state).toBe('דחוף')
  })

  it('hands the write what offeredOf gives: a one-day word as its date, a list as a list', () => {
    const offered = read(TWO).entries[0]?.offered
    expect(offered?.due).toBe(TODAY)
    expect(offered?.tags).toEqual(['quick', 'בית'])
    expect(offered?.cost).toBe('12.90')
    expect(offered?.cost_currency).toBe('ILS')
  })

  it('says the line and the span each column came from', () => {
    const entry = read(TWO).entries[1]
    const state = entry?.fields.find((field) => field.key === 'state')
    expect(state?.name.line).toBe(12)
    expect(covered(TWO, state?.name ?? { from: 0, to: 0 })).toBe('state')
    expect(covered(TWO, state?.value ?? { from: 0, to: 0 })).toBe('דחוף')
    expect(entry?.at.line).toBe(11)
    expect(covered(TWO, entry?.at ?? { from: 0, to: 0 })).toMatch(/^title: לאפות לחם[\s\S]*bread\.md$/)
  })

  it('reads a text over several lines as the text document writes it: one JSON string', () => {
    const text = 'title: "Knead\\nthen rest"\nstate: open'
    const { entries, problems } = read(text)
    expect(problems).toEqual([])
    expect(entries[0]?.draft.title).toBe('Knead\nthen rest')
  })

  it('reads lines ending in a carriage return as the same lines', () => {
    const { entries, problems } = read('title: Buy salt\r\nstate: open\r\n')
    expect(problems).toEqual([])
    expect(entries[0]?.draft).toEqual({ title: 'Buy salt', state: 'open' })
  })
})

describe('a problem at its line', () => {
  it('says the engine’s sentence unchanged, at the value that is wrong', () => {
    const text = 'title: Buy salt\nstate: open\ndue: 2026-13-45\nsteps: -2'
    const { problems } = read(text)
    const engine = coerceProblems(TASK, { title: 'Buy salt', state: 'open', due: '2026-13-45', steps: '-2' })
    expect(problems.map((each) => each.reason)).toEqual(engine.map((each) => each.reason))
    expect(problems.map((each) => [each.kind, each.column, each.at.line, covered(text, each.at)])).toEqual([
      ['value', 'steps', 4, '-2'],
      ['value', 'due', 3, '2026-13-45'],
    ])
  })

  it('puts a required column nobody typed at the entry’s first line, as missing', () => {
    const text = 'state: open\nsteps: 2\n\ntitle: Second\nstate: done'
    const { problems } = read(text)
    expect(problems).toEqual([
      { kind: 'missing', entry: 0, column: 'title', at: { line: 1, from: 0, to: 11 }, reason: 'title is required and was not given.' },
    ])
  })

  it('refuses a line that names no column of the format, at that line, in the engine’s words', () => {
    const text = 'title: Buy salt\nstate: open\ncolour: blue\nJust a sentence'
    const { problems, entries } = read(text)
    expect(problems.map((each) => [each.kind, each.at.line, covered(text, each.at)])).toEqual([
      ['unknown', 4, 'Just a sentence'],
      ['unknown', 3, 'colour: blue'],
    ])
    expect(problems[1]?.reason).toBe(coerceProblems(TASK, { colour: '' })[0]?.reason)
    expect(problems[1]?.reason).toMatch(/^task has no colour\. It has title, /)
    expect(entries[0]?.draft).toEqual({ title: 'Buy salt', state: 'open' })
  })

  it('refuses a column typed twice in one entry, at the second line, and keeps the first', () => {
    const text = 'title: Buy salt\nstate: open\nstate: done'
    const { problems, entries } = read(text)
    expect(problems).toEqual([
      { kind: 'twice', entry: 0, column: 'state', at: { line: 3, from: 28, to: 39 }, reason: 'state is given twice in one entry.' },
    ])
    expect(entries[0]?.draft.state).toBe('open')
  })

  it('takes the same column once in each of two entries', () => {
    expect(read('title: One\nstate: open\n\ntitle: Two\nstate: open').problems).toEqual([])
  })

  it('refuses a computed column and the row’s id as columns nobody types', () => {
    const { problems } = read('title: Buy salt\nstate: open\nweek: 3\nid: abc')
    expect(problems.map((each) => each.kind)).toEqual(['unknown', 'unknown'])
    expect(problems[1]?.reason).toMatch(/^id is the identity/)
  })

  it('says a quoted value that is not a JSON string at its value, once', () => {
    const text = 'title: "Buy salt\nstate: open'
    const { problems } = read(text)
    expect(problems).toHaveLength(1)
    expect(problems[0]?.kind).toBe('value')
    expect(covered(text, problems[0]?.at ?? { from: 0, to: 0 })).toBe('"Buy salt')
  })

  it('says every problem of every entry at once', () => {
    const { problems } = read('title: One\nstate: maybe\n\nstate: open\nurgent: perhaps')
    expect(problems.map((each) => [each.entry, each.kind, each.column])).toEqual([
      [0, 'value', 'state'],
      [1, 'missing', 'title'],
      [1, 'value', 'urgent'],
    ])
  })
})

describe('a line still being typed (D-219)', () => {
  it('is unfinished, not a problem, while the cursor is on it — and its column is not missing yet', () => {
    const text = 'state: open\ntitle:'
    const typing = read(text, { cursor: text.length })
    expect(typing.problems).toEqual([])
    expect(typing.unfinished).toEqual({ line: 2, from: 12, to: 18 })
    expect(typing.entries[0]?.draft).toEqual({ state: 'open' })

    const left = read(text)
    expect(left.unfinished).toBeUndefined()
    expect(left.problems.map((each) => [each.kind, each.at.line, each.reason])).toEqual([
      ['value', 2, 'title is required and was not given.'],
    ])
  })

  it('is unfinished with a name half typed and no colon yet', () => {
    const text = 'title: Buy salt\nstate: open\nurg'
    expect(read(text, { cursor: text.length }).problems).toEqual([])
    expect(read(text).problems.map((each) => each.kind)).toEqual(['unknown'])
  })

  it('is only the cursor’s line: a line with a value under the cursor is read', () => {
    const text = 'title: Buy salt\nstate: nope'
    expect(read(text, { cursor: text.length }).problems.map((each) => each.column)).toEqual(['state'])
  })
})

/** A card charge's quick-add view: it asks the merchant and the amount, and sets the day and the state. */
const CHARGE: FormatDeclaration = {
  language: 4,
  name: 'charge',
  title: 'Card charge',
  notes: '',
  columns: [
    column('merchant', 'text', { required: true }),
    column('amount', 'money', { required: true }),
    column('date', 'date', { required: true }),
    column('state', 'enum', { values: ['pending', 'cleared'], required: true }),
    column('note', 'text'),
  ],
  identities: [],
  aggregates: [],
  nothingMustHold: true,
} as unknown as FormatDeclaration

const QUICK: InputShape = { fields: ['merchant', 'amount'], defaults: { date: 'today', state: 'pending' } }

describe('on an input view', () => {
  it('writes the view’s set defaults under what was typed', () => {
    const { entries, problems } = readTyped(CHARGE, 'merchant: Bakery\namount: 18.50\namount_currency: ILS', {
      today: TODAY,
      view: QUICK,
    })
    expect(problems).toEqual([])
    expect(entries[0]?.draft).toEqual({ merchant: 'Bakery', amount: '18.50', amount_currency: 'ILS' })
    expect(entries[0]?.offered).toMatchObject({ merchant: 'Bakery', date: TODAY, state: 'pending' })
  })

  it('refuses a line for a column the view does not ask, at that line: it sets it or leaves it out', () => {
    const text = 'merchant: Bakery\namount: 18.50\namount_currency: ILS\nstate: cleared\nnote: for the weekend'
    const { problems, entries } = readTyped(CHARGE, text, { today: TODAY, view: QUICK })
    expect(problems.map((each) => [each.kind, each.at.line, each.reason])).toEqual([
      ['view', 4, 'This view sets state itself, so it is not typed here.'],
      ['view', 5, 'This view leaves note out, so it is not typed here.'],
    ])
    expect(entries[0]?.offered.state).toBe('pending')
  })
})

describe('a pasted JSON object, or a list of them', () => {
  it('reads one object as one entry, each value as a .json file’s cell, with where each key sits', () => {
    const text = '{\n  "title": "Buy salt",\n  "state": "open",\n  "steps": 2,\n  "urgent": false,\n  "tags": ["home"]\n}'
    const { entries, problems } = read(text)
    expect(problems).toEqual([])
    expect(entries[0]?.draft).toEqual({ title: 'Buy salt', state: 'open', steps: '2', urgent: 'false', tags: '["home"]' })
    const steps = entries[0]?.fields.find((field) => field.key === 'steps')
    expect(steps?.name.line).toBe(4)
    expect(covered(text, steps?.value ?? { from: 0, to: 0 })).toBe('2')
  })

  it('reads a list of objects as entries, and says where a problem in one is', () => {
    const text = '[{"title": "One", "state": "open"},\n {"title": "Two", "state": "later", "colour": "red"}, 3]'
    const { entries, problems } = read(text)
    expect(entries).toHaveLength(2)
    expect(problems.map((each) => [each.kind, each.entry, each.at.line, covered(text, each.at)])).toEqual([
      ['json', 2, 2, '3'],
      ['unknown', 1, 2, '"colour": "red"'],
      ['value', 1, 2, '"later"'],
    ])
  })

  it('says text that starts like JSON and is not', () => {
    const { entries, problems } = read('{"title": "One",')
    expect(entries).toEqual([])
    expect(problems[0]?.kind).toBe('json')
  })
})

describe('the starting text', () => {
  it('is an input view’s asked fields in order, its asked defaults typed and a one-day word kept as the word', () => {
    const view: InputShape = {
      fields: ['date', 'amount', 'merchant'],
      defaults: { date: 'today', amount: '5 ILS', state: 'pending' },
    }
    expect(startingText(CHARGE, { view })).toBe('date: today\namount: 5\namount_currency: ILS\nmerchant: ')
  })

  it('is, with no input view, the columns New entry asks — required first, then the name and the ticked ones', () => {
    expect(Object.keys(startingDraft(TASK, { asked: new Set(['due', 'cost']) }))).toEqual([
      'title',
      'state',
      'due',
      'cost',
      'cost_currency',
    ])
    expect(startingText(CHARGE, { carried: { amount_currency: 'ILS' } })).toBe(
      'merchant: \namount: \namount_currency: ILS\ndate: \nstate: ',
    )
  })

  it('reads back, as typed, to a draft with every line it wrote', () => {
    const text = startingText(TASK, { asked: new Set(['due']) })
    expect(read(text).entries[0]?.draft).toEqual({ title: '', state: '', due: '' })
  })
})

describe('drafts as text, so Form to Typed loses nothing', () => {
  it('is the same text, read and written again, for anything it wrote', () => {
    const drafts = read(TWO).entries.map((entry) => entry.draft)
    const written = typedText(TASK, drafts)
    expect(written).toBe(TWO.replace('\n\n\n', '\n\n'))
    expect(typedText(TASK, read(written).entries.map((entry) => entry.draft))).toBe(written)
  })

  it('writes a text over several lines, a padded one and an empty field so they come back exactly', () => {
    const draft = { title: 'Knead\nthen rest', state: ' open ', due: '' }
    const written = typedText(TASK, [draft])
    expect(written).toBe('title: "Knead\\nthen rest"\nstate: " open "\ndue: ')
    expect(read(written).entries[0]?.draft).toEqual(draft)
  })

  it('writes a link a form picked by the name it is known by', () => {
    const labels = new Map([
      ['id-1', 'Kitchen'],
      ['id-2', 'Buy flour'],
    ])
    const written = typedText(TASK, [{ title: 'Bake', project: 'id-1', needs: '["id-2"]' }], { labels })
    expect(written).toBe('title: Bake\nproject: Kitchen\nneeds: ["Buy flour"]')
  })

  it('writes only what an input view asks', () => {
    expect(typedText(CHARGE, [{ merchant: 'Bakery', note: 'x', amount: '3', amount_currency: 'ILS' }], { view: QUICK })).toBe(
      'merchant: Bakery\namount: 3\namount_currency: ILS',
    )
  })
})

describe('what may come next at the cursor', () => {
  it('offers at a line’s start the columns not typed yet in this entry, required first, a currency after its figure', () => {
    // The second blank line: below it a new entry has begun with cost, and the title above is another entry's.
    const text = 'title: Buy salt\n\n\ncost: 3'
    const start = suggestionsAt(TASK, text, 17)
    expect(start.kind).toBe('list')
    if (start.kind !== 'list') return
    expect(start.items.slice(0, 2)).toEqual([
      { insert: 'title: ', label: 'title', required: true },
      { insert: 'state: ', label: 'state', required: true },
    ])

    const second = 'title: Buy salt\nstate: open\n'
    const next = suggestionsAt(TASK, second, second.length)
    if (next.kind !== 'list') throw new Error('expected a list')
    const labels = next.items.map((each) => each.label)
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('state')
    expect(labels).not.toContain('week')
    expect(labels.indexOf('cost_currency')).toBe(labels.indexOf('cost') + 1)
    expect(next.from).toBe(second.length)
  })

  it('replaces only the name when the line already has a colon', () => {
    const text = 'sta: open'
    const at = suggestionsAt(TASK, text, 2)
    if (at.kind !== 'list') throw new Error('expected a list')
    expect([at.from, at.to]).toEqual([0, 3])
    expect(at.items.find((each) => each.label === 'state')?.insert).toBe('state')
  })

  it('offers only what an input view asks', () => {
    const at = suggestionsAt(CHARGE, 'merchant: Bakery\n', 17, { view: QUICK })
    if (at.kind !== 'list') throw new Error('expected a list')
    expect(at.items.map((each) => each.label)).toEqual(['amount', 'amount_currency'])
    expect(suggestionsAt(CHARGE, 'state: ', 7, { view: QUICK })).toEqual({ kind: 'none' })
  })

  it('offers a choice’s members, a yes or no’s two words and a date’s one-day words', () => {
    const state = suggestionsAt(TASK, 'state: ', 7)
    expect(state).toEqual({
      kind: 'list',
      from: 7,
      to: 7,
      items: [
        { insert: 'open', label: 'open' },
        { insert: 'done', label: 'done' },
        { insert: 'דחוף', label: 'דחוף' },
      ],
    })
    const urgent = suggestionsAt(TASK, 'urgent:', 7)
    if (urgent.kind !== 'list') throw new Error('expected a list')
    expect(urgent.items).toEqual([
      { insert: ' true', label: 'true' },
      { insert: ' false', label: 'false' },
    ])
    const due = suggestionsAt(TASK, 'due: to', 7)
    if (due.kind !== 'list') throw new Error('expected a list')
    expect([due.from, due.to]).toEqual([5, 7])
    expect(due.items.map((each) => each.label)).toEqual(['today', 'yesterday', 'tomorrow'])
  })

  it('offers several of a list as the list with one more, leaving out what it holds', () => {
    const text = 'tags: ["quick"]'
    const at = suggestionsAt(TASK, text, text.length)
    if (at.kind !== 'list') throw new Error('expected a list')
    expect(at.items).toEqual([
      { insert: '["quick","home"]', label: 'home' },
      { insert: '["quick","בית"]', label: 'בית' },
    ])
  })

  it('asks the caller for a link’s rows by name, and turns the answer into suggestions', () => {
    const one = suggestionsAt(TASK, 'project: Kit', 12)
    expect(one).toEqual({ kind: 'rows', from: 9, to: 12, column: 'project', target: 'project', typed: 'Kit', listed: [], several: false, lead: '' })
    if (one.kind !== 'rows') return
    expect(rowSuggestions(one, ['Kitchen', '"Quoted" room'])).toEqual([
      { insert: 'Kitchen', label: 'Kitchen' },
      { insert: '"\\"Quoted\\" room"', label: '"Quoted" room' },
    ])

    const text = 'needs: ["Buy flour"]'
    const several = suggestionsAt(TASK, text, text.length)
    if (several.kind !== 'rows') throw new Error('expected rows')
    expect(several.listed).toEqual(['Buy flour'])
    expect(rowSuggestions(several, ['Buy flour', 'לאפות לחם'])).toEqual([
      { insert: '["Buy flour","לאפות לחם"]', label: 'לאפות לחם' },
    ])
  })

  it('offers nothing after a type with no words to offer, or in pasted JSON', () => {
    expect(suggestionsAt(TASK, 'steps: ', 7)).toEqual({ kind: 'none' })
    expect(suggestionsAt(TASK, '{"title": ', 10)).toEqual({ kind: 'none' })
  })
})
