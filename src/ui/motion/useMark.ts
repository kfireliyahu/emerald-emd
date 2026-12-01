import { useLayoutEffect, useRef } from 'react'

import { EASING, MARK_MS, motionOn } from '@/ui/motion/motion.ts'

/** The tone a verdict reports in — `accent` is never one (D-125): a verdict is found, not acted on. */
export type MarkTone = 'negative' | 'positive' | 'neutral'

/**
 * A claim whose verdict changed is marked once. `times` is `useChanges`' count,
 * keyed by the claim's name, so a text document's renewed ids (D-247) never
 * replay it. Each new count plays a tint of the verdict's tone, gone in
 * `MARK_MS` — never on the first render, never looping. The word and its colour
 * are already the verdict; the mark says only *this changed*.
 */
export function useMark<T extends HTMLElement>(times: number | undefined, tone: MarkTone) {
  const ref = useRef<T>(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    const element = ref.current
    if (times === undefined || element === null || !motionOn()) return
    mark(element, tone)
  }, [times, tone])
  return ref
}

/** The tint: the verdict's tone, stronger for a failure, on nothing else. */
function markTint(tone: MarkTone): string {
  if (tone === 'negative') return 'color-mix(in srgb, var(--color-negative) 24%, transparent)'
  if (tone === 'positive') return 'color-mix(in srgb, var(--color-positive) 16%, transparent)'
  return 'color-mix(in srgb, var(--color-ink) 10%, transparent)'
}

function mark(element: HTMLElement, tone: MarkTone): void {
  element.animate(
    [
      { backgroundColor: markTint(tone), boxShadow: `0 0 0 3px ${markTint(tone)}` },
      { backgroundColor: 'transparent', boxShadow: '0 0 0 3px transparent' },
    ],
    { duration: MARK_MS, easing: EASING, iterations: 1 },
  )
}
