/**
 * The navigation, as data (D-130), intake first (D-157): a payslip, a
 * statement and a fund report are brought in, a plan is made once they are in,
 * and savings, debts and net worth are what they add up to.
 *
 * Three levels, two of them in the sidebar: a section and its children are
 * places; a child's `tabs` are views of one place, switched on the screen. The
 * palette shows all three, for someone who knows a screen's name and not where
 * it lives. Old routes still resolve through the redirects in `App.tsx` (D-031).
 *
 * A place names its pack (`pack`, D-227) and `railSections` leaves out the
 * packs the document does not keep; a hidden place keeps its route, section and
 * tab strip, because the filter is what you are offered, not what exists.
 */

import { ENGLISH, type MessageKey } from '@/i18n/catalogue.ts'

/** Which of the hand-drawn glyphs a top-level item wears when collapsed. */
export type NavGlyph =
  | 'home'
  | 'dashboard'
  | 'transactions'
  | 'paychecks'
  | 'plan'
  | 'wealth'
  | 'categories'
  | 'formats'
  | 'connections'
  | 'agenda'
  | 'mcp'
  | 'settings'
  | 'pack'

/**
 * A view of a place, drawn as a tab strip above the screen (`ViewTabs`) and
 * never in the sidebar. The first tab's `to` is its owner's own path, so the
 * strip has something to be on when you arrive from the sidebar.
 */
export interface NavTab {
  readonly to: string
  readonly label: string
  /**
   * The key its name is translated by when the app names it (D-584), here and
   * on every place; absent for a name the document gives, a format's or a
   * pack's. `label` is the English either way, which the palette and tests read.
   */
  readonly word?: MessageKey
  /**
   * Paths that are this view's screens without being views of their own —
   * reading files is the month's, so Month stays lit while it is open.
   */
  readonly also?: readonly string[]
}

export interface NavChild {
  readonly to: string
  readonly label: string
  readonly word?: MessageKey
  /** Lit only on its own path, as Home is: Wealth's overview is `/wealth` itself. */
  readonly end?: boolean
  /** Paths that belong to a child lit with `end`, which `startsAt` would not reach. */
  readonly also?: readonly string[]
  readonly tabs?: readonly NavTab[]
  /** Whose place this is. Absent means the engine's, which every document has. */
  readonly pack?: PackId
  /**
   * An engine place offered only to a document keeping one of these packs
   * (D-605), as Export is; its route still opens in any document, unguarded.
   */
  readonly anyOf?: readonly PackId[]
  /**
   * The heading it is drawn under, indented once more — the name of the pack a
   * format came from. Children that share one are drawn together.
   */
  readonly group?: string
  /**
   * The format this place is, by name, when it is one — drawn in the rail as
   * a folder of its entries (D-475).
   */
  readonly format?: string
}

/**
 * A pack a place can belong to (D-227): a name, not a closed list, since every
 * pack in `data/packs/packs.ts` is asked. Only the ledger has hand-drawn places
 * in `NAVIGATION`; a pack that declares views is drawn from them (`PackRail`).
 */
export type PackId = string

export interface NavSection {
  readonly to: string
  readonly label: string
  readonly word?: MessageKey
  readonly glyph: NavGlyph
  /** Whose place this is. Absent means the engine's, which every document has. */
  readonly pack?: PackId
  /**
   * `end` only for Home: without it the root matches every route beneath it
   * and the sidebar shows two active items.
   */
  readonly end?: boolean
  /** Shown nested, and only while the section is the one you are in. */
  readonly children?: readonly NavChild[]
  /** Views of the section itself, for a section with no children. */
  readonly tabs?: readonly NavTab[]
}

/**
 * A place the app names: its English label and the key its word is found by in
 * the catalogue (D-584), from the one entry, so the two cannot drift.
 */
function named(key: keyof typeof ENGLISH.rail): { readonly label: string; readonly word: MessageKey } {
  return { label: ENGLISH.rail[key], word: `rail.${key}` }
}

