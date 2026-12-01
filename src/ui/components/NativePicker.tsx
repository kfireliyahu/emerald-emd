import { forwardRef, useImperativeHandle, useRef } from 'react'

import { useT } from '@/i18n/current.ts'

/** What a picker chooses: a calendar day, a month, or a time of day. */
type PickerKind = 'date' | 'month' | 'time'

/** The shape each kind's picker hands back, and takes as where to open. */
const SHAPE: Record<PickerKind, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  month: /^\d{4}-\d{2}$/,
  time: /^\d{2}:\d{2}$/,
}

/** The kind of picker a declared column's type has, if it has one. */
export function pickerOf(type: string): PickerKind | undefined {
  return type === 'date' || type === 'month' || type === 'time' ? type : undefined
}

export interface PickerHandle {
  /** Open the platform's picker, on the value the field holds when it reads as one. */
  open(): void
}

/**
 * The platform's own calendar or clock, hidden under a field that stays text
 * (typed `9`, `17:30`, a pasted column): a click opens it, never focus, and
 * what it picks is written as if typed. `showPicker` refuses outside a user
 * gesture and in some frames; the field still works without it.
 */
export const NativePicker = forwardRef<
  PickerHandle,
  { kind: PickerKind; value: string; label: string; onPick: (value: string) => void }
>(function NativePicker({ kind, value, label, onPick }, ref) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => ({
    open() {
      try {
        input.current?.showPicker()
      } catch {
        // Not here, or not now — the field is still there to type in.
      }
    },
  }))
  return (
    <input
      ref={input}
      type={kind}
      tabIndex={-1}
      aria-hidden
      aria-label={t('chrome.components.picked', { label })}
      className="pointer-events-none absolute bottom-0 start-0 h-px w-px opacity-0"
      value={SHAPE[kind].test(value) ? value : ''}
      onChange={(event) => {
        if (event.target.value !== '') onPick(event.target.value)
      }}
    />
  )
})
