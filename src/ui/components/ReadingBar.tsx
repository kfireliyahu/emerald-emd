import { useNavigate } from 'react-router-dom'

import { useT } from '@/i18n/current.ts'
import { Button } from '@/ui/components/Button.tsx'
import { Working } from '@/ui/components/Working.tsx'
import { clearRead, showRead, useDocumentRead } from '@/state/reading.ts'
import { useWindowTaken } from '@/ui/hooks/useFullWindow.ts'

/**
 * The document being read, at the foot of the window while you are elsewhere
 * (D-171): the way back, which is what allows leaving a read at all. Never while
 * the flow has the window (`taken`, D-163). It names the file, since whoever
 * left a read running has stopped watching it.
 */
export function ReadingBar() {
  const t = useT()
  const read = useDocumentRead()
  const taken = useWindowTaken()
  const navigate = useNavigate()

  // Nothing while the flow is on screen — `taken` is a flow having the window
  // (D-163) — and nothing while this read's own flow is open, which is the case
  // the window claim does not cover: the editor a slip was accepted into.
  if (read === undefined || read.open || taken) return null

  const done = !read.working

  return (
    <div className="fc-view-enter flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline bg-surface px-6 py-2">
      {!done && <Working size={20} />}
      <span className="text-ink">
        {done ? t('chrome.components.reading.read') : t('chrome.components.reading.reading')} <span className="font-medium">{read.label}</span>
      </span>

      {/* What it is doing, or what came of it. `aria-live` on the sentence
          rather than on the row: a region that announced the whole bar would
          re-read the file's name every four seconds. */}
      <span className="text-caption text-ink-secondary" aria-live="polite">
        {read.working
          ? [read.note, read.tokens > 0 ? t('chrome.components.reading.tokens', { n: read.tokens }) : undefined]
              .filter((part) => part !== undefined)
              .join(' · ')
          : read.problem !== undefined
            ? read.problem
            : t('chrome.components.reading.ready')}
      </span>

      <span className="ms-auto flex items-center gap-2">
        <Button
          variant={done && read.problem === undefined ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => {
            // Both, and in this order: the flow is a state of a screen rather
            // than a route, so navigating alone lands on the screen with the
            // reader shut — and does nothing at all when you are already there.
            showRead()
            navigate(read.at.replace(/^#/, ''))
          }}
        >
          {done ? t('chrome.components.reading.check') : t('chrome.components.reading.back')}
        </Button>
        {/* Only once it has landed. Dismissing a running read would leave it
            running with nothing saying so, which is the state this exists to
            make impossible. */}
        {done && (
          <Button variant="ghost" size="sm" onClick={clearRead}>
            {t('chrome.components.reading.dismiss')}
          </Button>
        )}
      </span>
    </div>
  )
}