export const NAVIGATION: readonly NavSection[] = [
  {
    to: '/',
    ...named('home'),
    glyph: 'home',
    pack: 'ledger',
    end: true,
    // The period control (D-157, D-313); `/trends` lands on the year. Read
    // files and the one Readers list are the month's own screens.
    tabs: [
      { to: '/', ...named('month'), also: ['/read'] },
      { to: '/year', ...named('year') },
    ],
  },
  // The document's dashboard (D-521): right under Home, and `#/` itself in a
  // document with no ledger. Blocks from any format, and nothing else (D-514).
  { to: '/dashboard', ...named('dashboard'), glyph: 'dashboard' },
  {
    to: '/transactions',
    ...named('transactions'),
    glyph: 'transactions',
    pack: 'ledger',
    // All rows and By merchant are a tab strip, not a switch in each page's
    // header — one way of drawing a section's views (D-618).
    tabs: [
      { to: '/transactions', ...named('allRows') },
      { to: '/transactions/merchants', ...named('byMerchant') },
    ],
  },
  // Intake, not planning: a payslip is a document you bring in, and Plan is
  // what you do once it is in; `#/plan/paychecks` still lands here (D-157).
  {
    to: '/paychecks',
    ...named('paychecks'),
    glyph: 'paychecks',
    pack: 'ledger',
    // Deduction types are a tab and not a place: they are what the slips here
    // are made of (D-170). Where a slip went is half of the month, and
    // `/paychecks/trace` lands there (D-193).
    tabs: [
      { to: '/paychecks', ...named('paychecks') },
      { to: '/paychecks/deductions', ...named('deductionTypes') },
    ],
  },
  {
    to: '/plan',
    ...named('plan'),
    glyph: 'plan',
    pack: 'ledger',
    // **Month and Year, as Home has** (D-631): the year is each bucket's total against
    // what its months planned — the same plan over a longer window, so a view and not a place.
    tabs: [
      { to: '/plan', ...named('month') },
      { to: '/plan/year', ...named('year') },
    ],
  },
  {
    to: '/wealth',
    ...named('wealth'),
    glyph: 'wealth',
    pack: 'ledger',
    // Four places, and a tab strip only where a place has views (D-312). Every
    // old path forwards (D-031).
    children: [
      { to: '/wealth', ...named('netWorth'), end: true, also: ['/wealth/places'] },
      { to: '/wealth/goals', ...named('goals') },
      { to: '/wealth/debts', ...named('debts') },
      // Fee impact and the deposit check are sections of Funds (D-327), and their paths
      // open Funds with the section open.
      { to: '/wealth/funds', ...named('funds'), also: ['/wealth/fees', '/wealth/deposits'] },
    ],
  },
  // Rules sit beside the categories they fill.
  {
    to: '/categories',
    ...named('categories'),
    glyph: 'categories',
    pack: 'ledger',
    tabs: [
      { to: '/categories', ...named('categories') },
      { to: '/categories/rules', ...named('rules') },
    ],
  },
  // The engine's, and a place rather than a setting (D-216): a declared format
  // is a kind of thing this document can hold, as Transactions is.
  { to: '/formats', ...named('formats'), glyph: 'formats' },
  // The third arrow, as a place (D-233): a link and an aggregate are facts
  // about two formats, so they are authored between two bubbles.
  { to: '/connections', ...named('connections'), glyph: 'connections' },
  // Every dated format's rows on one list of days (D-473), drawn only while
  // some format has a date (`railSections`).
  { to: '/agenda', ...named('agenda'), glyph: 'agenda' },
  // An assistant's way into the document (D-295), so in the rail and not in
  // Settings.
  { to: '/mcp', ...named('assistants'), glyph: 'mcp' },
  {
    to: '/settings',
    ...named('settings'),
    glyph: 'settings',
    children: [
      // Where a document takes the ledger on (D-227): in Settings because that
      // section is always there.
      { to: '/settings/packs', ...named('packs') },
      { to: '/settings/accounts', ...named('accounts'), pack: 'ledger' },
      // A local model works a declaration out from an example (D-221).
      { to: '/settings/model', ...named('localModel') },
      // The day this document's weeks start on (D-528): what `this week`
      // names, kept in the file beside its currency.
      { to: '/settings/calendar', ...named('calendar') },
      // This computer's language, never the document's, so no pack's (D-584).
      { to: '/settings/language', ...named('language') },
      // The ledger's spreadsheets (D-313) and a document's saved exports
      // (D-605), so a document keeping either pack is offered it.
      { to: '/settings/export', ...named('export'), anyOf: ['ledger', 'exports'] },
    ],
  },
]

