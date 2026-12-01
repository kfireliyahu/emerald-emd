import { useState, type ReactNode } from 'react'

import type { DocumentTemplate } from '@/domain/model/templates.ts'
import { Button } from '@/ui/components/Button.tsx'
import { FlowFrame } from '@/ui/components/FlowFrame.tsx'
import { FIELD } from '@/ui/components/fieldLook.ts'
import { DocumentPane } from '@/ui/documents/DocumentPane.tsx'
import type { DocumentSource } from '@/ui/documents/openDocumentText.ts'
import { FormatPicker } from '@/ui/paychecks/FormatPicker.tsx'

/** How a figure on the confirm surface points at its line on the page (D-168). */
export interface Pointing {
  readonly onLook: (line: number | undefined) => void
  readonly onShow: () => void
}

/**
 * **The confirm surface of a document flow** (M67 U7): what read it, said
 * first; the page beside the figures, off until asked for, with the line being
 * pointed at marked on it (D-168); naming a format nothing stored yet; and
 * Accept and Discard pinned under it all. A fund report and a payslip each drew
 * this frame around their own figures, which are what they hand in — `lead`
 * above the naming and `children` under it, each given the pointing.
 *
 * **Pinned, and drawn once.** Accept and Discard used to be at both ends of the
 * surface because it is long enough to scroll past either — which is two copies
 * of two controls, and D-152's whole finding is that the things a person has to
 * *correct* here are in the middle. A footer that does not scroll is the same
 * answer with half the buttons.
 */
export function ReviewFrame({
  noun,
  outcome,
  formats,
  onUseFormat,
  source,
  progress,
  naming,
  accept,
  onAccept,
  onDecline,
  onSkip,
  footnote,
  paneNote,
  leaveLabel,
  onLeave,
  lead,
  children,
}: {
  /** What the document is called in a sentence: `report`, `paycheck`. */
  readonly noun: string
  readonly outcome: {
    readonly source: 'stored' | 'derived' | 'chosen'
    readonly stored: { readonly id: string; readonly name: string } | undefined
    readonly reading: { readonly lines: Readonly<Record<string, number>> }
  }
  /** Every stored format, so a wrong match is a click rather than a dead end. */
  readonly formats: readonly DocumentTemplate[]
  readonly onUseFormat: (id: string) => void
  /** The PDF the reading came off, when it came off one (D-168). */
  readonly source: DocumentSource | undefined
  /** Where this document sits in a stack being read in one sitting (D-164). */
  readonly progress?: ReactNode
  /** Asked only when accepting will store a format that has no name yet. */
  readonly naming:
    | { readonly name: string; readonly onName: (name: string) => void; readonly placeholder: string }
    | undefined
  readonly accept: string
  readonly onAccept: () => void
  readonly onDecline: () => void
  /** Given only inside a batch: this document is not one to keep, take the next. */
  readonly onSkip?: (() => void) | undefined
  /** What accepting does, beside the buttons. */
  readonly footnote: ReactNode
  /** The line above the page: what pointing at the surface marks on it. */
  readonly paneNote: string
  readonly leaveLabel: string
  readonly onLeave: () => void
  readonly lead: (pointing: Pointing) => ReactNode
  readonly children: (pointing: Pointing) => ReactNode
}) {
  // The page, and the line being pointed at — the two halves of D-168. **Off
  // until asked for**, because a render is work, and a backfill of eight
  // documents under a stored format has no reason to draw eight pages nobody is
  // going to look at. The line is whatever the pointer or the keyboard is on.
  const [showing, setShowing] = useState(false)
  const [look, setLook] = useState<number | undefined>()
  const lines = outcome.reading.lines
  const pointing: Pointing = { onLook: setLook, onShow: () => setShowing(true) }

  return (
    <FlowFrame
      title={
        <>
          {outcome.source === 'stored' && (
            <>
              Read with your reader{' '}
              <span className="font-medium text-ink">{outcome.stored?.name}</span> — nothing was
              asked of anything.
            </>
          )}
          {outcome.source === 'derived' && (
            <>A reader was worked out for this {noun}. You are looking at what it read.</>
          )}
          {outcome.source === 'chosen' && (
            <>
              Read with the reader you picked. If the figures below are right, accepting teaches
              this document to reach for it on a {noun} like this one.
            </>
          )}
        </>
      }
      // The way out of a wrong match, beside the sentence that names it — and
      // beside the way to check the reading against the page it came off.
      actions={
        <>
          {progress}
          {source !== undefined && (
            <Button variant="ghost" size="sm" onClick={() => setShowing(!showing)}>
              {showing ? 'Hide the document' : 'Show the document'}
            </Button>
          )}
          <FormatPicker formats={formats} current={outcome.stored?.id} onPick={onUseFormat} />
        </>
      }
      leaveLabel={leaveLabel}
      onLeave={onLeave}
      footer={
        <div className="flex flex-wrap items-center gap-3 px-6 py-3">
          <Button variant="primary" onClick={onAccept}>
            {accept}
          </Button>
          <Button variant="ghost" onClick={onDecline}>
            Discard
          </Button>
          {onSkip !== undefined && (
            <Button variant="ghost" onClick={onSkip}>
              Skip this {noun}
            </Button>
          )}
          <span className="text-caption text-ink-tertiary">{footnote}</span>
        </div>
      }
    >
      <div className="px-6 py-4">
        <div
          className={
            showing && source !== undefined
              ? 'grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]'
              : ''
          }
        >
          <div className="space-y-6">
            {lead(pointing)}

            {naming !== undefined && (
              <label className="flex flex-wrap items-center gap-2 text-ink-secondary">
                Call this format
                <input
                  className={`${FIELD} w-64`}
                  value={naming.name}
                  onChange={(event) => naming.onName(event.target.value)}
                  placeholder={naming.placeholder}
                />
                <span className="text-caption text-ink-tertiary">
                  Every later {noun} that looks like this one is read with it, and nothing is asked
                  again.
                </span>
              </label>
            )}

            {children(pointing)}
          </div>

          {showing && source !== undefined && (
            // Sticky, so the page stays beside the row being read rather than
            // scrolling away from it — the pane is a column of the flow's one
            // scroller rather than a second one to get lost in.
            <div className="fc-pop-enter sticky top-0 space-y-2">
              <p className="text-caption text-ink-tertiary">{paneNote}</p>
              <DocumentPane source={source} active={look} read={Object.values(lines)} />
            </div>
          )}
        </div>
      </div>
    </FlowFrame>
  )
}
