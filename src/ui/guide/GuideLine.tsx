import { Link } from 'react-router-dom'

import { doneCount, firstOpen } from '@/domain/guide.ts'
import { useT } from '@/i18n/current.ts'
import { Button } from '@/ui/components/Button.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'

import { openGuide, useGuideOpen } from './guideState.ts'
import { stepWords } from './stepWords.ts'
import { useGuide } from './useGuide.ts'

/**
 * Getting started, in one line: how far, the next place, and a press to resume
 * the guide. Steps tick from what the document holds. Dismiss is kept in the
 * document, so it holds on every machine (D-581). Hidden while the guide is open.
 */
export function GuideLine() {
  const t = useT()
  const open = useGuideOpen()
  const guide = useGuide(open === undefined)
  if (open !== undefined || guide === undefined || guide.progress.lineAway) return null

  const { steps, checks, progress } = guide
  const dismiss = (
    <Button variant="ghost" size="sm" onClick={() => guide.save({ ...progress, lineAway: true })}>
      {t('guide.line.dismiss')}
    </Button>
  )
  const count = steps.length
  const done = doneCount(steps, checks)
  const meter = (
    <span className="flex gap-1" aria-hidden>
      {steps.map((step) => (
        <i key={step.id} className={`h-1 w-4 ${checks[step.id]?.done === true ? 'bg-ink' : 'bg-hairline-strong'}`} />
      ))}
    </span>
  )

  if (done === count) {
    return (
      <div className="fc-pop-enter flex flex-wrap items-center gap-3 text-ink-secondary" data-guide="home.line">
        {meter}
        <span>{t('guide.line.allDone', { count })}</span>
        <Button variant="ghost" size="sm" onClick={() => openGuide(0)}>
          {t('guide.line.walkAgain')}
        </Button>
        {dismiss}
      </div>
    )
  }

  const next = steps[firstOpen(steps, checks)]
  return (
    <div className="fc-pop-enter flex flex-wrap items-center gap-3 text-ink-secondary" data-guide="home.line">
      {meter}
      <span>
        {t('guide.line.progress', { done, count })}
        {next !== undefined && (
          <>
            {' '}
            {/* **The step it names is a link to its place** (D-582): the
                screen, without the guide — so a place the rail holds back is
                one click from here. Home's own step is the band just above. */}
            <Phrase
              text={t('guide.line.next')}
              parts={{
                step:
                  next.route === '/' ? (
                    stepWords(next, t).asNext
                  ) : (
                    <Link to={next.route} className="text-accent underline underline-offset-4 hover:text-accent-hover">
                      {stepWords(next, t).asNext}
                    </Link>
                  ),
              }}
            />
          </>
        )}
      </span>
      <Button variant="ghost" size="sm" onClick={() => openGuide()}>
        {done > 0 || progress.started ? t('guide.line.continue') : t('guide.line.guideMe')}
      </Button>
      {dismiss}
    </div>
  )
}
