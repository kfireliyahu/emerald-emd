import markUrl from './emerald.svg'

/**
 * The app's mark (D-123): the one place the emerald colour appears, as identity
 * and not signal, since `positive` green means something arrived (D-117). An
 * `<img>`, so nothing in it can inherit `currentColor`; decorative, because the
 * word "Emerald" sits beside it.
 */
export function EmeraldMark({ size = 18 }: { readonly size?: number }) {
  return (
    <img
      src={markUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="shrink-0 select-none"
    />
  )
}