/** A declared format, as the rail needs it. Its name is its route. */
export interface FormatPlace {
  readonly name: string
  readonly title: string
  /** Whether it has a date column, and so is on the agenda. */
  readonly dated?: boolean
}

/** The engine's own section, which is the one the document adds children to. */
export const FORMATS_PATH = '/formats'

/** The graph across formats. */
export const CONNECTIONS_PATH = '/connections'

/** Every dated format's rows from today (D-473). */
export const AGENDA_PATH = '/agenda'

/**
 * The route a format's rows are on — its name, not its table: a reader who had
 * to know the `fmt_` prefix to read a URL would be reading storage (D-216).
 */
export function formatPath(name: string): string {
  return `${FORMATS_PATH}/${name}`
}

/**
 * The table an entry page goes back to, as it was filtered and sorted: `search`
 * is the address's — `?state=open&search=bidi&order:date=descending`, or empty.
 */
export function tablePath(name: string, search: string): string {
  return formatPath(name) + search
}

/**
 * One entry of a format, the one view of a row (D-401): a row's id, or `new`
 * for a row not written yet — an id is a uuid, so never the word `new`.
 */
export function entryPath(name: string, entry: string): string {
  return `${formatPath(name)}/entry/${encodeURIComponent(entry)}`
}

/** A format's board (D-301): its rows as cards in lanes. */
export function boardPath(name: string): string {
  return `${formatPath(name)}/board`
}

/** A format's roadmap (D-302): its rows in order, with what names each. */
export function roadmapPath(name: string): string {
  return `${formatPath(name)}/roadmap`
}

/** A format's ready view (D-303): what waits on nothing still open. */
export function readyPath(name: string): string {
  return `${formatPath(name)}/ready`
}

/** A format's list (D-519): one line per row, a tick, grouped by a column. Every format has one. */
export function listPath(name: string): string {
  return `${formatPath(name)}/list`
}

/**
 * Where a saved view opens (D-520): its kind's route with the address it keeps,
 * `#/formats/task/list?due=today` — not a route of its own, so changing the
 * filter there changes the view as drawn, never the one kept.
 */
export function savedViewPath(
  format: string,
  kind: 'table' | 'board' | 'list' | 'roadmap' | 'ready' | 'input',
  address: string,
  name?: string,
): string {
  // An input view opens its own form (D-535), not the address it keeps.
  if (kind === 'input') return inputPath(format, name)
  const path =
    kind === 'board'
      ? boardPath(format)
      : kind === 'list'
        ? listPath(format)
        : kind === 'roadmap'
          ? roadmapPath(format)
          : kind === 'ready'
            ? readyPath(format)
            : formatPath(format)
  return path + address
}

/**
 * An input view's form (D-535) — `#/formats/card_charge/input/Card%20charge`;
 * with no name, a new one being made, a draft until Save.
 */
export function inputPath(format: string, view: string | undefined): string {
  return `${formatPath(format)}/input${view === undefined ? '' : `/${encodeURIComponent(view)}`}`
}

/** The document's own dashboard (D-521): blocks from any format. */
export const DASHBOARD_PATH = '/dashboard'

/** A format's dashboard (D-521): the last tab of its strip. */
export function dashboardPath(name: string): string {
  return `${formatPath(name)}/dashboard`
}

/**
 * Where a view opened from a dashboard goes back to, from the route state
 * `{ from: 'dashboard', dashboard }` — a format's name, or empty for the document's.
 */
export function dashboardBack(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const held = state as { readonly from?: unknown; readonly dashboard?: unknown }
  if (held.from !== 'dashboard') return undefined
  return typeof held.dashboard === 'string' && held.dashboard !== '' ? dashboardPath(held.dashboard) : DASHBOARD_PATH
}

