import { useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { SUPPORTED_EXTENSIONS } from '@/data/importer/sheetTable.ts'
import { useLanguage, useT } from '@/i18n/current.ts'
import { directionOf } from '@/i18n/language.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { BundledFiles } from '@/demo/BundledFiles.tsx'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'
import { isDemo } from '@/ui/edition.ts'
import { addStatementFiles } from '@/ui/home/statementIntake.ts'

/**
 * The pieces Home's Month and Year share — M28 U5, the approved mockup
 * (`docs/mockups/m28-u5/home.html`).
 */

/** Every file Home reads: statements, and the PDFs it hands to Paychecks or to a fund. */
const READ_ACCEPT = [...SUPPORTED_EXTENSIONS, '.pdf', '.txt', 'application/pdf'].join(',')

/**
 * Read files: what Home's band, the header and the keyboard all do — add the
 * files to the batch and open it. Nothing is written until Write.
 */
export function useReadFiles(): (files: readonly File[]) => void {
  const db = useDocumentStore((state) => state.db)
  const navigate = useNavigate()
  return (files) => {
    if (db === undefined || files.length === 0) return
    navigate('/read')
    void addStatementFiles(db, files)
  }
}

/**
 * Read paychecks: the files go straight to `#/paychecks/read` (M64 F16, D-636), as Paychecks' own
 * door sends them — a paycheck read from Home never waits in the statements' batch first.
 */
export function useReadPaychecks(): (files: readonly File[]) => void {
  const db = useDocumentStore((state) => state.db)
  const navigate = useNavigate()
  return (files) => {
    if (db === undefined || files.length === 0) return
    void navigate('/paychecks/read', { state: { files } })
  }
}

/**
 * A hidden file picker and the way to open it, for a button that is not a label.
 * **In the demo it is a list of the files bundled with it** (M33 U5): a visitor
 * has no file of theirs there, and what is picked is read as a picked file is.
 */
export function useFilePicker(onFiles: (files: readonly File[]) => void): {
  readonly open: () => void
  readonly input: ReactNode
} {
  const ref = useRef<HTMLInputElement>(null)
  const [listing, setListing] = useState(false)
  if (isDemo()) {
    return {
      open: () => setListing(true),
      input: listing ? <BundledFiles onFiles={onFiles} onClose={() => setListing(false)} /> : null,
    }
  }
  return {
    open: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        multiple
        accept={READ_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (chosen.length > 0) onFiles(chosen)
        }}
      />
    ),
  }
}

/** The way between periods: arrows, with the neighbours named beside them. */
export function Pager({
  label,
  prev,
  next,
  onPrev,
  onNext,
}: {
  readonly label: string
  readonly prev: string | undefined
  readonly next: string | undefined
  readonly onPrev: () => void
  readonly onNext: () => void
}) {
  const t = useT()
  return (
    <nav className="flex items-center gap-1" aria-label={label}>
      <span className="min-w-18 px-1 text-end text-caption text-ink-secondary tabular-nums">{prev ?? ''}</span>
      <PageButton label={t('home.pager.previous')} glyph="left" disabled={prev === undefined} onClick={onPrev} />
      <PageButton label={t('home.pager.next')} glyph="right" disabled={next === undefined} onClick={onNext} />
      <span className="min-w-18 px-1 text-caption text-ink-secondary tabular-nums">{next ?? t('home.pager.newest')}</span>
    </nav>
  )
}

function PageButton({
  label,
  glyph,
  disabled,
  onClick,
}: {
  label: string
  glyph: 'left' | 'right'
  disabled: boolean
  onClick: () => void
}) {
  const t = useT()
  // The key that pages this way (M60 U3): in Hebrew Previous is drawn on the right, and → reaches it.
  const rtl = directionOf(useLanguage()) === 'rtl'
  const arrow = (glyph === 'left') !== rtl ? '←' : '→'
  return (
    <button
      type="button"
      aria-label={label}
      title={t('home.pager.key', { label, arrow })}
      disabled={disabled}
      onClick={onClick}
      className="flex size-8 items-center justify-center border border-transparent text-ink-secondary transition-colors duration-[var(--duration-micro)] hover:border-hairline-strong hover:text-ink disabled:cursor-default disabled:opacity-30 disabled:hover:border-transparent"
    >
      <ActionGlyph name={glyph} />
    </button>
  )
}

