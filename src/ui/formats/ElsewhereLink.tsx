/**
 * A row in another document, in a cell (D-461): its name, as a link that opens
 * that document. The page cannot read another file to say what the row holds —
 * the shell hands it only paths a person picked (D-128) — so that is the
 * conversation's to say. Outside the shell it is the name with the path on hover.
 */

import { documentNameOf, parseElsewhere, pathFrom } from '@/domain/format/elsewhere.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { Bidi } from '@/ui/Bidi.tsx'

export function ElsewhereLink({ value }: { readonly value: string }) {
  const canOpen = useDocumentStore((state) => state.adapter.openPath !== undefined)
  const holder = useDocumentStore((state) => state.adapter.location?.())
  const parsed = parseElsewhere(value)
  if (!parsed.ok) return <Bidi className="block truncate">{value}</Bidi>
  const { name, path } = parsed.value
  const where = pathFrom(path, holder)
  const words = (
    <>
      <Bidi>{name}</Bidi>
      <span className="text-ink-tertiary"> · {documentNameOf(path)}</span>
    </>
  )
  if (!canOpen || where === undefined) {
    return (
      <span className="block truncate" title={`${name} in ${path} — opens from the desktop app`}>
        {words}
      </span>
    )
  }
  return (
    <button
      type="button"
      data-elsewhere={value}
      className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-start text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      title={`Open ${where} — ${name} is a row there`}
      // The row's own click opens the row; this one opens the other document.
      onClick={(event) => {
        event.stopPropagation()
        void useDocumentStore.getState().requestOpen(where)
      }}
    >
      {words}
    </button>
  )
}