/** The state a dashboard hands what it opens: a format's name, or empty for the document's. */
export function dashboardState(dashboard: string | undefined): { readonly from: 'dashboard'; readonly dashboard: string } {
  return { from: 'dashboard', dashboard: dashboard ?? '' }
}

/**
 * Where a dashboard's row or card opens (D-521): its entry with the block's
 * saved-view address, so the list beside it holds that block's rows, and the
 * state its `← Dashboard` link reads.
 */
export function dashboardEntry(
  format: string,
  row: string,
  address: string,
  dashboard: string | undefined,
): { readonly to: string; readonly state: ReturnType<typeof dashboardState> } {
  return { to: entryPath(format, row) + address, state: dashboardState(dashboard) }
}

/**
 * What an entry was opened from, as its route state carries it; nothing means
 * the table. Every step between entries keeps it.
 */
export type EntryCame =
  | { readonly from: 'list' | 'board' }
  | { readonly from: 'dashboard'; readonly dashboard: string }
  | ReadLine

/**
 * A line a read refused, added by hand (D-540): the format's Add, opened with
 * what the line held, whose back link and Add both return to that read.
 * `read` is the format whose read it came from.
 */
export interface ReadLine {
  readonly from: 'read'
  readonly read: string
  readonly file: string
  readonly line: number
  readonly prefill: Readonly<Record<string, string>>
}

/** Where a refused line's Add by hand opens, and the state it carries. */
export function readLineEntry(format: string, line: Omit<ReadLine, 'from'>): { readonly to: string; readonly state: ReadLine } {
  return { to: entryPath(format, NEW_ENTRY), state: { from: 'read', ...line } }
}

/** The line a read gets back once its Add by hand wrote it. */
export function readLineAdded(state: unknown): { readonly file: string; readonly line: number } | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const added = (state as { readonly added?: unknown }).added
  if (typeof added !== 'object' || added === null) return undefined
  const { file, line } = added as { readonly file?: unknown; readonly line?: unknown }
  return typeof file === 'string' && typeof line === 'number' ? { file, line } : undefined
}

