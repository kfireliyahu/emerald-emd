import { createContext } from 'react'

/**
 * **The format pages, drawn where nothing can be written**: the MCP App's
 * frame shows a copy that is never saved, so an edit would be a promise nobody
 * keeps. Present, it is the sentence the entry's bar says, read as a pack's
 * lock is (D-269): no add, edit, remove or shape change — only looking, and the
 * copy's board lanes. A column's width has no handle here (D-558): it is the
 * format's one width. Absent, nothing changes.
 */
export const ReadOnly = createContext<string | undefined>(undefined)
