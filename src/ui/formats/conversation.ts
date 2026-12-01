import { createContext, type MouseEvent } from 'react'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { StoredRow } from '@/domain/format/row.ts'

/**
 * What a view may hand to the conversation it is drawn in — only the frame
 * provides it, as its host `Offers` (`src/frame/host.ts`). Nothing here writes
 * the document: it sends a line the person could have typed, or says which
 * rows "these" means.
 */
export interface Conversation {
  /**
   * Send one line naming the row and what its entry says at length — a ready
   * row's *Start this unit*. Absent where the host takes no message.
   */
  readonly start?: (format: FormatDeclaration, row: StoredRow) => void
  /**
   * The rows the person selected, which the model is told of. Absent where the
   * host takes no model context: then no row can be selected.
   */
  readonly selection?: {
    readonly has: (id: string) => boolean
    readonly toggle: (format: FormatDeclaration, row: StoredRow) => void
  }
}

export const Conversation = createContext<Conversation>({})

/**
 * **A click that selects rather than opens**: Ctrl, or ⌘ on a Mac —
 * the desktop's own gesture for picking one more. Plain clicks open the row as
 * they always did.
 */
export function selects(event: MouseEvent, conversation: Conversation): boolean {
  return conversation.selection !== undefined && (event.ctrlKey || event.metaKey)
}