export function entryCame(state: unknown): EntryCame | undefined {
  const from = typeof state === 'object' && state !== null ? (state as { from?: unknown }).from : undefined
  if (from === 'list' || from === 'board') return { from }
  if (from === 'read') {
    const held = state as Partial<Record<keyof ReadLine, unknown>>
    const prefill = held.prefill
    if (typeof held.read !== 'string' || typeof held.file !== 'string' || typeof held.line !== 'number') return undefined
    const fields =
      typeof prefill === 'object' && prefill !== null
        ? Object.fromEntries(Object.entries(prefill).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
        : {}
    return { from: 'read', read: held.read, file: held.file, line: held.line, prefill: fields }
  }
  if (from !== 'dashboard') return undefined
  const dashboard = (state as { dashboard?: unknown }).dashboard
  return dashboardState(typeof dashboard === 'string' ? dashboard : undefined)
}

/**
 * Where an entry's back link goes and what it reads; no label means the
 * format's own title, back to the table.
 */
export function entryBack(
  came: EntryCame | undefined,
  name: string,
  address: string,
): { readonly path: string; readonly label: 'List' | 'Board' | 'Dashboard' | 'Read' | undefined } {
  if (came?.from === 'read') return { path: readPath(came.read), label: 'Read' }
  if (came?.from === 'dashboard') return { path: dashboardBack(came) ?? DASHBOARD_PATH, label: 'Dashboard' }
  if (came?.from === 'list') return { path: listPath(name) + address, label: 'List' }
  if (came?.from === 'board') return { path: boardPath(name) + address, label: 'Board' }
  return { path: tablePath(name, address), label: undefined }
}

/** The word an entry's route takes for a row not written yet. */
export const NEW_ENTRY = 'new'

/** Where files are read onto a format: its readers, tried on each. */
export function readPath(name: string): string {
  return `${formatPath(name)}/read`
}

/** The formats a pack brought, under the pack's own name. */
export interface PackFormats<T> {
  readonly pack: PackId
  readonly title: string
  readonly formats: readonly T[]
}

/** A person's own formats, and each pack's under its name. */
export interface FormatsByPack<T> {
  readonly own: readonly T[]
  readonly packs: readonly PackFormats<T>[]
}

/**
 * Whose each format is: a kept pack's when it declares that name (`packs` is
 * the kept ones), else the person's. Order is kept; an empty pack is left out.
 */
export function groupByPack<T>(
  formats: readonly T[],
  packs: readonly Pick<PackRail, 'id' | 'title' | 'formats'>[],
  nameOf: (format: T) => string,
): FormatsByPack<T> {
  const whose = (format: T): PackId | undefined => packs.find((pack) => pack.formats.includes(nameOf(format)))?.id
  return {
    own: formats.filter((format) => whose(format) === undefined),
    packs: packs
      .map((pack) => ({
        pack: pack.id,
        title: pack.title,
        formats: formats.filter((format) => whose(format) === pack.id),
      }))
      .filter((group) => group.formats.length > 0),
  }
}

/**
 * `Formats`' children: the person's own first, so they are found without
 * reading past a ledger's twenty, then each pack's under its name.
 */
function formatChildren(formats: readonly FormatPlace[], packs: readonly PackRail[]): readonly NavChild[] {
  const grouped = groupByPack(formats, packs, (format) => format.name)
  const child = (format: FormatPlace): NavChild => ({ to: formatPath(format.name), label: format.title, format: format.name })
  return [
    ...grouped.own.map(child),
    ...grouped.packs.flatMap((group) =>
      group.formats.map((format) => ({ ...child(format), pack: group.pack, group: group.title })),
    ),
  ]
}

/** A view a pack declares that is a place of its own: one per format at most. */
export type PackViewKind = 'roadmap' | 'board' | 'ready'

/**
 * A pack the document keeps, as the rail needs it: the section is drawn from
 * its views and formats, so no rail code names a pack. An argument, because
 * this file reads no document.
 */
export interface PackRail {
  readonly id: PackId
  readonly title: string
  /** In rail order; each names a format the pack declares. */
  readonly views: readonly { readonly kind: PackViewKind; readonly format: string }[]
  /** These leave `Formats` for the pack's section. */
  readonly formats: readonly string[]
}

const VIEW_PATH: Record<PackViewKind, (name: string) => string> = {
  roadmap: roadmapPath,
  board: boardPath,
  ready: readyPath,
}

const VIEW_LABEL: Record<PackViewKind, string> = { roadmap: 'Roadmap', board: 'Board', ready: 'Ready to start' }

/**
 * A pack's section: its views, then its formats. A view drawn once is named by
 * its kind (*Roadmap*); one drawn on several formats takes the format's title
 * too (*Unit board*). Only declared formats are drawn; an empty section is none.
 */
export function packSection(pack: PackRail, formats: readonly FormatPlace[]): NavSection | undefined {
  const title = new Map(formats.map((each) => [each.name, each.title] as const))
  const views = pack.views.filter((view) => title.has(view.format))
  const several = (kind: PackViewKind): boolean => views.filter((each) => each.kind === kind).length > 1
  const children: NavChild[] = [
    ...views.map((view) => ({
      to: VIEW_PATH[view.kind](view.format),
      label: several(view.kind)
        ? `${title.get(view.format) ?? view.format} ${VIEW_LABEL[view.kind].toLowerCase()}`
        : VIEW_LABEL[view.kind],
      pack: pack.id,
    })),
    ...formats
      .filter((each) => pack.formats.includes(each.name))
      .map((each) => ({ to: formatPath(each.name), label: each.title, pack: pack.id, format: each.name })),
  ]
  const [first] = children
  if (first === undefined) return undefined
  return { to: first.to, label: pack.title, glyph: 'pack', pack: pack.id, children }
}

/**
 * Which rail section a path is in: a pack's drawn section when one of its
 * places holds the path — `/formats/unit/board` is the development pack's, not
 * `Formats`' — and otherwise the hand-drawn one `sectionFor` finds.
 */
export function railSectionFor(rail: readonly NavSection[], pathname: string): NavSection | undefined {
  const drawn = rail.find(
    (section) =>
      section.glyph === 'pack' && (section.children ?? []).some((child) => childIsActive(child, pathname)),
  )
  return drawn ?? sectionFor(pathname)
}

/**
 * The rail, with the packs the document does not keep left out (D-227) — what
 * the sidebar and palette offer. `sectionFor`, `tabsFor` and `activeTab` read
 * the full `NAVIGATION` on purpose: a hidden place is not removed, so a
 * bookmarked `#/wealth/funds/3` still lands with its section and tab strip.
 * Children are filtered too, since Settings holds both engine and pack places.
 *
 * `formats` is the part the document decides: each declared format is a child
 * of `Formats`, the person's own first, each kept pack's under its name
 * (D-422), and a pack that declares views takes its own into its section. It
 * is fetched once, in `ui/formats/places.ts`, for both surfaces that draw a rail.
 */
export function railSections(
  showing: Readonly<Record<PackId, boolean>>,
  formats: readonly FormatPlace[] = [],
  packs: readonly PackRail[] = [],
): readonly NavSection[] {
  const shown = (pack: PackId | undefined): boolean => pack === undefined || showing[pack] === true
  // A kept pack's section sits just before `Formats` and its formats move into
  // it: one format, one place. A pack with no views (the ledger) keeps its
  // formats in `Formats`, under its name.
  const kept = packs.filter((pack) => shown(pack.id))
  const drawn = kept.filter((pack) => pack.views.length > 0).flatMap((pack) => packSection(pack, formats) ?? [])
  const claimed = new Set(drawn.flatMap((section) => (section.children ?? []).map((child) => child.to)))
  const unclaimed = formats.filter((each) => !claimed.has(formatPath(each.name)))
  const grouped = kept.filter((pack) => pack.views.length === 0)
  // The agenda is a place only while something is on it to be.
  const dated = formats.some((each) => each.dated === true)
  return NAVIGATION.filter((section) => shown(section.pack) && (section.to !== AGENDA_PATH || dated)).flatMap((section) => {
    const before = section.to === FORMATS_PATH ? drawn : []
    const declared = section.to === FORMATS_PATH ? formatChildren(unclaimed, grouped) : undefined
    const children =
      declared ??
      section.children?.filter((child) => shown(child.pack) && (child.anyOf === undefined || child.anyOf.some((pack) => showing[pack] === true)))
    if (children === undefined) return [...before, section]
    // The key is dropped when it empties: an empty `children` draws an
    // expander with nothing under it, and `exactOptionalPropertyTypes` is on.
    const { children: _dropped, ...rest } = section
    return [...before, children.length === 0 ? rest : { ...rest, children }]
  })
}

/**
 * Which section a path is in, by longest matching prefix — for any path, since
 * the sidebar expands where you are, not what you clicked. Home's tabs are
 * matched by name: every path has `/` as a prefix.
 */
export function sectionFor(pathname: string): NavSection | undefined {
  let best: NavSection | undefined
  for (const section of NAVIGATION) {
    if (section.to === '/') {
      if (pathname === '/' || ownsByTab(section, pathname)) best = section
      continue
    }
    if (pathname === section.to || pathname.startsWith(`${section.to}/`)) {
      if (best === undefined || section.to.length > best.to.length) best = section
    }
  }
  return best
}

function ownsByTab(section: NavSection, pathname: string): boolean {
  return (section.tabs ?? []).some(
    (tab) => (tab.to !== '/' && startsAt(pathname, tab.to)) || alsoHits(tab, pathname),
  )
}

function alsoHits(tab: NavTab, pathname: string): boolean {
  return (tab.also ?? []).some((path) => startsAt(pathname, path))
}

function tabHits(tab: NavTab, pathname: string): boolean {
  return (tab.to === '/' ? pathname === '/' : startsAt(pathname, tab.to)) || alsoHits(tab, pathname)
}

/** `/wealth/funds/3` is inside `/wealth/funds`; `/wealth/fundsy` is not. */
function startsAt(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * The tab strip a path belongs to, or nothing — one list for the strip, the
 * sidebar's active child and the palette, so they cannot drift.
 */
export function tabsFor(pathname: string): readonly NavTab[] | undefined {
  for (const section of NAVIGATION) {
    if (matchesTabs(section.tabs, pathname)) return section.tabs
    for (const child of section.children ?? []) {
      if (matchesTabs(child.tabs, pathname)) return child.tabs
    }
  }
  return undefined
}

function matchesTabs(tabs: readonly NavTab[] | undefined, pathname: string): boolean {
  if (tabs === undefined) return false
  return tabs.some((tab) => tabHits(tab, pathname))
}

/** Which tab of a strip a path is on — the deepest match, so a detail counts. */
export function activeTab(
  tabs: readonly NavTab[],
  pathname: string,
): NavTab | undefined {
  let best: NavTab | undefined
  for (const tab of tabs) {
    if (tabHits(tab, pathname) && (best === undefined || tab.to.length > best.to.length)) best = tab
  }
  return best
}

export function childIsActive(child: NavChild, pathname: string): boolean {
  if (child.end === true) {
    return pathname === child.to || (child.also ?? []).some((path) => startsAt(pathname, path))
  }
  if (startsAt(pathname, child.to)) return true
  if ((child.also ?? []).some((path) => startsAt(pathname, path))) return true
  return (child.tabs ?? []).some((tab) => startsAt(pathname, tab.to))
}

/**
 * Whose place a path is — a pack's, or the engine's when `undefined`. A child
 * overrides its section: `#/settings` is the engine's, `#/settings/accounts`
 * the ledger's.
 */
export function packOf(pathname: string): PackId | undefined {
  const section = sectionFor(pathname)
  if (section === undefined) return undefined
  const child = (section.children ?? []).find((each) => startsAt(pathname, each.to))
  return child?.pack ?? section.pack
}

/**
 * What a ledger document holds, as the rail needs it (D-582); `railRepository.ts`
 * asks the document.
 */
export interface Holds {
  readonly severalMonths: boolean
  readonly paycheck: boolean
  readonly plan: boolean
  readonly wealth: boolean
  readonly dashboard: boolean
}

/** Home's Year, which a document of one month holds back. */
export const YEAR_PATH = '/year'

/**
 * The places a ledger document holds back until it has something for them
 * (D-582); each comes back with the first row it would show. In a ledger-only
 * document Formats and Connections wait for a format of the person's own, and
 * Agenda for a dated one. Held back is hidden, not removed: every route opens
 * and the palette lists every place.
 */
export function heldPlaces(
  holds: Holds,
  { ledgerOnly, own, ownDated }: { readonly ledgerOnly: boolean; readonly own: boolean; readonly ownDated: boolean },
): ReadonlySet<string> {
  const held = new Set<string>()
  if (!holds.severalMonths) held.add(YEAR_PATH)
  if (!holds.paycheck) held.add('/paychecks')
  if (!holds.plan) held.add('/plan')
  if (!holds.wealth) held.add('/wealth')
  if (!holds.dashboard) held.add(DASHBOARD_PATH)
  if (ledgerOnly && !own) {
    held.add(FORMATS_PATH)
    held.add(CONNECTIONS_PATH)
  }
  if (ledgerOnly && !ownDated) held.add(AGENDA_PATH)
  return held
}

/**
 * The rail with the held places left out, except the one you are standing on.
 * A section's own views are held the same way (Home's Year).
 */
export function holdBack(
  sections: readonly NavSection[],
  held: ReadonlySet<string>,
  pathname: string,
): readonly NavSection[] {
  if (held.size === 0) return sections
  const here = sectionFor(pathname)
  return sections.flatMap((section) => {
    if (held.has(section.to) && here?.to !== section.to) return []
    if (section.tabs === undefined) return [section]
    const tabs = holdTabs(section.tabs, held, pathname)
    return [tabs.length === section.tabs.length ? section : { ...section, tabs }]
  })
}

/** A strip's views, the held ones left out unless you are on one. */
export function holdTabs(tabs: readonly NavTab[], held: ReadonlySet<string>, pathname: string): readonly NavTab[] {
  return tabs.filter((tab) => !held.has(tab.to) || tabHits(tab, pathname))
}

/** What a place is called in the language now (D-584); `t` is `useT()`'s. */
export function placeName(
  place: { readonly label: string; readonly word?: MessageKey | undefined },
  t: (key: MessageKey) => string,
): string {
  return place.word === undefined ? place.label : t(place.word)
}
