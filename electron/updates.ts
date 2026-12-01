/**
 * **Updates, if you turn them on** (D-502): off by default; on, a check at start and daily.
 * Check for Updates Now works with it off and is consent for that one check. The only request
 * is `RELEASES_LATEST` — one answer for both platforms from one host. macOS only says so;
 * **Windows with the setting on** downloads (`windowsUpdater.ts`), checks the published sha512,
 * and installs only on Install and restart. Pure apart from the clock and what is handed in.
 */

import type { UpdateState, UpdateNotice } from './bridge.ts'
import { SOURCE_URL } from './about.ts'
import { errorText } from '../src/core/errorText.ts'

/** `https://github.com/owner/name` → `owner/name`. */
function repositorySlug(source: string): string {
  const { hostname, pathname } = new URL(source)
  const parts = pathname.split('/').filter((part) => part !== '')
  if (hostname !== 'github.com' || parts.length !== 2) {
    throw new Error(`The source is not a GitHub repository: ${source}`)
  }
  return parts.join('/')
}

/** The one address a check asks, and the only one `network.ts` lets the update session reach. */
export const RELEASES_LATEST = `https://api.github.com/repos/${repositorySlug(SOURCE_URL)}/releases/latest`

/** What Download opens in the person's browser: a constant, never an address the answer named. */
export const RELEASES_PAGE = `${SOURCE_URL}/releases/latest`

/**
 * `<this>v<version>/latest.yml` and the installer it names, at the version the check read —
 * never `releases/latest/download/`, which could be a newer release by the time it is asked.
 */
export const RELEASE_DOWNLOADS = `${SOURCE_URL}/releases/download/`

/** The Windows installer's one name, every release (electron-builder.yml). */
export const WINDOWS_INSTALLER = 'Emerald-Setup.exe'

/** The folder electron-updater reads `latest.yml` from, for one version. */
export function releaseFeed(version: string, base: string = RELEASE_DOWNLOADS): string {
  return `${base}v${version}/`
}

/** A day, and how often the schedule asks whether one has passed — so a laptop that slept still checks. */
export const DAY_MS = 24 * 60 * 60 * 1000
export const TICK_MS = 60 * 60 * 1000

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/

/** `v0.1.3` or `0.1.3` → `[0, 1, 3]`; anything else is not a version this app ever publishes. */
function parts(version: string): readonly [number, number, number] | undefined {
  const match = VERSION.exec(version.trim())
  if (match === null) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** Whether `candidate` is a later release than `current`. An unreadable one never is. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parts(candidate)
  const b = parts(current)
  if (a === undefined || b === undefined) return false
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index]! > b[index]!
  }
  return false
}

/** The answer's `tag_name` without the `v`; nothing else from it reaches the window or the browser. */
export function latestVersionFrom(answer: unknown): string {
  const tag = typeof answer === 'object' && answer !== null ? (answer as { tag_name?: unknown }).tag_name : undefined
  const version = typeof tag === 'string' ? parts(tag) : undefined
  if (version === undefined) throw new Error('GitHub answered with no version this app can read.')
  return version.join('.')
}

/** The setting in `settings.json`. Anything but `true` is off: a missing, hand-edited or older file. */
export function automaticFrom(text: string | undefined): boolean {
  if (text === undefined) return false
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && (parsed as { automaticUpdates?: unknown }).automaticUpdates === true
  } catch {
    return false
  }
}

export function settingsText(automatic: boolean): string {
  return `${JSON.stringify({ automaticUpdates: automatic }, null, 2)}\n`
}

/** The document to reopen after Install and restart; anything unreadable is nothing to reopen. */
export function reopenText(path: string): string {
  return `${JSON.stringify({ reopen: path })}\n`
}

export function reopenFrom(text: string | undefined): string | undefined {
  if (text === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    const path = typeof parsed === 'object' && parsed !== null ? (parsed as { reopen?: unknown }).reopen : undefined
    return typeof path === 'string' && path !== '' ? path : undefined
  } catch {
    return undefined
  }
}

/** What a failed download says. A checksum that did not match is said plainly, not as two hashes. */
export function downloadFailure(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  const message = errorText(error)
  if (code === 'ERR_CHECKSUM_MISMATCH' || /checksum mismatch/i.test(message)) {
    return 'The download did not match the checksum published with it, so it was not kept.'
  }
  return message
}

/** **Windows' half** (`windowsUpdater.ts`), as the schedule sees it. Present only on Windows, packaged. */
export interface Downloader {
  /**
   * Fetch `version`'s installer and check it against the sha512 in that release's `latest.yml`.
   * Rejects on anything else: another version named, a mismatch, a refusal.
   */
  download(version: string): Promise<void>
  /** Stop a download in flight: the setting was turned off. */
  cancel(): void
  /** Run the downloaded installer, per-user and silent, and start Emerald again after it. */
  install(): void
}

