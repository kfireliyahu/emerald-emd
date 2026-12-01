import { useMemo } from 'react'
import type { Database } from 'sql.js'

import { PACKS, packsKeptBy } from '@/data/packs/packs.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { groupByPack, type FormatsByPack, type PackRail } from '@/ui/nav.ts'

/**
 * Which packs are showing: the open document's, read off what it declares
 * (D-266, D-228) — never a flag on the machine or a preference in the file
 * (D-115). A document keeping a ledger shows its screens and opens on its month.
 */

/**
 * **Which packs a document keeps** — every pack asked, each by its own
 * test (`data/packs/packs.ts`). `keepsLedger` is this question asked of one.
 */
export function keptPacks(db: Database | undefined): ReadonlySet<string> {
  return packsKeptBy(db)
}

/** Whether a document keeps a ledger — the pack has seeded it (D-266). */
export function keepsLedger(db: Database | undefined): boolean {
  return keptPacks(db).has('ledger')
}

/** Which packs the open document keeps, outside React. */
export function openDocumentKeptPacks(): ReadonlySet<string> {
  return keptPacks(useDocumentStore.getState().db)
}

/** Which packs the open document keeps, recomputed whenever it changes. */
export function useKeptPacks(): ReadonlySet<string> {
  const db = useDocumentStore((state) => state.db)
  const revision = useDocumentStore((state) => state.revision)
  // `revision` moves on every mutation, which is when the answer can change.
  return useMemo(() => keptPacks(db), [db, revision])
}

/**
 * **Whether the open document keeps a ledger** (D-266). A document that
 * does not has no `fmt_account` for a ledger screen to read, so the rail, the
 * screens, the notices and onboarding ask this first.
 */
export function useKeepsLedger(): boolean {
  return useKeptPacks().has('ledger')
}

/** The rail's showing map: every pack, kept or not. */
export function showingOf(kept: ReadonlySet<string>): Readonly<Record<string, boolean>> {
  return Object.fromEntries(PACKS.map((pack) => [pack.id, kept.has(pack.id)]))
}

/**
 * The kept packs, as the rail draws them: one that declares views is a section
 * of its own, built from the views and not from a branch naming the pack; one
 * that declares none has its formats under its name in `Formats`.
 */
export function packRails(kept: ReadonlySet<string>): readonly PackRail[] {
  return PACKS.filter((pack) => kept.has(pack.id)).map((pack) => ({
    id: pack.id,
    title: pack.title,
    views: pack.places(),
    formats: [...pack.formats()],
  }))
}

/**
 * A person's own formats first, then each pack's under its name — asked by
 * every list of formats, so they agree on whose a format is. A pack's when the
 * document keeps that pack (D-266) and it declares that name; a column the
 * person added does not make it theirs (D-269).
 */
export function formatsByPack<T>(
  formats: readonly T[],
  kept: ReadonlySet<string>,
  nameOf: (format: T) => string,
): FormatsByPack<T> {
  return groupByPack(formats, packRails(kept), nameOf)
}
