import { Fragment, type ReactNode } from 'react'

/**
 * A translated sentence with elements in its `{name}` placeholders (D-589,
 * D-590) — a name in its `Bidi`, an `Amount`, a link — so a sentence is one
 * catalogue word and Hebrew puts the parts where its grammar does:
 *
 *   <Phrase text={t('plan.covers')} parts={{ name: <Bidi>{name}</Bidi> }} />
 *
 * A placeholder with nothing for it stays as written, as `fill`'s does.
 */
export function Phrase({ text, parts }: { readonly text: string; readonly parts: Readonly<Record<string, ReactNode>> }) {
  const pieces = text.split(/(\{\w+\})/g)
  return (
    <>
      {pieces.map((piece, index) => {
        const name = /^\{(\w+)\}$/.exec(piece)?.[1]
        const part = name === undefined ? piece : name in parts ? parts[name] : piece
        return <Fragment key={index}>{part}</Fragment>
      })}
    </>
  )
}
