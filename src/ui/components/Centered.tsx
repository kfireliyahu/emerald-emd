import type { ReactNode } from 'react'

/**
 * A screen with nothing to show yet: one sentence, centred. `width` is how wide
 * it may run (`none` never wraps); `block` draws a `div`, not a `p`, for a
 * paragraph with its action.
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
