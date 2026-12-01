/**
 * **The poster** (D-418): the custom tour at the end of its first and last scenes, 1600 x 1000,
 * light and dark, drawn from the built demo so it is the frame as it is. Committed into
 * `fixtures/synthetic/demo/` so a site embedding the tour needs no build; run it again when the
 * frame, the captions or those scenes change. A frame is taken while its scene's caption is held;
 * if the scene has moved on, nothing is written and the script fails. Served on loopback to an
 * offscreen window with its own profile and a session per picture, so no theme or speed leaks
 * between them. `.cjs`: the main process hangs on `app.whenReady()` for an ES module entry.
 *
 *   npm run build:demo && npm run demo:poster
 */

const { app, BrowserWindow, nativeTheme } = require('electron')
const { mkdtempSync, statSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')

const { listen, serveFolder } = require('./lib/shots.cjs')

const REPO = path.join(__dirname, '..')
const FOLDER = path.join(REPO, 'dist-demo')
const OUT = path.join(REPO, 'fixtures', 'synthetic', 'demo')
const TOUR = process.env.POSTER_TOUR ?? 'custom'
const WIDTH = 1600
const HEIGHT = 1000

/** Which scene, counted from 1 as the strip counts; 0 is the tour's last. */
const SHOTS = [
  { file: 'poster.png', scene: 1, scheme: 'light' },
  { file: 'poster-dark.png', scene: 1, scheme: 'dark' },
  { file: 'poster-claim.png', scene: 0, scheme: 'light' },
  { file: 'poster-claim-dark.png', scene: 0, scheme: 'dark' },
]

app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'emerald-poster-')))

/** The caption on screen, as the strip shows it. */
const CAPTION = `document.querySelector('.tour-say .tour-fade > span:not(.reserve)')?.textContent ?? ''`

/** The scene on screen, counted from 1 as the strip counts it. */
const SCENE = `([...document.querySelectorAll('.tour-dot')].findIndex((dot) => dot.classList.contains('now')) + 1)`

/**
 * Notes every scene the outline is drawn in, from the moment the page loads —
 * so a scene's own outline is told from the one the scene before left behind.
 */
const WATCH = `(async () => {
  window.__drawn = []
  let look = null
  for (const until = Date.now() + 30000; look === null; ) {
    look = document.querySelector('.tour-look')
    if (look !== null) break
    if (Date.now() > until) throw new Error('the frame never drew: ' + document.body.innerText.slice(0, 200))
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  new MutationObserver(() => {
    if (look.classList.contains('drawn') && !look.classList.contains('gone')) window.__drawn.push(${SCENE})
  }).observe(look, { attributes: true, attributeFilter: ['class'] })
})()`

/**
 * Settles at the end of a scene: its outline drawn whole, the fonts in, two
 * paints after. Answers the caption and the scene then, so the caller can tell
 * the scene did not move on.
 */
const END_OF_SCENE = (scene) => `(async () => {
  const want = ${String(scene)} || document.querySelectorAll('.tour-dot').length
  const until = Date.now() + 180000
  for (;;) {
    const look = document.querySelector('.tour-look.drawn:not(.gone)')
    if (look !== null && ${SCENE} === want && window.__drawn.includes(want)) {
      await Promise.all(look.querySelector('rect').getAnimations().map((animation) => animation.finished))
      break
    }
    if (Date.now() > until) throw new Error('scene ' + want + ' never outlined its box: ' + (document.querySelector('.tour-frame')?.dataset.mode ?? document.body.innerText.slice(0, 200)))
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await document.fonts.ready
  await document.querySelector('iframe.tour-app').contentWindow.document.fonts.ready
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  return [${CAPTION}, want]
})()`

/** Whether the scene is still on screen: its caption, and its outline held. */
const STILL = `[${CAPTION}, document.querySelector('.tour-look.drawn:not(.gone)') !== null]`

app.whenReady().then(async () => {
  let code = 0
  // A hang anywhere is a failure, never a wait: four tours play well inside this.
  setTimeout(() => {
    console.error('Gave up after 8 minutes; nothing more written.')
    app.exit(1)
  }, 8 * 60 * 1000).unref()
  const server = serveFolder(FOLDER)
  try {
    if (!statSync(path.join(FOLDER, 'tour.html'), { throwIfNoEntry: false })?.isFile()) {
      throw new Error('No dist-demo/tour.html — run npm run build:demo first.')
    }
    const port = await listen(server)
    for (const shot of SHOTS) {
      nativeTheme.themeSource = shot.scheme
      const window = new BrowserWindow({
        show: false,
        width: WIDTH,
        height: HEIGHT,
        useContentSize: true,
        webPreferences: { backgroundThrottling: false, offscreen: true, partition: `poster-${shot.file}` },
      })
      window.webContents.on('console-message', (event) => {
        if (event.level === 'error') console.error(`  [page] ${event.message}`)
      })
      await window.loadURL(`http://127.0.0.1:${String(port)}/tour.html?tour=${encodeURIComponent(TOUR)}&autoplay=1`)
      await window.webContents.executeJavaScript(WATCH)
      const [caption, scene] = await window.webContents.executeJavaScript(END_OF_SCENE(shot.scene))
      let image = await window.webContents.capturePage()
      const [now, held] = await window.webContents.executeJavaScript(STILL)
      if (now !== caption || !held) throw new Error(`Scene ${String(scene)} ended before the capture (now "${now.trim()}"); ${shot.file} not written.`)
      const size = image.getSize()
      if (size.width !== WIDTH || size.height !== HEIGHT) image = image.resize({ width: WIDTH, height: HEIGHT, quality: 'best' })
      const out = path.join(OUT, shot.file)
      await writeFile(out, image.toPNG())
      console.log(`${path.relative(REPO, out)}: ${String(WIDTH)}x${String(HEIGHT)}, ${shot.scheme}, the ${TOUR} tour at the end of scene ${String(scene)}, under "${caption.trim()}"`)
      window.destroy()
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    code = 1
  }
  server.close()
  app.exit(code)
})

app.on('window-all-closed', () => {
  // Each window is destroyed by hand; the app exits once the posters are written.
})
