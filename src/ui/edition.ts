/**
 * Which build this page is: the app, or the demo (D-413), which leaves out the
 * document's way in and out — New, Open…, Save, the recents, the crash snapshot,
 * the close guard — since a visitor has no file. A Vite mode, so the app's build
 * folds it to `false`; a function so a test can `vi.stubEnv('MODE', 'demo')`.
 */
export function isDemo(): boolean {
  return import.meta.env.MODE === 'demo'
}

/**
 * **Whether this build opens the specimen page** (D-611): `#/specimen`,
 * every component and every way of showing data in every state, light and dark
 * side by side. The dev server and the demo build open it; the desktop
 * release (`vite build`, mode `production`) never does, and since both halves
 * are constants there, the page's chunk is never emitted into `dist/`.
 */
export function specimenOpens(): boolean {
  return import.meta.env.DEV || import.meta.env.MODE === 'demo'
}
