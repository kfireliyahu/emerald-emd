import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

import { ActionGlyph, type ActionGlyphName } from '@/ui/components/ActionGlyph.tsx'
import { Working } from '@/ui/components/Working.tsx'

/**
 * The one button in the app, a square split tile in three weights (D-306):
 * `primary` is the one thing to do on a screen (D-125), `secondary` a plane
 * whose tile turns emerald on hover, `ghost` a word underlined on hover. The
 * tile is there only with an icon. `busy` swaps icon and label for the work and
 * disables it. `sm` is the chrome row's, 32px, on the body type step (D-630).
 */
type ButtonVariant = 'primary' | 'secondary' | 'ghost'
type ButtonSize = 'sm' | 'md'

type ButtonProps = {
  variant?: ButtonVariant
  size?: ButtonSize
  /** The glyph in the leading tile. Ignored on `ghost`, which is a word. */
  icon?: ActionGlyphName | undefined
  /** A figure the action applies to, shown inside the button. */
  count?: number | undefined
  /** In progress: what is happening, or `true` to keep the label. */
  busy?: string | boolean | undefined
  children?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, count, busy, className, type = 'button', disabled, children, ...rest },
  ref,
) {
  const working = busy !== undefined && busy !== false
  const tiled = variant !== 'ghost' && (icon !== undefined || working)
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled === true || working}
      aria-busy={working || undefined}
      className={[
        'fc-btn',
        `fc-btn-${variant}`,
        size === 'sm' ? 'fc-btn-sm' : '',
        tiled ? 'fc-btn-tiled' : '',
        className ?? '',
      ].join(' ')}
      {...rest}
    >
      {tiled && (
        <span className="fc-btn-tile" aria-hidden>
          {working ? (
            <Working size={size === 'sm' ? 14 : 16} />
          ) : icon === undefined ? null : (
            <ActionGlyph name={icon} size={size === 'sm' ? 14 : 16} />
          )}
        </span>
      )}
      {working && typeof busy === 'string' ? busy : children}
      {count !== undefined && !working && <span className="fc-btn-count">{count}</span>}
    </button>
  )
})
