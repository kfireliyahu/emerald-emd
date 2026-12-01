/**
 * **Windows' download and Install and restart** (D-503): electron-updater, held to `Downloader`.
 * - **Never checks on its own**: it reads the `latest.yml` of the version `updates.ts` found;
 *   one naming another version is refused. Downloads only when asked, never installs on quit.
 * - **The checksum is the guarantee**: the installers are unsigned, so the signature check is
 *   skipped and the repository's own release is the guard.
 * - **No differential download**, and **nothing identifying sent**: no staging id, a fixed user agent.
 */

import { CancellationToken, NsisUpdater } from 'electron-updater'
import type { AppAdapter } from 'electron-updater/out/AppAdapter'
import { Lazy } from 'lazy-val'

import type { Downloader } from './updates.ts'
import { releaseFeed, RELEASE_DOWNLOADS } from './updates.ts'

/** The session electron-updater asks from, by its own name — `main.ts` guards it. */
export const UPDATER_PARTITION = 'electron-updater'

/**
 * electron-updater without its staging id: it is for rolling a release out to a share of installs,
 * which this app never does, and making one writes an id to the app's folder that is then sent with
 * every request.
 */
export class QuietNsisUpdater extends NsisUpdater {
  protected override readonly stagingUserIdPromise = new Lazy(() => Promise.resolve(''))

  constructor(app?: AppAdapter) {
    super(null, app)
  }
}

interface WindowsDownloaderOptions {
  /** `app.getVersion()`, for the one header that names anything. */
  readonly version: string
  /** `RELEASE_DOWNLOADS`, or a local feed an unpackaged shell verifies against. */
  readonly base?: string
}

/**
 * The `Downloader` over an updater. Construct the updater (`QuietNsisUpdater`) where the app is, and
 * hand it here; the tests hand one whose requests reach a local feed.
 */
export function createWindowsDownloader(updater: NsisUpdater, options: WindowsDownloaderOptions): Downloader {
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.autoRunAppAfterInstall = true
  updater.allowDowngrade = false
  updater.allowPrerelease = false
  updater.disableDifferentialDownload = true
  updater.disableWebInstaller = true
  updater.requestHeaders = { 'User-Agent': `Emerald/${options.version}` }
  updater.logger = { info: () => undefined, warn: (message: unknown) => console.warn(`[emerald] updater: ${String(message)}`), error: (message: unknown) => console.warn(`[emerald] updater: ${String(message)}`) }

  const base = options.base ?? RELEASE_DOWNLOADS
  let cancellation: CancellationToken | undefined

  return {
    async download(version) {
      updater.setFeedURL({ provider: 'generic', url: releaseFeed(version, base) })
      const found = await updater.checkForUpdates()
      if (found === null) throw new Error('This copy of Emerald cannot update itself.')
      if (found.updateInfo.version !== version) {
        throw new Error(`The release for ${version} describes ${found.updateInfo.version}.`)
      }
      if (found.isUpdateAvailable !== true) throw new Error(`${version} is not newer than this copy.`)
      cancellation = new CancellationToken()
      try {
        await updater.downloadUpdate(cancellation)
      } finally {
        cancellation = undefined
      }
    },
    cancel() {
      cancellation?.cancel()
    },
    install() {
      updater.quitAndInstall(true, true)
    },
  }
}
