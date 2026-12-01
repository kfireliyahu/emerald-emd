import { useMemo } from 'react'

import type { ColumnRoleId } from '@/domain/model/columnRoles.ts'
import type { ColumnRole } from '@/domain/model/importing.ts'
import { useT } from '@/i18n/current.ts'
import { reading } from '@/i18n/en/reading.ts'

/**
 * What each role is called on screen, as docs/packs/ledger/f01 names them
 * ("charge date", "original amount"). Hand-written and shared by the mapper and
 * the mappings screen: a generated label would disagree on the ones that matter
 * — `installmentText` is "installments".
 */
const ROLE_LABEL: Readonly<Record<ColumnRole, string>> = reading.roles

/**
 * The roles' labels in the language now (D-589): the catalogue's
 * `reading.roles`, which `ROLE_LABEL` is the English of.
 */
export function useRoleLabels(): Readonly<Record<ColumnRole, string>> {
  const t = useT()
  return useMemo(() => {
    const labels: Partial<Record<ColumnRole, string>> = {}
    for (const role of Object.keys(ROLE_LABEL) as ColumnRole[]) labels[role] = t(`reading.roles.${role}`)
    return labels as Record<ColumnRole, string>
  }, [t])
}

/**
 * The label for a role, or the role itself when nothing shipped one (D-213): a
 * role somebody added is in none of the maps, and its identifier is the word
 * they typed. Shared by all three pickers, so the fallback is the same in each.
 */
export function labelFor(
  labels: Readonly<Record<string, string>>,
  role: ColumnRoleId,
): string {
  return labels[role] ?? role
}
