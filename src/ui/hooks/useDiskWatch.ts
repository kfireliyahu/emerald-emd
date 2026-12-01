import { useEffect } from 'react'
import { useDocumentStore } from '@/state/documentStore.ts'

/**
 * How often a browser tab asks the file whether it changed, while the tab is
 * visible. A mark is a stat — `lastModified` and `size` — not a read, so this
 * costs nothing a person would notice.
 */
const POLL_MS = 2_000

/**
 * Notice that the file changed underneath us, and with nothing unsaved, take the
 * change without asking (D-092); with unsaved work, offer to reload.
 *
 * In the shell the OS tells the storage adapter (D-127). A browser tab has no
 * change events, so a visible tab asks every `POLL_MS`. Focus asks in both, so a
 * watch that failed to start still leaves an answer.
 */
export function useDiskWatch(): void {
  useEffect(() => {
    let checking = false
    const check = (): void => {
      const { db, busy } = useDocumentStore.getState()
      // Mid-save the mark is about to move on its own, and a check would race
      // the write it is meant to protect.
      if (db === undefined || busy !== undefined || checking) return
      checking = true
      void useDocumentStore.getState().followDisk().finally(() => {
        checking = false
      })
    }

    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') check()
    }

    const { adapter } = useDocumentStore.getState()
    const unwatch = adapter.watch?.(check)
    const poll =
      adapter.watch === undefined
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible') check()
          }, POLL_MS)
        : undefined

    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unwatch?.()
      if (poll !== undefined) window.clearInterval(poll)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}
