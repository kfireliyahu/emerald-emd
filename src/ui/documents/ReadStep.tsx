import type { ReactNode } from 'react'

import { cancelDerivation } from '@/data/runtime/derive.ts'
import type { DocumentTemplate } from '@/domain/model/templates.ts'
import { Button } from '@/ui/components/Button.tsx'
import { FlowFrame } from '@/ui/components/FlowFrame.tsx'
import { DocumentTextInput } from '@/ui/documents/DocumentTextInput.tsx'
import { FormatPicker } from '@/ui/paychecks/FormatPicker.tsx'

/**
 * **The read step of a document flow** (M67 U7): the frame, the document's text
 * or its file, *Stop* while a model works, and — when nothing could read it —
 * the way to type it in by hand or to name a reader this document already has.
 * A fund report and a payslip each drew it; what they say is theirs, handed in.
 */
export function ReadStep({
  flow,
  title,
  noun,
  intro,
  byHand,
  leaveLabel,
  onLeave,
  actions,
  onFiles,
  openNow,
  children,
}: {
  /** What `useReadFlow` answered. */
  readonly flow: {
    readonly text: string
    readonly setText: (text: string) => void
    readonly read: (text: string) => void
    readonly readFrom: (input: { readonly file: File }, label: string) => void
    readonly working: boolean
    readonly mine: { readonly note?: string | undefined; readonly tokens?: number | undefined } | undefined
    readonly problem: string | undefined
    readonly templates: readonly DocumentTemplate[]
    readonly useFormat: (id: string) => void
  }
  readonly title: string
  /** What the document is called: `report`, `paycheck`. */
  readonly noun: string
  readonly intro: ReactNode
  /** The sentence under a read nothing could make: what to do by hand. */
  readonly byHand: string
  readonly leaveLabel: string
  readonly onLeave: () => void
  /** What the frame's actions start with, before *Stop*. */
  readonly actions?: ReactNode
  readonly onFiles?: ((files: readonly File[]) => void) | undefined
  readonly openNow?: File | undefined
  /** Under the input. */
  readonly children?: ReactNode
}) {
  const { text, working, templates } = flow
  const stop = working && (
    <Button variant="ghost" size="sm" onClick={cancelDerivation}>
      Stop
    </Button>
  )
  return (
    <FlowFrame
      title={title}
      leaveLabel={leaveLabel}
      onLeave={onLeave}
      actions={
        actions === undefined ? (stop === false ? undefined : stop) : (
          <>
            {actions}
            {stop}
          </>
        )
      }
    >
      <div className="px-6 py-4">
        <DocumentTextInput
          noun={noun}
          {...(onFiles === undefined ? {} : { onFiles })}
          {...(openNow === undefined ? {} : { openNow })}
          intro={intro}
          text={text}
          onText={flow.setText}
          onRead={flow.read}
          onOpen={(file) => flow.readFrom({ file }, file.name)}
          working={working}
          note={flow.mine?.note}
          tokens={flow.mine?.tokens ?? 0}
          problem={flow.problem}
          footer={
            <>
              <p className="text-ink-secondary">{byHand}</p>
              {/* Or say which of the stored formats this is. A document nothing
                  matched is the case a hand-picked format is *for*: the
                  arithmetic still judges the choice, so the worst it costs is a
                  reading that visibly does not add up. */}
              {templates.length > 0 && text.trim() !== '' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-ink-secondary">Or read it with a reader you already have:</span>
                  <FormatPicker formats={templates} current={undefined} onPick={flow.useFormat} />
                </div>
              )}
            </>
          }
        />
        {children}
      </div>
    </FlowFrame>
  )
}
