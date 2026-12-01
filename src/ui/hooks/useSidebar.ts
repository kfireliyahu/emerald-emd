import { readPreference, writePreference } from '@/data/runtime/preference.ts'
import { createStore } from '@/state/store.ts'

/**
 * Whether the sidebar is collapsed to its icons, remembered across launches
 * (D-130): a preference for the mapper and the import review, where width is
 * worth more than labels. A plain store like `useTheme`, because a keyboard
 * shortcut and the shell's View menu flip it from outside React.
 */

const STORAGE_KEY = 'fc-sidebar-collapsed'

function read(): boolean {
  // Nothing stored, or no storage: expanded, which is the honest default.
  return readPreference(STORAGE_KEY) === 'true'
}

const collapsed = createStore(read())

function setSidebarCollapsed(next: boolean): void {
  if (next === collapsed.get()) return
  writePreference(STORAGE_KEY, String(next))
  collapsed.set(next)
}

export function toggleSidebar(): void {
  setSidebarCollapsed(!collapsed.get())
}

export function useSidebarCollapsed(): boolean {
  return collapsed.use()
}
