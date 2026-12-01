import { shellApp, shellBridge, shellDocuments, shellUpdates } from '@/data/storage/desktop.ts'
import { canShowAbout, openAbout } from '@/ui/About.tsx'
import { canListEarlierCopies, openEarlierCopies } from '@/ui/EarlierCopies.tsx'
import type { MessageKey } from '@/i18n/catalogue.ts'
import { READ_GLYPH, type ActionGlyphName } from '@/ui/components/ActionGlyph.tsx'
import { tNow } from '@/i18n/words.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { createStore } from '@/state/store.ts'
import { isDemo } from '@/ui/edition.ts'
import { formatPlacesOf } from '@/ui/formats/places.ts'
import { openGuide } from '@/ui/guide/guideState.ts'
import { railSections } from '@/ui/nav.ts'
import { openDocumentKeptPacks, packRails, showingOf } from '@/ui/packs.ts'
import { toggleSidebar } from '@/ui/hooks/useSidebar.ts'

/**
 * Everything you can do, as a list (D-130). Nothing here does work of its own:
 * it names work that already has a button somewhere, as the shell's menu does.
 *
 * Places come straight from `nav.ts` — every section, child and tab, which the
 * sidebar never shows all of (D-157) — for someone who knows a screen's name
 * and not where it lives. Operations are the rest: save, open, read, categorize,
 * the recent documents.
 *
 * An unavailable command is absent, not greyed: in a search box a disabled row
 * wastes the keystroke. So are a pack's places and operations when the document
 * does not keep it (D-227), off the sidebar's own filter.
 */

/**
 * Whether the palette is showing — outside React, because `Ctrl/Cmd+K` on the
 * window and the shell's View menu both open it, and neither is in its tree.
 */
const paletteOpen = createStore(false)

export function setCommandPaletteOpen(next: boolean): void {
  paletteOpen.set(next)
}

export function openCommandPalette(): void {
  setCommandPaletteOpen(true)
}

export function useCommandPaletteOpen(): boolean {
  return paletteOpen.use()
}

export type CommandGroup = 'Go to' | 'Do' | 'Document' | 'Help' | 'Recent'

/** A place's name in the language now, and its English as words that still find it (D-590). */
function nameOf(place: { readonly label: string; readonly word?: MessageKey }): string {
  return place.word === undefined ? place.label : tNow(place.word)
}

function alsoEnglish(place: { readonly label: string; readonly word?: MessageKey }): string | undefined {
  return nameOf(place) === place.label ? undefined : place.label
}

export interface Command {
  readonly id: string
  readonly label: string
  readonly group: CommandGroup
  /** Extra words that should find this row — never shown. */
  readonly keywords?: string
  /** Shown right-aligned: the key that does this without the palette. */
  readonly hint?: string
  /** Shown under the label when the label alone is ambiguous — a path, mostly. */
  readonly detail?: string
  /** Drawn in the row's 16px leading slot, where words alone would leave two rows hard to tell apart. */
  readonly glyph?: ActionGlyphName
  run(): void
}

export interface CommandContext {
  /** The palette does not import the router; its host passes this in. */
  readonly go: (to: string) => void
  readonly importStatement: () => void
  /** Already loaded — the palette cannot await. */
  readonly recents: readonly { readonly path: string; readonly name: string }[]
}

