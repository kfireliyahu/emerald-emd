import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type RefObject, type SetStateAction } from 'react'

/**
 * How every popover is dismissed (S-071). A press outside closes it — on
 * `pointerdown`, judged by `composedPath()`, so a target the press swapped out
 * of the page is not outside. Escape closes it and only it: from outside, caught
 * in the capture phase and stopped; from inside, the popover's own handling goes
 * first and what it leaves reaches the returned `onKeyDown`, which stops it there.
 */
export function useDismiss(
  open: boolean,
  box: RefObject<HTMLElement | null>,
  close: () => void,
): (event: ReactKeyboardEvent) => void {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })

  useEffect(() => {
    if (!open) return
    const outside = (event: Event): boolean => {
      const element = box.current
      return element !== null && !event.composedPath().includes(element)
    }
    const away = (event: PointerEvent): void => {
      if (outside(event)) latest.current()
    }
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !outside(event)) return
      event.stopPropagation()
      latest.current()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, box])

  return (event) => {
    if (!open || event.key !== 'Escape') return
    event.stopPropagation()
    latest.current()
  }
}

/**
 * A question asked where its button was (D-617), *Delete Groceries? Delete ·
 * Keep*: Enter answers; Escape or a press outside takes it back and nothing
 * else, and focus returns to the button. Spread `onKeyDown` and `box` on the
 * question, `back` on the button, and call `takeBack` for Keep.
 */
export function useAskHere<Box extends HTMLElement>(
  asking: boolean,
  cancel: () => void,
): {
  readonly box: RefObject<Box>
  readonly back: RefObject<HTMLButtonElement>
  readonly onKeyDown: (event: ReactKeyboardEvent) => void
  readonly takeBack: () => void
} {
  const box = useRef<Box>(null)
  const back = useRef<HTMLButtonElement>(null)
  const takeBack = (): void => {
    cancel()
    // The button is drawn again once the question has gone.
    requestAnimationFrame(() => back.current?.focus({ preventScroll: true }))
  }
  const onKeyDown = useDismiss(asking, box, takeBack)
  return { box, back, onKeyDown, takeBack }
}


/**
 * **A popover anchored to the button that opened it**: whether it is
 * open, the box it lives in, and a close that hands focus back to the button —
 * with Esc and a press outside closing it (`useDismiss`). `ConfirmAtButton`
 * and `AskAtButton` each wrote this; their questions are their own.
 */
export function useAnchoredPopover(startOpen = false): {
  readonly open: boolean
  readonly setOpen: Dispatch<SetStateAction<boolean>>
  readonly box: RefObject<HTMLSpanElement>
  readonly close: () => void
  readonly dismissKey: (event: ReactKeyboardEvent) => void
} {
  const [open, setOpen] = useState(startOpen)
  const box = useRef<HTMLSpanElement>(null)
  const close = (): void => {
    setOpen(false)
    box.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }
  const dismissKey = useDismiss(open, box, close)
  return { open, setOpen, box, close, dismissKey }
}
