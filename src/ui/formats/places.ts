import { useMemo } from 'react'
import type { Database } from 'sql.js'

import { listDeclarations } from '@/data/repositories/formatRepository.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import type { FormatPlace } from '@/ui/nav.ts'

/**
 * The declared formats, as places in the rail (D-227). `nav.ts` stays a static
 * list — navigation as data, which a list read from a database is not — so the
 * document's formats are handed to `railSections` from here, and the sidebar
 * and the palette take the same list from the same function (D-130).
 */
export function formatPlacesOf(db: Database | undefined): readonly FormatPlace[] {
  if (db === undefined) return []
  return listDeclarations(db).map((format) => ({
    name: format.name,
    title: format.title,
    dated: format.columns.some((column) => column.type === 'date'),
  }))
}

/** The same, recomputed whenever the document changes under us. */
export function useFormatPlaces(): readonly FormatPlace[] {
  const db = useDocumentStore((state) => state.db)
  const revision = useDocumentStore((state) => state.revision)
  // `revision` is the dependency that matters: every mutation bumps it, and
  // declaring a format is a mutation, so a new one appears in the rail without
  // anything here knowing that is what happened.
  return useMemo(() => formatPlacesOf(db), [db, revision])
}
