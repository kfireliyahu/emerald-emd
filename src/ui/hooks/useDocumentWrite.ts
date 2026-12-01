import { useState } from 'react'
import type { Database } from 'sql.js'
import { errorText } from '@/core/errorText.ts'
import { useDocumentStore } from '@/state/documentStore.ts'

/** One write to the open document, given the clock. What it returns is not looked at. */
export type DocumentWork = (database: Database, now: number) => void

/** A guarded write: `true` when it landed, `false` when it was refused. */
export type GuardedWrite = (work: DocumentWork) => boolean

/**
 * A write that says why it was refused: the problem cleared, the work run in the
 * document's `mutate`, and a refusal caught into words rather than thrown — a
 * refusal is information, not a crash. This one hands the problem to the
 * caller's setter; `useDocumentWrite` keeps it as its own state.
 */
export function useGuardedWrite(onProblem: (problem: string | undefined) => void): GuardedWrite {
  const mutate = useDocumentStore((state) => state.mutate)
  return (work) => {
    onProblem(undefined)
    try {
      mutate((database) => work(database, Date.now()))
      return true
    } catch (error) {
      onProblem(errorText(error))
      return false
    }
  }
}

/**
 * A guarded write and the problem it last ran into, held here. `Extra` is what
 * else a screen says in the same place — a sentence with a part in it — beside
 * a refusal's words.
 */
export function useDocumentWrite<Extra = never>(): {
  readonly write: GuardedWrite
  readonly problem: string | Extra | undefined
  readonly setProblem: (problem: string | Extra | undefined) => void
} {
  const [problem, setProblem] = useState<string | Extra | undefined>()
  const write = useGuardedWrite(setProblem)
  return { write, problem, setProblem }
}
