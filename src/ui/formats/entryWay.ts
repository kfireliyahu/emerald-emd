import { useState } from 'react'

import { readPreference, writePreference } from '@/data/runtime/preference.ts'

import type { EntryWay } from './typedEntries.ts'

/**
 * **New entry's Form | Typed** (M65 U3, D-647): the window's choice, per
 * format, kept the way the entry list's is (`useEntryList`) — an input view
 * keeps its own in its address, but New entry has no view to keep it in.
 * Form unless Typed was chosen.
 */
const PREFIX = 'fc-entry-way:'

export function readEntryWay(format: string): EntryWay {
  return readPreference(`${PREFIX}${format}`) === 'typed' ? 'typed' : 'form'
}

export function useEntryWay(format: string | undefined): readonly [EntryWay, (next: EntryWay) => void] {
  const [chosen, setChosen] = useState<{ readonly format: string | undefined; readonly way: EntryWay }>(() => ({
    format,
    way: format === undefined ? 'form' : readEntryWay(format),
  }))
  // Another format's New entry reads its own choice.
  const way = chosen.format === format ? chosen.way : format === undefined ? 'form' : readEntryWay(format)
  const choose = (next: EntryWay): void => {
    if (format === undefined) return
    writePreference(`${PREFIX}${format}`, next === 'typed' ? 'typed' : undefined)
    setChosen({ format, way: next })
  }
  return [way, choose]
}
