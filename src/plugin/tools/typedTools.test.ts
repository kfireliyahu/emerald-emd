/**
 * **The tools take the same typed text** — M65 U6, D-649.
 *
 * `declare_format text:` declares one format or several from the short
 * spelling (M65 U4), checked together and written all or none, so two formats
 * that point at each other need no order; `record_format_rows text:` writes
 * entries as M65 U1 reads them, a blank line between. A refusal names its
 * line, both spellings at once are refused, and `formats` with a `format` ends
 * with the short text a model can write back.
 */

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDatabase, exportDatabase } from '@/data/db/database.ts'

import { declareFormatTool, formatRowsTool, formatsTool, recordFormatRowsTool } from './formats.ts'
import { NO_CLIENT } from './tool.ts'
import { arrangeViewsTool } from './views.ts'
import { tempDir } from '../../testing/tempDir'

/** Two formats that point at each other, the one that points first. */
const RECIPES = [
  'step title Recipe step',
  'recipe: link to recipe required',
  'position: whole number required min 1',
  'says: text required',
  '',
  'recipe',
  'name: text required unique — What it is called',
  'servings: whole number min 1 max 50',
  'first_step: link to step',
].join('\n')

async function blank(): Promise<string> {
  const db = await createDatabase()
  const path = join(await tempDir('emerald-typed-'), 'recipes.emd')
  await writeFile(path, exportDatabase(db))
  db.close()
  return path
}

async function recipes(): Promise<string> {
  const path = await blank()
  const declared = await declareFormatTool.run({ path, text: RECIPES, commit: true }, NO_CLIENT)
  expect(declared).toContain('**2 formats declared**')
  const pancakes = await recordFormatRowsTool.run({ path, format: 'recipe', text: 'name: Pancakes\nservings: 4' }, NO_CLIENT)
  expect(pancakes).toMatch(/1 row added/)
  return path
}

describe('declare_format text (M65 U6)', () => {
  it('declares two formats that point at each other from one text, in the order their links need', async () => {
    const path = await blank()
    const dry = await declareFormatTool.run({ path, text: RECIPES }, NO_CLIENT)
    expect(dry).toContain('**2 formats, declared in the order their links need**')
    expect(dry).toContain('**Nothing has been written.**')

    expect(await declareFormatTool.run({ path, text: RECIPES, commit: true }, NO_CLIENT)).toContain('**2 formats declared**')
    const step = await formatsTool.run({ path, format: 'step' }, NO_CLIENT)
    expect(step).toContain('**Recipe step** — `step`')
    expect(step).toContain('recipe: link to recipe required')
    expect(await formatsTool.run({ path, format: 'recipe' }, NO_CLIENT)).toContain('first_step: link to step')
  })

  it('refuses a text with a problem at its line, and writes none of it', async () => {
    const path = await blank()
    const text = 'task\ntitle: text required\nsize: colour\n\nnote\nbody: text'
    const refused = await declareFormatTool.run({ path, text, commit: true }, NO_CLIENT)
    expect(refused).toContain('**Nothing will be declared.**')
    expect(refused).toMatch(/- line 3: /)
    expect(await formatsTool.run({ path }, NO_CLIENT)).toContain('declares no formats')
  })

  it('names the line of a format the document already has', async () => {
    const path = await recipes()
    const again = await declareFormatTool.run({ path, text: 'note\nbody: text\n\nrecipe\nname: text', commit: true }, NO_CLIENT)
    expect(again).toContain('- line 4: This document already has a format called recipe.')
    expect(await formatsTool.run({ path }, NO_CLIENT)).not.toContain('| note |')
  })

  it('refuses the text beside the JSON arguments', async () => {
    const path = await blank()
    await expect(
      declareFormatTool.run({ path, text: 'task\ntitle: text', format: 'task', columns: [{ name: 'title', type: 'text' }] }, NO_CLIENT),
    ).rejects.toThrow(/not both/)
  })
})

describe('formats ends with the short text (M65 U6)', () => {
  it('prints the spelling declare_format takes, and says what it does not carry', async () => {
    const path = await recipes()
    const recipe = await formatsTool.run({ path, format: 'recipe' }, NO_CLIENT)
    expect(recipe.trimEnd().endsWith(
      ['## As text', '', '```', 'recipe', 'name: text required unique — What it is called', 'servings: whole number min 1 max 50', 'first_step: link to step', '```'].join('\n'),
    )).toBe(true)

    const withClaim = await blank()
    const claimed = await declareFormatTool.run(
      {
        path: withClaim,
        format: 'charge',
        title: 'Card charge',
        columns: [
          { name: 'net', type: 'real' },
          { name: 'tax', type: 'real' },
          { name: 'gross', type: 'real' },
        ],
        claims: [{ name: 'adds_up', expression: 'net + tax = gross' }],
        commit: true,
      },
      NO_CLIENT,
    )
    expect(claimed).toContain('is declared')
    expect(await formatsTool.run({ path: withClaim, format: 'charge' }, NO_CLIENT)).toContain('1 claim is kept as it is.')
  })
})

