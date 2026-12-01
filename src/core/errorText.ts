/**
 * **What a caught value says, as one line of text** (M67 U7).
 *
 * A `catch` holds `unknown`: an `Error` is said by its message, anything else
 * — a string thrown by hand, a rejection with a code in it — by `String`. The
 * one implementation of `error instanceof Error ? error.message : String(error)`,
 * which the screens, the plugin and the shell each wrote out where they caught
 * one; in `core` so the domain, the plugin and `electron/` may all reach it.
 */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