export function buildCommands(context: CommandContext): readonly Command[] {
  const store = useDocumentStore.getState()
  const hasDocument = store.db !== undefined
  const kept = openDocumentKeptPacks()
  const commands: Command[] = []

  if (hasDocument) {
    const seen = new Set<string>()
    const place = (to: string, label: string, keywords?: string): void => {
      // A strip's first tab is its owner's own path: one row, not two.
      if (seen.has(to)) return
      seen.add(to)
      commands.push({
        id: `go:${to}`,
        label,
        group: 'Go to',
        ...(keywords === undefined ? {} : { keywords }),
        run: () => context.go(to),
      })
    }

    // The declared formats are places too.
    for (const section of railSections(showingOf(kept), formatPlacesOf(store.db), packRails(kept))) {
      place(section.to, nameOf(section), alsoEnglish(section))
      for (const tab of section.tabs ?? []) place(tab.to, `${nameOf(section)} · ${nameOf(tab)}`, tab.label)
      for (const child of section.children ?? []) {
        // Qualified: a palette is read out of context, and "Funds" means
        // less alone than under Wealth.
        place(child.to, `${nameOf(section)} · ${nameOf(child)}`, child.label)
        for (const tab of child.tabs ?? []) {
          place(tab.to, `${nameOf(section)} · ${nameOf(tab)}`, tab.label)
        }
      }
    }

    // The ledger's operations, dead ends without one. The engine reads onto a
    // format from that format's own screen (D-226).
    if (kept.has('ledger')) {
      commands.push(
        {
          id: 'do:categorize',
          label: tNow('palette.commands.categorize'),
          group: 'Do',
          keywords: 'uncategorized file rows',
          run: () => context.go('/transactions/merchants'),
        },
        // One door per kind, each named for what it reads (D-636); a fund report
        // is picked as a statement is, and the batch hands it to the fund it names.
        {
          id: 'do:import',
          glyph: READ_GLYPH.statements,
          label: tNow('palette.commands.import'),
          group: 'Do',
          keywords: 'import statement card bank xlsx csv pdf upload open file read',
          run: context.importStatement,
        },
        {
          id: 'do:paychecks',
          glyph: READ_GLYPH.paychecks,
          label: tNow('palette.commands.paychecks'),
          group: 'Do',
          keywords: 'import paycheck payslip salary pdf upload open file read',
          run: () => context.go('/paychecks/read'),
        },
        {
          id: 'do:report',
          glyph: READ_GLYPH.report,
          label: tNow('palette.commands.report'),
          group: 'Do',
          keywords: 'import fund report pension provident pdf upload open file read',
          run: context.importStatement,
        },
      )
    }
  }

  commands.push({
    id: 'do:sidebar',
    label: tNow('palette.commands.sidebar'),
    group: 'Do',
    hint: 'Ctrl+B',
    keywords: 'collapse expand nav',
    run: toggleSidebar,
  })

  // The demo has no Document group and no recents: a visitor has no file (D-413).
  if (isDemo()) return [...commands, ...helpCommands(kept.has('ledger') && hasDocument)]

  commands.push(
    // One name per command, as the File menu says it; *document* is a keyword (D-531).
    {
      id: 'doc:new',
      label: tNow('palette.commands.new'),
      group: 'Document',
      hint: 'Ctrl+N',
      keywords: 'new document file create blank',
      run: () => void useDocumentStore.getState().requestNew(),
    },
    {
      id: 'doc:open',
      label: tNow('palette.commands.open'),
      group: 'Document',
      hint: 'Ctrl+O',
      keywords: 'open document file',
      run: () => void useDocumentStore.getState().requestOpenFile(),
    },
  )

  if (hasDocument) {
    commands.push(
      {
        id: 'doc:save',
        label: tNow('palette.commands.save'),
        group: 'Document',
        hint: 'Ctrl+S',
        run: () => void useDocumentStore.getState().save(),
      },
      {
        id: 'doc:save-as',
        // A new file, and the window carries on in it: Save as (D-531).
        label: tNow('palette.commands.saveAs'),
        group: 'Document',
        hint: 'Ctrl+Shift+S',
        keywords: 'save copy new file rename elsewhere',
        run: () => void useDocumentStore.getState().saveCopyAs(),
      },
      // `keep_copy`'s half on a screen (D-399): a named copy among the earlier
      // copies (D-470), or held in a browser page until downloaded.
      {
        id: 'doc:keep-copy',
        label: tNow('palette.commands.backUp'),
        group: 'Document',
        keywords: 'backup snapshot before undo named copy',
        detail:
          store.adapter.backup !== undefined
            ? tNow('palette.commands.backUpShell')
            : tNow('palette.commands.backUpPage'),
        run: () => void useDocumentStore.getState().keepCopy('now'),
      },
      // The shell's File › Earlier copies (D-455): the copies taken before an
      // assistant's write, in a folder a browser does not have.
      ...(canListEarlierCopies()
        ? [
            {
              id: 'doc:earlier-copies',
              label: tNow('palette.commands.earlierCopies'),
              group: 'Document' as const,
              keywords: 'backup restore undo previous version bak',
              detail: tNow('palette.commands.earlierCopiesDetail'),
              run: openEarlierCopies,
            },
          ]
        : []),
      // The per-file storage choice, made only here (D-246): a command and not
      // a setting, since it changes what the file is; the label says which way.
      store.encoding === 'text'
        ? {
            id: 'doc:as-sqlite',
            label: tNow('palette.commands.asSqlite'),
            group: 'Document',
            keywords: 'binary format encoding convert database',
            detail: tNow('palette.commands.asSqliteDetail'),
            run: () => void useDocumentStore.getState().convertTo('sqlite'),
          }
        : {
            id: 'doc:as-text',
            label: tNow('palette.commands.asText'),
            group: 'Document',
            keywords: 'markdown format encoding convert readable git diff',
            detail: tNow('palette.commands.asTextDetail'),
            run: () => void useDocumentStore.getState().convertTo('text'),
          },
    )
  }

  commands.push(...helpCommands(kept.has('ledger') && hasDocument))

  for (const entry of context.recents) {
    commands.push({
      id: `recent:${entry.path}`,
      label: entry.name,
      group: 'Recent',
      detail: entry.path,
      // `requestOpen`, not `openDocumentAt`: over unsaved work it becomes a
      // notice instead of throwing the work away.
      run: () => void useDocumentStore.getState().requestOpen(entry.path),
    })
  }

  // File › Open recent › Clear recent documents, beside what it clears.
  const clearRecents = shellDocuments()?.clearRecents
  if (context.recents.length > 0 && clearRecents !== undefined) {
    commands.push({
      id: 'recent:clear',
      label: tNow('palette.commands.clearRecents'),
      group: 'Recent',
      keywords: 'forget list history',
      run: () => void clearRecents(),
    })
  }

  return commands
}

