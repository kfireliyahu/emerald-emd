/** Saving goals: listed, found, made, edited and closed or reopened, the plain rows. Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { type Money } from '@/core/money.ts'
import { type LocalDate } from '@/core/time.ts'
import { type SavingGoal, type SavingGoalKind } from '@/domain/model/savings.ts'
import { query } from '../db/database.ts'
import { declared } from '../packs/ledger/tables.ts'
import { insertRows, updateRow } from './formatRowRepository.ts'
import { decodeGoals, goalColumns } from './savingsCodec.ts'

// --- Goals ------------------------------------------------------------------

export interface NewSavingGoal {
  readonly name: string
  readonly kind: SavingGoalKind
  readonly targetAmount?: Money | undefined
  readonly targetDate?: LocalDate | undefined
  readonly defaultHoldingId?: string | undefined
  readonly priority?: number | undefined
  readonly note?: string | undefined
}

export type SavingGoalEdit = Partial<NewSavingGoal>

const GOAL_SELECT = `SELECT id, name, kind, target_currency, target_minor AS target_amount_minor,
                            target_date, default_holding AS default_holding_id,
                            is_closed, priority, note
                       FROM fmt_saving_goal
                      WHERE 1 = 1`

/** Open goals first, then by priority — the splitter's order and the screen's. */
export function listGoals(
  db: Database,
  options?: { readonly includeClosed?: boolean },
): readonly SavingGoal[] {
  const where = options?.includeClosed === true ? '' : ' AND is_closed = 0'
  return decodeGoals(query(db, `${GOAL_SELECT}${where} ORDER BY is_closed, priority, name`))
}

export function findGoal(db: Database, id: string): SavingGoal | undefined {
  return decodeGoals(query(db, `${GOAL_SELECT} AND id = ?`, [id]))[0]
}

/**
 * Create a goal. A new one lands **after** the existing ones in the splitter's
 * order unless a priority is given, because a goal added today has not earned a
 * place above the rent.
 */
export function createGoal(db: Database, input: NewSavingGoal, _now: number): SavingGoal {
  const rows = query(db, 'SELECT MAX(priority) AS top FROM fmt_saving_goal')
  const priority = input.priority ?? Number(rows[0]?.['top'] ?? 0) + 10

  const [id = ''] = insertRows(db, declared(db, 'saving_goal'), [
    {
      name: input.name,
      kind: input.kind,
      ...goalColumns(input),
      is_closed: 0,
      priority,
    },
  ])

  const created = findGoal(db, id)
  if (created === undefined) throw new Error('saving goal did not survive insert')
  return created
}

export function updateGoal(db: Database, id: string, edit: SavingGoalEdit, _now: number): void {
  const existing = findGoal(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof SavingGoalEdit>(
    key: K,
    current: SavingGoalEdit[K],
  ): SavingGoalEdit[K] => (key in edit ? edit[key] : current)

  updateRow(db, declared(db, 'saving_goal'), id, {
    name: edit.name ?? existing.name,
    kind: edit.kind ?? existing.kind,
    ...goalColumns({
      targetAmount: pick('targetAmount', existing.targetAmount),
      targetDate: pick('targetDate', existing.targetDate),
      defaultHoldingId: pick('defaultHoldingId', existing.defaultHoldingId),
      note: pick('note', existing.note),
    }),
    priority: edit.priority ?? existing.priority,
  })
}

export function setGoalClosed(db: Database, id: string, isClosed: boolean, _now: number): void {
  updateRow(db, declared(db, 'saving_goal'), id, { is_closed: isClosed ? 1 : 0 })
}

// --- Deposits a plan proposes -----------------------------------------------

export class GoalHasNoHoldingError extends Error {
  constructor(readonly goalName: string) {
    super(
      `${goalName} has no default holding, so there is nowhere to record this deposit. Give the goal one and apply again.`,
    )
    this.name = 'GoalHasNoHoldingError'
  }
}
