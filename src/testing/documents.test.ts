import { readFile } from 'node:fs/promises'

import { describe, expect, it } from 'vitest'

import { listFormats } from '@/data/repositories/formatRepository.ts'
import { listRows } from '@/data/repositories/formatRowRepository.ts'
import { parse } from '@/domain/format/artefact.ts'

import { declaredDocument, emptyDocument, ledgerDocument, reopen } from './documents'

const BOOK = (() => {
  const parsed = parse(`---
format: book
title: Book
language: 23
---

| column | type | points at | unit | per | required | unique | values | min | max | note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| title | text |  |  |  | yes |  |  |  |  |  |
`)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.value
})()

describe('the documents a test makes', () => {
  it('writes an empty one as SQLite bytes', async () => {
    const path = await emptyDocument({ name: 'empty.emd' })
    expect(path.endsWith('empty.emd')).toBe(true)
    expect(Buffer.from(await readFile(path)).subarray(0, 15).toString()).toBe('SQLite format 3')
    expect(listFormats(await reopen(path))).toEqual([])
  })

  it('declares a format and writes its rows, in either encoding, and reads either back', async () => {
    const rows = { book: [{ title: 'Dune' }, { title: 'Emma' }] }
    const bytes = await declaredDocument([BOOK], rows)
    const text = await declaredDocument([BOOK], rows, { encoding: 'text' })
    expect((await readFile(text, 'utf8')).startsWith('SQLite format 3')).toBe(false)
    for (const path of [bytes, text]) {
      expect(listRows(await reopen(path), BOOK).map((row) => row.cells['title']).sort()).toEqual(['Dune', 'Emma'])
    }
  })

  it('keeps the ledger', async () => {
    const names = listFormats(await reopen(await ledgerDocument())).map((format) => format.name)
    expect(names).toContain('transaction')
  })
})
