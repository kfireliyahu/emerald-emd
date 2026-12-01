import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { useDocumentStore } from '@/state/documentStore.ts'
import { Button } from '@/ui/components/Button.tsx'
import { isDemo } from '@/ui/edition.ts'

/**
 * What a screen that throws looks like (D-116). Uncaught, a throw unmounts the
 * whole tree, and the reload that fixes a white window discards the document in
 * memory (D-128). So the boundary sits inside `main` only: the title bar and
 * sidebar keep working, and the way out is to save. Keyed on the path, so
 * another screen mounts fresh.
 */
export function ScreenBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Boundary resetKey={pathname}>{children}</Boundary>
}

interface BoundaryProps {
  readonly resetKey: string
  readonly children: ReactNode
}

interface BoundaryState {
  readonly failure: Error | undefined
  /** The path the failure happened on, so navigating away clears it. */
  readonly at: string | undefined
}

class Boundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failure: undefined, at: undefined }

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { failure: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ at: this.props.resetKey })
    // The console is the only place this can go: there is no telemetry and
    // there is not going to be any (D-124). A person reporting a bug reads it
    // out of DevTools, which the shell keeps on F12 (D-126).
    console.error('[emerald] a screen failed to render', error, info.componentStack)
  }

  override componentDidUpdate(previous: BoundaryProps): void {
    if (previous.resetKey !== this.props.resetKey && this.state.failure !== undefined) {
      this.setState({ failure: undefined, at: undefined })
    }
  }

  override render(): ReactNode {
    const { failure } = this.state
    if (failure === undefined) return this.props.children
    return <Failed failure={failure} onRetry={() => this.setState({ failure: undefined, at: undefined })} />
  }
}

function Failed({ failure, onRetry }: { failure: Error; onRetry: () => void }) {
  const db = useDocumentStore((state) => state.db)
  const isDirty = useDocumentStore((state) => state.isDirty)
  const busy = useDocumentStore((state) => state.busy)
  const saveCopyAs = useDocumentStore((state) => state.saveCopyAs)

  return (
    <div className="fc-view-enter mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-title">This screen could not be drawn.</p>

      {/* The message, not the stack: a stack in the interface is noise to the
          one person who sees it and the console has it in full. */}
      <p className="text-ink-secondary">{failure.message}</p>

      {db !== undefined && (
        <p className="max-w-md text-ink-secondary">
          <strong className="font-medium text-ink">Your document is still open.</strong> This is a
          bug in one screen, not in your data —{' '}
          {isDirty
            ? 'nothing since your last save has been lost, and Save as… keeps it in a new file now.'
            : 'and there is nothing unsaved to lose.'}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
        {/* Not in the demo: a visitor has no file to keep. */}
        {db !== undefined && !isDemo() && (
          <Button onClick={() => void saveCopyAs()} disabled={busy !== undefined}>
            Save as…
          </Button>
        )}
        <a
          href="#/"
          className="text-accent underline underline-offset-4 transition-colors duration-[var(--duration-micro)] hover:text-accent-hover"
        >
          Go to Home
        </a>
      </div>
    </div>
  )
}
