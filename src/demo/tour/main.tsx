import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/ui/theme/tokens.css'
import { initTheme } from '@/ui/theme/useTheme.ts'
import { Frame } from './Frame.tsx'
import type { TourCheck } from './player.ts'
import { loadTours } from './rows.ts'
import { errorText } from '@/core/errorText.ts'

/**
 * **The frame's entry** (`dist-demo/tour.html`, the page an embed points at).
 * The tours are rows of `tours.emd`, read first so a caption is up while the
 * app page still opens its document. `?tour=` names one, `?autoplay=1` plays it
 * while seen (D-496), else the first frame is held (D-418). `?check` is
 * `scripts/check-tours.mjs`'s: one fast-forward play, published as
 * `window.emeraldTourCheck`.
 */

declare global {
  interface Window {
    emeraldTourCheck?: { readonly tour: string; readonly tours: readonly string[]; readonly result: TourCheck }
  }
}

initTheme()
requestAnimationFrame(() => document.documentElement.classList.add('theme-ready'))

const element = document.getElementById('frame')
if (!element) throw new Error('#frame not found')
const root = createRoot(element)
const asked = new URLSearchParams(window.location.search)
/** `?autoplay=1`, or `?autoplay` alone; `0` and `false` are the same as leaving it out. */
const autoplay = ['', '1', 'true'].includes(asked.get('autoplay') ?? 'no')

try {
  const tours = await loadTours('./')
  const tour = tours.find((each) => each.name === asked.get('tour')) ?? tours[0]
  if (tour === undefined) throw new Error('tours.emd holds no tour.')
  const names = tours.map((each) => each.name)
  const check = asked.has('check')
    ? (result: TourCheck) => {
        window.emeraldTourCheck = { tour: tour.name, tours: names, result }
      }
    : undefined
  root.render(
    <StrictMode>
      <Frame
        tour={tour}
        appUrl={`./app.html?document=${tour.document}`}
        autoplay={autoplay}
        {...(check === undefined ? {} : { check })}
      />
    </StrictMode>,
  )
} catch (error) {
  const said = `The tour could not be read. ${errorText(error)}`
  console.error(said, error)
  if (asked.has('check')) {
    window.emeraldTourCheck = { tour: '', tours: [], result: { ok: false, step: undefined, said, ms: 0 } }
  }
  root.render(<p className="tour-unread">{said}</p>)
}
