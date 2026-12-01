import type { Database } from 'sql.js'

import { syncDiscoveredPayments } from './debtRepository.ts'

/**
 * What a written payslip sets off: the payments its lines make on the debts they repay — an
 * idempotent upsert, so a corrected or deleted slip moves its payment. Its saving deposits are
 * worked out on read (`fedDeposits`, D-381). Whatever writes a slip, or what a line points at,
 * calls this.
 */
export function syncPayroll(db: Database, now: number): void {
  syncDiscoveredPayments(db, now)
}