export interface UpdatesDeps {
  /** `app.getVersion()`. */
  readonly version: string
  readonly automatic: boolean
  /** Ask `RELEASES_LATEST` and hand back the parsed answer. Called only while the gate is open. */
  fetchLatest(): Promise<unknown>
  /** Keep the setting. A failure is the caller's to note; the setting still changes for this run. */
  saveAutomatic(on: boolean): Promise<void>
  /** Every change, for the window. */
  publish(state: UpdateState): void
  now(): number
  /** Windows, packaged. Absent, a newer version is only ever said. */
  readonly downloader?: Downloader | undefined
}

export interface Updates {
  state(): UpdateState
  /** Whether the update session may reach `RELEASES_LATEST` right now. */
  gateOpen(): boolean
  setAutomatic(on: boolean): Promise<UpdateState>
  /** Help › Check for Updates Now: works with the setting off, and always answers in the notice. */
  checkNow(): Promise<UpdateState>
  /** At start, and every `TICK_MS` after: checks only when on and a day has passed. */
  tick(): Promise<void>
  /** Later, or Dismiss: the notice goes until the next start or the next day's check. */
  later(): UpdateState
  /** The version whose installer is downloading now, if one is: the download's gate (`network.ts`). */
  downloading(): string | undefined
  /** The version downloaded, checked and waiting for Install and restart, if one is. */
  ready(): string | undefined
  /** Install and restart, once the window has closed: false, and nothing run, unless one is ready. */
  install(): boolean
}

export function createUpdates(deps: UpdatesDeps): Updates {
  let automatic = deps.automatic
  let notice: UpdateNotice | undefined
  let checking = false
  /** When the last scheduled or pressed check finished; `undefined` at start, so the first tick checks. */
  let lastChecked: number | undefined
  /** The download in flight, by version; cleared when it ends or is cancelled. */
  let fetching: string | undefined
  /** Downloaded and checked, waiting for the person. */
  let ready: string | undefined
  const downloader = deps.downloader

  const state = (): UpdateState => ({ automatic, version: deps.version, downloads: downloader !== undefined, notice })

  function show(next: UpdateNotice | undefined): UpdateState {
    notice = next
    const current = state()
    deps.publish(current)
    return current
  }

  /**
   * One check. `pressed` hears back whatever the answer, a failure included. A scheduled check
   * speaks only of something newer and fails silently; the next day's tries again.
   */
  async function check(pressed: boolean): Promise<UpdateState> {
    if (checking) return state()
    checking = true
    if (pressed) show({ kind: 'checking' })
    try {
      const latest = latestVersionFrom(await deps.fetchLatest())
      lastChecked = deps.now()
      if (isNewer(latest, deps.version)) return offer(latest, pressed)
      return pressed ? show({ kind: 'latest', version: deps.version }) : state()
    } catch (error) {
      lastChecked = deps.now()
      const reason = errorText(error)
      return pressed ? show({ kind: 'failed', reason }) : state()
    } finally {
      checking = false
    }
  }

  /**
   * A newer version. Said at once where nothing downloads, or with the setting off; otherwise said
   * when it is ready — or, after a press, that it is on its way. One download at a time.
   */
  function offer(latest: string, pressed: boolean): UpdateState {
    if (downloader === undefined || !automatic) return show({ kind: 'available', version: latest })
    if (ready === latest) return show({ kind: 'ready', version: latest })
    if (fetching !== latest) void fetch(downloader, latest)
    return pressed ? show({ kind: 'downloading', version: latest }) : state()
  }

  /**
   * The background download. A failure is never silent — there *is* a newer version — and falls
   * back to macOS's notice, with the reason. One cancelled or overtaken says nothing.
   */
  async function fetch(using: Downloader, latest: string): Promise<void> {
    fetching = latest
    ready = undefined
    try {
      await using.download(latest)
      if (fetching !== latest) return
      ready = latest
      show({ kind: 'ready', version: latest })
    } catch (error) {
      if (fetching !== latest) return
      show({ kind: 'available', version: latest, unfetched: downloadFailure(error) })
    } finally {
      if (fetching === latest) fetching = undefined
    }
  }

  async function tick(): Promise<void> {
    if (!automatic) return
    if (lastChecked !== undefined && deps.now() - lastChecked < DAY_MS) return
    await check(false)
  }

  return {
    state,
    // Open only while a check asks, and one asks only on the setting or a press.
    gateOpen: () => checking,
    async setAutomatic(on) {
      automatic = on
      await deps.saveAutomatic(on)
      // On checks now, not tomorrow. Off stops a download in flight; one already made stays installable.
      if (on) {
        lastChecked = undefined
        void tick()
      } else if (fetching !== undefined) {
        const version = fetching
        fetching = undefined
        downloader?.cancel()
        if (notice?.kind === 'downloading') return show({ kind: 'available', version })
      }
      return show(notice)
    },
    checkNow: () => check(true),
    tick,
    later: () => show(undefined),
    downloading: () => fetching,
    ready: () => ready,
    install() {
      if (ready === undefined || downloader === undefined) return false
      downloader.install()
      return true
    },
  }
}
