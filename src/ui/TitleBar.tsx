import { useEffect } from 'react'

import { shellWindow } from '@/data/storage/desktop.ts'
import { useLanguage } from '@/i18n/current.ts'
import { CommandPaletteButton } from '@/ui/CommandPalette.tsx'
import { DocumentBar } from '@/ui/DocumentBar.tsx'
import { HistoryArrows } from '@/ui/HistoryArrows.tsx'
import { useTheme } from '@/ui/theme/useTheme.ts'
import { useWindowFocused, useWindowFrame } from '@/ui/hooks/useWindowFrame.ts'

/**
 * The title bar the app draws, in a frameless window (D-130), carrying the
 * document's name and state (D-021); in a browser tab, the same row without the
 * drag region. The drag rule is declared once, in `tokens.css`: this element is
 * a handle and every interactive descendant opts back out, so no click meant for
 * Save is eaten and nothing here has to remember to.
 */
export function TitleBar() {
  const frame = useWindowFrame()
  const focused = useWindowFocused()
  const { resolved } = useTheme()

  // The caption buttons are painted by the platform, from colours the shell
  // holds; the theme is in the page's localStorage and the shell cannot read
  // it. So the page says which one it settled on, whenever that changes.
  useEffect(() => shellWindow()?.setTheme(resolved), [resolved])
  // The language is the same (D-588): the shell's menu and dialogs follow the page's.
  const language = useLanguage()
  useEffect(() => shellWindow()?.setLanguage(language), [language])

  return (
    <div
      // `app-drag` is what makes this a window handle, and only the shell gets
      // it: the double-click to maximise and the OS's snap gestures come with
      // it for free, and in a browser tab it would only stop text selecting.
      //
      // The platform's numbers — the bar's height, and the room its own buttons
      // take — are measured, never chosen; where the platform takes none at the
      // start, the inset is the step the ramp has for it.
      className={`flex shrink-0 items-center gap-3 border-b border-hairline bg-surface transition-opacity duration-[var(--duration-base)] ${
        frame === undefined ? 'px-6 py-2' : `app-drag ${frame.insetStart > 0 ? '' : 'ps-3'}`
      }`}
      style={
        frame === undefined
          ? {}
          : {
              height: frame.height,
              ...(frame.insetStart > 0 ? { paddingInlineStart: frame.insetStart } : {}),
              paddingInlineEnd: frame.insetEnd,
            }
      }
      data-inactive={frame !== undefined && !focused}
    >
      <HistoryArrows />
      {/* The palette's button: beside the arrows, which no document name crowds out. */}
      <CommandPaletteButton />
      <DocumentBar />
    </div>
  )
}
