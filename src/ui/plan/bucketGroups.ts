import type { BucketShare, SplitBucket } from '@/domain/model/plan.ts'
import { tNow } from '@/i18n/words.ts'

/** One heading of Plan's bucket table, and the buckets under it in the plan's own order. */
interface BucketSection<T> {
  /** The share the heading is, or undefined for Other; a plan with no shares has one section and no heading. */
  readonly share: BucketShare | undefined
  readonly name: string
  readonly rows: readonly T[]
}

export const SHARE_NAME: Readonly<Record<BucketShare, string>> = {
  get NEEDS() {
    return tNow('plan.share.NEEDS')
  },
  get WANTS() {
    return tNow('plan.share.WANTS')
  },
  get SAVING() {
    return tNow('plan.share.SAVING')
  },
}

/** Everything that counts as none of the three shares. */
export const OTHER = 'Other'

/**
 * Plan's buckets under Needs, Wants and Saving — the share each was made for,
 * which the 50/30/20 starter writes and a bucket's *Counts as* changes — then
 * Other, last. A plan where no bucket has a share has one section and no
 * heading. The plan's order stands: this only cuts it at the headings.
 */
export function sectionBuckets<T>(rows: readonly T[], bucketOf: (row: T) => SplitBucket): readonly BucketSection<T>[] {
  if (!rows.some((row) => bucketOf(row).share !== undefined)) {
    return rows.length === 0 ? [] : [{ share: undefined, name: '', rows }]
  }
  const sections: BucketSection<T>[] = []
  for (const share of ['NEEDS', 'WANTS', 'SAVING', undefined] as const) {
    const found = rows.filter((row) => bucketOf(row).share === share)
    if (found.length > 0) sections.push({ share, name: share === undefined ? tNow('plan.share.other') : SHARE_NAME[share], rows: found })
  }
  return sections
}

/**
 * The bucket lists as the page's two columns: one per share when the plan has
 * Needs, Wants and Saving, and one list cut in two, in order, when it has none
 * (Plan's month and its year).
 */
export function columnsOf<S extends { readonly name: string; readonly rows: readonly unknown[] }>(sections: readonly S[]): readonly S[] {
  const only = sections[0]
  if (sections.length !== 1 || only === undefined || only.name !== '' || only.rows.length < 4) return sections
  const half = Math.ceil(only.rows.length / 2)
  return [
    { ...only, rows: only.rows.slice(0, half) },
    { ...only, rows: only.rows.slice(half) },
  ]
}
