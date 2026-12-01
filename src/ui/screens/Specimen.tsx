import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { DISPLAYS } from '@/ui/charts/kit.ts'

import { SPECIMENS } from './specimens.tsx'

/**
 * The specimen page (D-611), `#/specimen`: every component and way of showing data
 * in every state, light and dark side by side, whichever theme the app is in —
 * each state drawn in a `.fc-theme-light` and a `.fc-theme-dark` pane
 * (`tokens.css`; the specimens are `specimens.tsx`, D-615). Opened by the dev
 * server and the demo build only (`specimenOpens`), never the desktop release,
 * so its words are a tool's and not the catalogue's.
 */

export interface SpecimenState {
  /** What the state is: Rest, Hover, Empty, Loading, Error, Long text… */
  readonly name: string
  readonly render: () => ReactNode
}

export interface Specimen {
  /** The component's name in the code, so a finding names what to open. */
  readonly name: string
  readonly about: string
  readonly states: readonly SpecimenState[]
}

const PANES = [
  { theme: 'light', label: 'Light' },
  { theme: 'dark', label: 'Dark' },
] as const

/** One component: its name, what it is for, and each state in both themes. */
export function SpecimenFrame({ specimen }: { readonly specimen: Specimen }) {
  return (
    <section aria-labelledby={`specimen-${specimen.name}`} className="flex flex-col gap-3 border-b border-hairline pb-8">
      <header className="flex flex-col gap-1">
        <h2 id={`specimen-${specimen.name}`} className="m-0 text-heading">
          {specimen.name}
        </h2>
        <span className="text-ink-secondary">{specimen.about}</span>
      </header>
      {specimen.states.map((state) => (
        <div key={state.name} className="flex flex-col gap-2">
          <span className="fc-label text-ink-secondary uppercase">{state.name}</span>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {PANES.map((pane) => (
              <div
                key={pane.theme}
                role="group"
                aria-label={`${state.name}, ${pane.label}`}
                className={`fc-theme-${pane.theme} flex flex-col gap-2 border border-hairline bg-background p-4 text-ink`}
              >
                <span className="fc-label text-ink-secondary uppercase">{pane.label}</span>
                {state.render()}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}

/**
 * `?part=kit` draws the kit's displays alone and `?part=pieces` the rest, so
 * each half fits one picture of the contact sheet (whose pictures stop at
 * 8000px, D-612); no part draws everything.
 */
function partOf(search: string): readonly Specimen[] {
  const part = new URLSearchParams(search).get('part')
  const kit = new Set(DISPLAYS.map((display) => display.name))
  if (part === 'kit') return SPECIMENS.filter((specimen) => kit.has(specimen.name))
  if (part === 'pieces') return SPECIMENS.filter((specimen) => !kit.has(specimen.name))
  return SPECIMENS
}

export default function SpecimenPage() {
  const shown = partOf(useLocation().search)
  return (
    <div className="h-full overflow-auto">
      <div className="fc-view-enter flex flex-col gap-8 px-8 pt-6 pb-12">
        <header className="flex flex-col gap-1.5 border-b border-hairline pb-4">
          <span className="fc-label text-ink-secondary uppercase">Specimen</span>
          <h1 className="m-0 text-title">Every component, every state</h1>
          <span className="text-ink-secondary">
            Each component and each way of showing data, in every state it has, light and dark side by side.
          </span>
        </header>
        {shown.map((specimen) => (
          <SpecimenFrame key={specimen.name} specimen={specimen} />
        ))}
      </div>
    </div>
  )
}
