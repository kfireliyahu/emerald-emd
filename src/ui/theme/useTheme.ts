import { readPreference, writePreference } from '@/data/runtime/preference.ts'
import { createStore } from '@/state/store.ts'

/**
 * The light/dark preference, and how it reaches the DOM. `system` follows the
 * OS and is the default; `light` and `dark` are overrides that persist. A plain
 * store rather than Zustand, because the theme is applied before React mounts
 * (`initTheme`, from `main.tsx`) to avoid a flash of the wrong palette.
 */

export type ThemePreference = 'light' | 'dark' | 'system'
type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'fc-theme'

function storedTheme(): ThemePreference {
  const stored = readPreference(STORAGE_KEY)
  // Nothing stored, or nowhere to store it: system it is.
  return stored === 'light' || stored === 'dark' ? stored : 'system'
}

function systemPrefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

function resolve(preference: ThemePreference): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark() ? 'dark' : 'light'
  return preference
}

/**
 * Put the resolved theme on the root element, where the CSS variable overrides
 * key off it. The single place the DOM is touched.
 */
function apply(preference: ThemePreference): void {
  document.documentElement.dataset.theme = resolve(preference)
}

interface ThemeState {
  readonly preference: ThemePreference
  readonly resolved: ResolvedTheme
}

/**
 * The preference and what it resolves to, set together — so a change of the
 * machine's own theme while `system` is chosen is a new state like any other.
 * The same state is not a new one, which keeps `useSyncExternalStore` from
 * looping on a fresh object.
 */
const theme = createStore<ThemeState>(
  { preference: 'system', resolved: 'light' },
  (a, b) => a.preference === b.preference && a.resolved === b.resolved,
)

function choose(preference: ThemePreference): void {
  apply(preference)
  theme.set({ preference, resolved: resolve(preference) })
}

/**
 * Run once, from `main.tsx` before the first render, so the first paint has the
 * right palette. Also listens for the OS preference, so `system` tracks it, and
 * for `storage`, so a choice made in another document of this origin (a tour
 * frame's page, a second window) reaches this one; a `storage` event never fires
 * in the document that wrote it, so this cannot loop.
 */
export function initTheme(): void {
  choose(storedTheme())

  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (theme.get().preference === 'system') choose('system')
    })
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (event) => {
      // `key` is null when the whole store was cleared: back to the default.
      if (event.key === STORAGE_KEY || event.key === null) choose(storedTheme())
    })
  }
}

/** The preference and what it resolves to, now — for a page that is not React. */
export function currentTheme(): ThemeState {
  return theme.get()
}

/** Called whenever the preference or what it resolves to changes; returns the unsubscribe. */
export function onThemeChange(listener: () => void): () => void {
  return theme.subscribe(listener)
}

export function setThemePreference(next: ThemePreference): void {
  writePreference(STORAGE_KEY, next)
  choose(next)
}

export function useTheme(): ThemeState {
  return theme.use()
}
