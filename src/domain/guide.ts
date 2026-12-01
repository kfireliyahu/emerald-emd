/**
 * **Guide me** — a walk through the real screens, one place at a time (D-330).
 *
 * A pack hands it steps and what its document says about each; these decide
 * which comes next, which are passed over and where a put-away guide resumes.
 * A step only points: the screen does the work and the step ticks itself, so
 * the guide writes nothing but where it stopped. Nothing here knows about money
 * (the ledger's list is `data/packs/ledger/guide.ts`).
 */

/** One place on a real screen, as a pack declares it. */
export interface GuideStep {
  readonly id: string
  /** The route the step stands on, as the router names it: `/plan`. */
  readonly route: string
  /** Where that is, in the rail's words: `Plan › The split`. */
  readonly where: string
  /**
   * The named place on the screen — a screen marks it `data-guide="plan.split"`,
   * and a test fails when a step names a place no screen has.
   */
  readonly place: string
  readonly title: string
  readonly body: string
  /** What the document has to show for the step to tick itself, as a phrase: `a plan exists`. */
  readonly test: string
  /** A step with nothing to show until another is done: it says so and waits. */
  readonly needs?: { readonly step: string; readonly until: string } | undefined
}

/** What the document says about one step. `says` names what it found. */
interface GuideCheck {
  readonly done: boolean
  readonly says?: string | undefined
}

export type GuideChecks = Readonly<Record<string, GuideCheck>>

/**
 * Where the guide is in this document, kept in the document so it holds on
 * every machine. `step` is where it was put away; `started` turns Home's *Guide
 * me* into *Continue the guide*; `lineAway` is Home's line, dismissed. A stored
 * `offered` key is ignored (D-581).
 */
export interface GuideProgress {
  readonly started: boolean
  readonly step: string | undefined
  readonly lineAway: boolean
}

/** A new document: the line on Home, and nothing opened. */
export const FRESH_GUIDE: GuideProgress = { started: false, step: undefined, lineAway: false }

/** A document that already holds work and stored nothing: no line on Home. Help › Guide me still opens it. */
export const QUIET_GUIDE: GuideProgress = { started: false, step: undefined, lineAway: true }

export function isDone(checks: GuideChecks, id: string): boolean {
  return checks[id]?.done === true
}

export function doneCount(steps: readonly GuideStep[], checks: GuideChecks): number {
  return steps.filter((step) => isDone(checks, step.id)).length
}

/** The first step not done, or the first step when every one is. */
export function firstOpen(steps: readonly GuideStep[], checks: GuideChecks): number {
  const index = steps.findIndex((step) => !isDone(checks, step.id))
  return index < 0 ? 0 : index
}

/**
 * The step after (or before) this one, **passing over the done ones**: Next
 * does not stop on them. Returns `steps.length` past the end and `-1` before the start.
 */
export function move(steps: readonly GuideStep[], checks: GuideChecks, from: number, direction: 1 | -1): number {
  let index = from + direction
  while (index >= 0 && index < steps.length && isDone(checks, steps[index]?.id ?? '')) index += direction
  return index
}

/** Where the guide opens: the step it stopped at, unless done since — then the first still open. */
export function resumeAt(steps: readonly GuideStep[], checks: GuideChecks, progress: GuideProgress): number {
  const stopped = steps.findIndex((step) => step.id === progress.step)
  if (stopped >= 0 && !isDone(checks, progress.step ?? '')) return stopped
  return firstOpen(steps, checks)
}

/**
 * What the step says about itself under its words: done and what was found,
 * later and why, or waiting on the screen.
 */
type StepState =
  | { readonly kind: 'done'; readonly says: string }
  | { readonly kind: 'later'; readonly until: string }
  | { readonly kind: 'waiting'; readonly test: string }

export function stepState(step: GuideStep, checks: GuideChecks): StepState {
  const check = checks[step.id]
  if (check?.done === true) return { kind: 'done', says: check.says ?? 'Done.' }
  if (step.needs !== undefined && !isDone(checks, step.needs.step)) return { kind: 'later', until: step.needs.until }
  return { kind: 'waiting', test: step.test }
}

/** The step's title as the end of a sentence: `Next: give each shop a category, once.` */
export function asNext(step: GuideStep): string {
  return `${step.title.charAt(0).toLowerCase()}${step.title.slice(1)}`
}

/** Decode a stored progress defensively: the document is a database anyone can edit. */
export function decodeGuideProgress(value: Record<string, unknown> | undefined): GuideProgress | undefined {
  if (value === undefined) return undefined
  const step = value['step']
  return {
    started: value['started'] === true,
    step: typeof step === 'string' && step !== '' ? step : undefined,
    lineAway: value['lineAway'] === true,
  }
}