/**
 * Every item of the shell's Help menu, which hides behind Alt (D-458);
 * `menuParity.test.ts` fails when the menu gains one this list, or the Document
 * group, lacks. Guide me only where a ledger is kept — the guide walks its screens.
 */
function helpCommands(guide: boolean): Command[] {
  const help: Command[] = []
  // Help › Guide me, for the build with no menu bar (D-330).
  if (guide) {
    help.push({
      id: 'help:guide',
      label: tNow('palette.commands.guide'),
      group: 'Help',
      keywords: 'help getting started tour walk onboarding',
      run: () => openGuide(),
    })
  }
  // Help › About: the page's own (D-457), with the folder of earlier copies.
  if (canShowAbout()) {
    help.push({
      id: 'help:about',
      label: tNow('palette.commands.about'),
      group: 'Help',
      keywords: 'help version license earlier copies backups folder size',
      run: openAbout,
    })
  }
  const app = shellApp()
  const openText = app?.openText
  if (openText !== undefined) {
    help.push(
      {
        id: 'help:license',
        label: tNow('palette.commands.license'),
        group: 'Help',
        keywords: 'help agpl gnu terms licence',
        run: () => void openText('license'),
      },
      {
        id: 'help:notices',
        label: tNow('palette.commands.notices'),
        group: 'Help',
        keywords: 'help licenses credits open source',
        run: () => void openText('notices'),
      },
    )
  }
  const openSource = app?.openSource
  if (openSource !== undefined) {
    help.push({
      id: 'help:source',
      label: tNow('palette.commands.source'),
      group: 'Help',
      keywords: 'help repository github agpl',
      detail: tNow('palette.commands.sourceDetail'),
      run: () => void openSource(),
    })
  }
  // Help › Check for updates now (D-502): one check, setting on or off, answered in the notice.
  const updates = shellUpdates()
  if (updates !== undefined) {
    help.push({
      id: 'help:check-updates',
      label: tNow('palette.commands.updates'),
      group: 'Help',
      keywords: 'help update upgrade new version release download',
      run: () => void updates.checkNow(),
    })
  }
  return help
}

/** The palette's key as this machine writes it; a browser tab that will not say is not a Mac. */
export function commandPaletteKey(): string {
  const platform =
    shellBridge()?.platform ?? (typeof navigator === 'undefined' ? '' : navigator.platform)
  return /^(darwin|mac)/i.test(platform) ? '⌘K' : 'Ctrl+K'
}

/** The recents list, or nothing outside the shell. Awaited before the palette opens. */
export async function loadRecents(): Promise<readonly { path: string; name: string }[]> {
  try {
    return (await shellDocuments()?.recents()) ?? []
  } catch {
    // A recents file that cannot be read is not a reason to have no palette.
    return []
  }
}

/**
 * Filter and rank on a subsequence match, so "wsav" finds "Wealth · Savings".
 * Stable within a score: a tie keeps places before operations before recents.
 */
export function filterCommands(
  commands: readonly Command[],
  query: string,
  /**
   * Only matches that cross at most one gap: with entries shown under the
   * commands, one found by walking its whole label is noise above them.
   */
  tight = false,
): readonly Command[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return commands

  const scored: { command: Command; score: number; at: number }[] = []
  for (const [at, command] of commands.entries()) {
    const haystack = `${command.label} ${command.keywords ?? ''}`.toLowerCase()
    const score = subsequenceScore(haystack, needle)
    if (score !== undefined && (!tight || score < TIGHT)) scored.push({ command, score, at })
  }

  scored.sort((a, b) => (a.score === b.score ? a.at - b.at : a.score - b.score))
  return scored.map((entry) => entry.command)
}

/** A score under this crossed at most one gap. */
const TIGHT = 200

/**
 * Lower is better: a gap crossed costs far more than a late start. Start first
 * would rank "trend" in *Toggle the sidebar* above *Trends*; a person types a
 * word, so contiguity is the signal and the start only breaks ties.
 */
function subsequenceScore(haystack: string, needle: string): number | undefined {
  let index = 0
  let first: number | undefined
  let gaps = 0
  let previous = -1

  for (const character of needle) {
    const found = haystack.indexOf(character, index)
    if (found === -1) return undefined
    if (first === undefined) first = found
    if (previous !== -1 && found !== previous + 1) gaps += 1
    previous = found
    index = found + 1
  }

  return gaps * 100 + (first ?? 0)
}
