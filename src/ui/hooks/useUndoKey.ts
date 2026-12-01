import { useEffect } from 'react'

/**
 * **Ctrl+Z (Cmd+Z) undoes a delete, as it does everywhere** (M64 U13, D-625) —
 * never inside a field, where it undoes typing. Nothing is listened for while
 * there is nothing to undo. Moved out of screens/FormatRows.tsx (M67 U18).
 */
export function useUndoKey(undo: (() => void) | undefined): void {
  useEffect(() => {
    if (undo === undefined) return
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      const target = event.target as HTMLElement | null
      if (target !== null && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      event.preventDefault()
      undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}
