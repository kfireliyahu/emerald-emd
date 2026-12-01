import { useState } from 'react'
import type { Database } from 'sql.js'

import { errorText } from '@/core/errorText.ts'
import { useDocumentStore } from '@/state/documentStore.ts'

/** One write to the open document, given the clock. What it returns is not looked at. */
export type DocumentWork = (database: Database, now: number) => void

/** A guarded write: `true` when it landed, `false` when it was refused. */
export type GuardedWrite = (work: DocumentWork) => boolean

/**
 * **A write that says why it was refused** (M67 U7): the problem cleared, the
 * work run inside the document's `mutate`, and a refusal caught into words
 * rather than thrown at the screen — the closure thirteen screens and flows
 * each wrote out. A refusal is information, not a crash: it is how a person
 * finds out the account they tried to remove holds four years of statements.
 *
 * This one hands the problem to the caller's setter, for a flow whose problem
 * is said by the screen around it; `useDocumentWrite` keeps it as its own state.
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