describe('record_format_rows text (M65 U6)', () => {
  it('writes three entries from one text, a link by its name', async () => {
    const path = await recipes()
    const text = [
      'recipe: Pancakes',
      'position: 1',
      'says: Whisk the batter',
      '',
      'recipe: Pancakes',
      'position: 2',
      'says: Rest it ten minutes',
      '',
      'recipe: Pancakes',
      'position: 3',
      'says: Fry each side',
    ].join('\n')
    const dry = await recordFormatRowsTool.run({ path, format: 'step', text, commit: false }, NO_CLIENT)
    expect(dry).toContain('3 rows would be added to Recipe step')
    expect(await formatRowsTool.run({ path, format: 'step' }, NO_CLIENT)).toMatch(/no rows/)

    expect(await recordFormatRowsTool.run({ path, format: 'step', text }, NO_CLIENT)).toMatch(/3 rows added/)
    const rows = await formatRowsTool.run({ path, format: 'step', columns: ['recipe', 'position', 'says'], order: 'position' }, NO_CLIENT)
    expect(rows).toContain('| Pancakes | 1 | Whisk the batter |')
    expect(rows).toContain('| Pancakes | 3 | Fry each side |')
  })

  it('refuses the batch with each problem at its line', async () => {
    const path = await recipes()
    const text = ['recipe: Pancakes', 'position: 1', 'says: Whisk', '', 'recipe: Pancakes', 'position: first', 'says: Fry'].join('\n')
    const refused = await recordFormatRowsTool.run({ path, format: 'step', text }, NO_CLIENT)
    expect(refused).toContain('**Nothing was written.**')
    expect(refused).toContain('| Entry | Line | Why |')
    expect(refused).toMatch(/\| #2 \| 6 \| .*position/)
  })

  it('names the line of an entry the write itself refuses — a link to no row', async () => {
    const path = await recipes()
    const text = ['recipe: Pancakes', 'position: 1', 'says: Whisk', '', 'recipe: Waffles', 'position: 1', 'says: Heat the iron'].join('\n')
    const refused = await recordFormatRowsTool.run({ path, format: 'step', text }, NO_CLIENT)
    expect(refused).toContain('**Nothing was written.**')
    expect(refused).toMatch(/\| #2 \| 5 \| /)
  })

  it('refuses rows and text together', async () => {
    const path = await recipes()
    await expect(
      recordFormatRowsTool.run({ path, format: 'recipe', text: 'name: Soup', rows: [{ name: 'Soup' }] }, NO_CLIENT),
    ).rejects.toThrow(/not both/)
  })

  describe('through an input view', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 10, 3, 9, 30))
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('fills what an entry leaves out from the view’s defaults, as rows do', async () => {
      const path = await blank()
      await declareFormatTool.run(
        { path, text: 'charge title Card charge\nmerchant: text required\ndate: date required\nstate: choice required of pending, cleared', commit: true },
        NO_CLIENT,
      )
      const saved = await arrangeViewsTool.run(
        {
          path,
          settings: [{ format: 'charge', view: 'saved', name: 'Quick', kind: 'input', fields: ['merchant'], defaults: { date: 'today', state: 'pending' } }],
          commit: true,
        },
        NO_CLIENT,
      )
      expect(saved).not.toMatch(/refus|cannot|needs/i)
      const text = 'merchant: Corner cafe\n\nmerchant: Bookshop'
      const dry = await recordFormatRowsTool.run({ path, format: 'charge', text, view: 'Quick', commit: false }, NO_CLIENT)
      expect(dry).toContain('**Row 2** — date and state from Quick')
      expect(dry).toContain('- date: 2026-11-03')

      const typedAState = await recordFormatRowsTool.run({ path, format: 'charge', text: 'merchant: Bakery\nstate: cleared', view: 'Quick' }, NO_CLIENT)
      expect(typedAState).toMatch(/\| #1 \| 2 \| This view sets state itself/)
    })
  })
})
