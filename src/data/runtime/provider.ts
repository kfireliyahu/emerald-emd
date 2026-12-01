/**
 * The chosen model provider: where it is kept, and how the page asks what is installed. Not in
 * the document — a `.emd` travels to machines without that software, and a provider is a fact
 * about this machine (D-115). So `localStorage`, beside the theme (D-130). The bridge call is
 * one line: the socket and loopback guard live in the main process (D-134).
 */

import type { Provider, RuntimeProbe } from '../../../electron/bridge.ts'
import { shellBridge } from '@/data/storage/desktop.ts'

import { readPreference, writePreference } from './preference.ts'

const STORAGE_KEY = 'fc-provider'

/**
 * Feature detection, the same shape as `isDesktopShell` and for the same reason
 * (D-021): the app picks at runtime, so a shell too old to serve this falls
 * back to "not supported" instead of crashing on a missing method.
 */
export function isProviderSupported(): boolean {
  return shellBridge()?.runtimes !== undefined
}

/**
 * Look for the runtimes on this machine.
 *
 * **Called only from a person's click.** Off by default is kept by there being
 * no other caller — a probe is a socket, and a socket opened on a schedule is
 * one nobody chose to open (D-134).
 */
export async function detectRuntimes(): Promise<readonly RuntimeProbe[]> {
  const runtimes = shellBridge()?.runtimes
  if (runtimes === undefined) return []
  return runtimes.detect()
}

/**
 * The stored choice, or nothing.
 *
 * Validated field by field rather than trusted: this is `localStorage`, which
 * survives an app that has been upgraded, downgraded, and had its keys edited by
 * whoever opened DevTools. A stored value that is not a provider is treated as
 * no choice at all, which lands on `off` — the safe default and the resting
 * state anyway.
 */
export function readChosenProvider(): Provider | undefined {
  const raw = readPreference(STORAGE_KEY)
  // Nothing stored, or no storage: no choice, which means off.
  if (raw === undefined) return undefined

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const { runtime, origin, model } = parsed
    if (runtime !== 'ollama' && runtime !== 'lmstudio') return undefined
    if (typeof origin !== 'string' || origin === '') return undefined
    if (typeof model !== 'string' || model === '') return undefined
    return { runtime, origin, model }
  } catch {
    return undefined
  }
}

/** Write the choice, or clear it — turning the feature back off. */
export function writeChosenProvider(provider: Provider | undefined): void {
  writePreference(STORAGE_KEY, provider === undefined ? undefined : JSON.stringify(provider))
}
