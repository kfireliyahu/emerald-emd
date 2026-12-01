import { useEffect } from 'react'
import { startAutoSave } from '@/state/autoSaveRunner.ts'

/**
 * The app writes the document instead of asking you to (D-155). `useDiskWatch`
 * is its other half; the save's write-a-sibling-and-rename (D-127) is what
 * makes an automatic write safe. Whether and when is `startAutoSave`, with no
 * React, so a test can drive it.
 */
export function useAutoSave(): void {
  useEffect(() => startAutoSave(), [])
}
