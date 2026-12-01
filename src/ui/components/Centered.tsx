import type { ReactNode } from 'react'

/**
 * **A screen with nothing to show yet: one sentence, centred** (M67 U7) — the
 * empty or not-ready state twenty-four screens each wrote for themselves.
 *
 * `width` is how wide the sentence may run (`md`, the most of them; `prose`
 * for the engine's views; `none` for the mapper, which never wraps it), and
 * `block` draws a `div` rather than a `p`, for a state that holds a paragraph
 * and its action rather than one line.
 */
export function Centered({
  width = 'md',
  block = false,
  children,
}: {
  readonly width?: 'md' | 'prose' | 'none'
  readonly block?: boolean
  readonly children: ReactNode
}) {
  const className = width === 'md' ? 'max-w-md' : width === 'prose' ? 'max-w-prose' : undefined
  return (
    <div className="flex h-full items-center justify-center px-6 text-center text-ink-secondary">
      {block ? <div className={className}>{children}</div> : <p className={className}>{children}</p>}
    </div>
  )
}
