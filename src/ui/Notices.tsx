import { useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { instantDay } from '@/core/instant.ts'
import { waitingItems } from '@/data/repositories/homeRepository.ts'
import { documentCurrency } from '@/data/repositories/statisticsRepository.ts'
import { clearSnapshot, type Snapshot } from '@/data/storage/crashCache.ts'
import { shellUpdates } from '@/data/storage/desktop.ts'
import { waitingCounts } from '@/domain/home.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'
import { tNow } from '@/i18n/words.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { createStore } from '@/state/store.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { openEarlierCopies } from '@/ui/EarlierCopies.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { Working } from '@/ui/components/Working.tsx'
import { useKeepsLedger } from '@/ui/packs.ts'
import { today } from '@/ui/today.ts'
import { answer, useUpdateState } from '@/ui/hooks/useUpdates.ts'
import { errorText } from '@/core/errorText.ts'

/**
 * Everything the app has to say, in one region ranked by consequence (D-130,
 * D-108), since several can be true at once (D-127):
 *
 * 1. The disk conflict — `save` refuses while it stands.
 * 2. A document waiting to open, or a New/Open held over unsaved work —
 *    something outside the app is blocked on it. Unsaved work found at launch
 *    leads this rank (D-532).
 * 3. The error — the past, said as an alert.
 * 3½. The copy kept before a large read (D-399): in a browser it is gone with
 *    the page unless downloaded.
 * 4. What waits for an answer (D-367) — about what is in the document, so
 *    below the notices about the document as a file.
 * 5. A newer Emerald (D-502), last and quiet: about the app, not the document.
 *
 * One primary action across the region, on the top notice: a lower one keeps
 * its leading verb and loses the fill, so the eye is told where to start.
 */

interface NoticeAction {
  readonly label: string
  readonly onClick: () => void
  readonly disabled?: boolean
  /** The choice that loses nothing. Filled, but only in the leading notice. */
  readonly lead?: boolean
  /** "Ignore", "Not now" — an exit rather than an answer. */
  readonly quiet?: boolean
}

interface Notice {
  readonly id: string
  readonly body: ReactNode
  readonly actions: readonly NoticeAction[]
  /** Work still running: a spinner where the dot is. */
  readonly working?: boolean
  readonly alert?: boolean
}

export function Notices({
  offerResume,
}: {
  /**
   * False during onboarding and while the mapper has the window, flows with
   * their own way out. Gates only the waiting notice, whatever the name says.
   */
  offerResume: boolean
}) {
  const conflict = useDiskConflictNotice()
  const restore = useRestoreNotice()
  const pending = usePendingOpenNotice()
  const replacing = usePendingReplaceNotice()
  const failure = useErrorNotice()
  const kept = useKeptCopyNotice()
  // It reads the ledger's tables, which a document that keeps none has not got.
  const keepsLedger = useKeepsLedger()
  const waiting = useWaitingNotice(offerResume && keepsLedger)
  const update = useUpdateNotice()

  // The array order is the ranking.
  const notices = [conflict, restore, pending, replacing, failure, kept, waiting, update].filter(
    (notice): notice is Notice => notice !== undefined,
  )

  if (notices.length === 0) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 divide-y divide-hairline border-b border-hairline bg-surface"
    >
      {notices.map((notice, index) => (
        <Row key={notice.id} notice={notice} leading={index === 0} />
      ))}
    </div>
  )
}

function Row({ notice, leading }: { notice: Notice; leading: boolean }) {
  return (
    <div className="fc-pop-enter flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-2 text-ink-secondary">
      {/* The dashboard's ranked-list marker, so a stack reads as one list. */}
      {notice.working === true ? (
        <Working size={14} />
      ) : (
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${notice.alert === true ? 'bg-negative' : 'bg-ink'}`} />
      )}
      {notice.alert === true ? (
        <span role="alert" className="min-w-0">
          {notice.body}
        </span>
      ) : (
        <span className="min-w-0">{notice.body}</span>
      )}

      <div className="ms-auto flex shrink-0 items-center gap-2">
        {notice.actions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant={
              action.quiet === true
                ? 'ghost'
                : action.lead === true && leading
                  ? 'primary'
                  : 'secondary'
            }
            onClick={action.onClick}
            disabled={action.disabled === true}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

/**
 * "This file changed on disk" (D-092): the document is written back whole, so
 * the next Save would undo whatever else touched the file. With nothing unsaved
 * here, Reload leads; with unsaved work too, neither side is lossless, so
 * saving a copy — the one choice that keeps both — leads.
 */
function useDiskConflictNotice(): Notice | undefined {
  const t = useT()
  const diskState = useDocumentStore((state) => state.diskState)
  const documentName = useDocumentStore((state) => state.documentName)
  const busy = useDocumentStore((state) => state.busy) !== undefined
  const save = useDocumentStore((state) => state.save)
  const reloadFromDisk = useDocumentStore((state) => state.reloadFromDisk)
  const saveCopyAs = useDocumentStore((state) => state.saveCopyAs)
  const dismiss = useDocumentStore((state) => state.dismissDiskState)

  if (diskState.kind === 'unwatched' || diskState.kind === 'in-sync') return undefined

  if (diskState.kind === 'unreadable') {
    return {
      id: 'unreadable',
      body: (
        <>
          <Phrase
            text={t('chrome.notices.unreadable')}
            parts={{ name: <strong className="font-medium"><Bidi>{documentName}</Bidi></strong>, reason: diskState.reason }}
          />
        </>
      ),
      actions: [
        { label: t('chrome.notices.actions.saveAs'), onClick: () => void saveCopyAs(), disabled: busy, lead: true },
        { label: t('chrome.notices.actions.dismiss'), onClick: dismiss, disabled: busy, quiet: true },
      ],
    }
  }

  if (diskState.hasUnsavedWork) {
    return {
      id: 'conflict',
      body: (
        <>
          <Phrase
            text={t('chrome.notices.conflictUnsaved')}
            parts={{ name: <strong className="font-medium"><Bidi>{documentName}</Bidi></strong> }}
          />
        </>
      ),
      actions: [
        { label: t('chrome.notices.actions.saveAs'), onClick: () => void saveCopyAs(), disabled: busy, lead: true },
        { label: t('chrome.notices.actions.discardReload'), onClick: () => void reloadFromDisk(), disabled: busy },
        {
          label: t('chrome.notices.actions.overwrite'),
          onClick: () => void save({ overwrite: true }),
          disabled: busy,
        },
      ],
    }
  }

  return {
    id: 'conflict',
    body: (
      <>
        <Phrase
          text={t('chrome.notices.conflict')}
          parts={{ name: <strong className="font-medium"><Bidi>{documentName}</Bidi></strong> }}
        />
      </>
    ),
    actions: [
      { label: t('chrome.notices.actions.reload'), onClick: () => void reloadFromDisk(), disabled: busy, lead: true },
      { label: t('chrome.notices.actions.ignore'), onClick: dismiss, disabled: busy, quiet: true },
    ],
  }
}

/**
 * Where the copy from before is (D-399): in the shell, a file among the earlier
 * copies (D-470); in a browser, held in this page until downloaded.
 */
function useKeptCopyNotice(): Notice | undefined {
  const t = useT()
  const kept = useDocumentStore((state) => state.keptCopy)
  const documentName = useDocumentStore((state) => state.documentName)
  const download = useDocumentStore((state) => state.downloadKeptCopy)
  const dismiss = useDocumentStore((state) => state.dismissKeptCopy)

  if (kept === undefined) return undefined

  // *Back up now* keeps a copy of the document as it is now; a large read keeps
  // one from before it: the sentence names which.
  const copy =
    kept.what === 'now' ? (
      <Phrase text={t('chrome.notices.copyNow')} parts={{ name: <Bidi>{documentName}</Bidi> }} />
    ) : (
      <Phrase text={t('chrome.notices.copyBefore')} parts={{ what: <Bidi>{kept.what}</Bidi> }} />
    )

  if (kept.where === 'earlier-copies') {
    return {
      id: 'kept-copy',
      body: (
        <Phrase
          text={t('chrome.notices.keptAmong')}
          parts={{
            copy,
            name: (
              <strong className="font-medium">
                <Bidi>{kept.name}</Bidi>
              </strong>
            ),
          }}
        />
      ),
      actions: [
        { label: t('chrome.notices.actions.earlierCopies'), onClick: openEarlierCopies },
        { label: t('chrome.notices.actions.dismiss'), onClick: dismiss, quiet: true },
      ],
    }
  }

  return {
    id: 'kept-copy',
    body: (
      <Phrase text={t('chrome.notices.keptPage')} parts={{ copy }} />
    ),
    actions: [
      { label: t('chrome.notices.actions.downloadIt'), onClick: download, lead: true },
      { label: t('chrome.notices.actions.discardIt'), onClick: dismiss, quiet: true },
    ],
  }
}

/**
 * A document the shell handed over while this one has unsaved work (D-128):
 * opening replaces the window, so the arrival becomes a question.
 */
function usePendingOpenNotice(): Notice | undefined {
  const t = useT()
  const pendingOpen = useDocumentStore((state) => state.pendingOpen)
  const documentName = useDocumentStore((state) => state.documentName)
  const busy = useDocumentStore((state) => state.busy) !== undefined
  const save = useDocumentStore((state) => state.save)
  const openDocumentAt = useDocumentStore((state) => state.openDocumentAt)
  const dismiss = useDocumentStore((state) => state.dismissPendingOpen)

  if (pendingOpen === undefined) return undefined

  const saveThenOpen = async (): Promise<void> => {
    await save()
    // A refused save leaves the disk conflict above, to be answered first.
    if (useDocumentStore.getState().isDirty) return
    await openDocumentAt(pendingOpen)
  }

  return {
    id: 'pending-open',
    body: (
      <Phrase
        text={t('chrome.notices.pendingOpen')}
        parts={{
          file: <strong className="font-medium"><Bidi>{fileName(pendingOpen)}</Bidi></strong>,
          name: <strong className="font-medium"><Bidi>{documentName}</Bidi></strong>,
        }}
      />
    ),
    actions: [
      { label: t('chrome.notices.actions.saveThenOpen'), onClick: () => void saveThenOpen(), disabled: busy, lead: true },
      {
        label: t('chrome.notices.actions.discardOpen'),
        onClick: () => void openDocumentAt(pendingOpen),
        disabled: busy,
      },
      { label: t('chrome.notices.actions.stayHere'), onClick: dismiss, disabled: busy, quiet: true },
    ],
  }
}

/** New or Open… asked for over unsaved work: held, and answered like a document waiting to open. */
function usePendingReplaceNotice(): Notice | undefined {
  const t = useT()
  const pending = useDocumentStore((state) => state.pendingReplace)
  const documentName = useDocumentStore((state) => state.documentName)
  const busy = useDocumentStore((state) => state.busy) !== undefined
  const save = useDocumentStore((state) => state.save)
  const createNew = useDocumentStore((state) => state.createNew)
  const openFile = useDocumentStore((state) => state.openFile)
  const dismiss = useDocumentStore((state) => state.dismissPendingReplace)

  if (pending === undefined) return undefined

  const replace = (): Promise<void> => (pending === 'new' ? createNew() : openFile())
  const saveThenReplace = async (): Promise<void> => {
    await save()
    // A save that refused or was cancelled leaves the work unsaved, and the
    // question standing.
    if (useDocumentStore.getState().isDirty) return
    await replace()
  }

  return {
    id: 'pending-replace',
    body: (
      <Phrase
        text={t(pending === 'new' ? 'chrome.notices.replaceNew' : 'chrome.notices.replaceOpen')}
        parts={{ name: <strong className="font-medium"><Bidi>{documentName}</Bidi></strong> }}
      />
    ),
    actions: [
      {
        label: t(pending === 'new' ? 'chrome.notices.actions.saveThenNew' : 'chrome.notices.actions.saveThenOpenFile'),
        onClick: () => void saveThenReplace(),
        disabled: busy,
        lead: true,
      },
      {
        label: t(pending === 'new' ? 'chrome.notices.actions.discardNew' : 'chrome.notices.actions.discardOpenFile'),
        onClick: () => void replace(),
        disabled: busy,
      },
      { label: t('chrome.notices.actions.stayHere'), onClick: dismiss, disabled: busy, quiet: true },
    ],
  }
}

/**
 * A newer Emerald, or the answer to Check for updates now (D-502): the shell
 * decides, this only says it. Later hides it until the next start or day's check.
 * On Windows with the setting on (D-503), Install and restart closes the window
 * the ordinary way — the unsaved-work question included — and reopens this document.
 */
function useUpdateNotice(): Notice | undefined {
  const t = useT()
  const state = useUpdateState()
  const updates = shellUpdates()
  // Why the last Install and restart did not restart, said under the notice it was pressed on.
  const [installFailure, setInstallFailure] = useState<string | undefined>(undefined)
  const notice = state?.notice
  if (notice === undefined || updates === undefined) return undefined

  const later = (): void => void answer(updates.later())
  const install = updates.install

  switch (notice.kind) {
    case 'checking':
      return { id: 'update', body: <>{t('chrome.notices.checking')}</>, actions: [], working: true }
    case 'available':
      return {
        id: 'update',
        body: (
          <>
            <Phrase
              text={t('chrome.notices.available')}
              parts={{
                release: <strong className="font-medium">{t('chrome.notices.release', { version: notice.version })}</strong>,
                current: state?.version ?? '',
              }}
            />
            {notice.unfetched !== undefined && <> {plainDownloadFailure(notice.unfetched)}</>}
          </>
        ),
        actions: [
          {
            label: t('chrome.notices.actions.download'),
            onClick: () => {
              void updates.openReleasePage()
              later()
            },
            lead: true,
          },
          { label: t('chrome.notices.actions.later'), onClick: later, quiet: true },
        ],
      }
    case 'downloading':
      return {
        id: 'update',
        body: <>{t('chrome.notices.downloading', { version: notice.version })}</>,
        actions: [{ label: t('chrome.notices.actions.later'), onClick: later, quiet: true }],
        working: true,
      }
    case 'ready':
      return {
        id: 'update',
        body: (
          <>
            <Phrase
              text={t('chrome.notices.ready')}
              parts={{
                release: <strong className="font-medium">{t('chrome.notices.release', { version: notice.version })}</strong>,
              }}
            />
            {installFailure !== undefined && (
              <> <span className="text-negative">{t('chrome.notices.installFailed', { why: installFailure })}</span></>
            )}
          </>
        ),
        actions: [
          ...(install === undefined
            ? []
            : [
                {
                  label: t('chrome.notices.actions.install'),
                  onClick: () => {
                    // The document open now, to open again after; the shell takes only a path it handed out.
                    const { db, adapter } = useDocumentStore.getState()
                    setInstallFailure(undefined)
                    void install(db === undefined ? undefined : adapter.location?.()).catch((error: unknown) =>
                      setInstallFailure(errorText(error)),
                    )
                  },
                  lead: true,
                },
              ]),
          { label: t('chrome.notices.actions.later'), onClick: later, quiet: true },
        ],
      }
    case 'latest':
      return {
        id: 'update',
        body: <>{t('chrome.notices.latest', { version: notice.version })}</>,
        actions: [{ label: t('chrome.notices.actions.dismiss'), onClick: later, quiet: true }],
      }
    case 'failed':
      return {
        id: 'update',
        body: <>{t('chrome.notices.failed', { reason: plainCheckFailure(notice.reason) })}</>,
        actions: [
          { label: t('chrome.notices.actions.tryAgain'), onClick: () => void answer(updates.checkNow()), lead: true },
          { label: t('chrome.notices.actions.dismiss'), onClick: later, quiet: true },
        ],
      }
  }
}

/**
 * A cause a person can act on, never Chromium's `net::ERR_…` or the updater's
 * `HttpError`: offline is the one they can fix; the rest is GitHub's.
 */
export function plainCheckFailure(reason: string): string {
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT/i.test(reason)) {
    return tNow('chrome.notices.offline')
  }
  return tNow('chrome.notices.githubOdd')
}

/** Why a download failed, the same way: the checksum's sentence is already a person's (`downloadFailure`). */
export function plainDownloadFailure(reason: string): string {
  if (/checksum/i.test(reason)) return reason
  return tNow('chrome.notices.downloadElsewhere')
}

/** Whatever the document store last failed at, until it is dismissed. */
function useErrorNotice(): Notice | undefined {
  const t = useT()
  const error = useDocumentStore((state) => state.error)
  const dismissError = useDocumentStore((state) => state.dismissError)

  if (error === undefined || error === '') return undefined

  return {
    id: 'error',
    body: <span className="text-negative">{error}</span>,
    actions: [{ label: t('chrome.notices.actions.dismiss'), onClick: dismissError, quiet: true }],
    alert: true,
  }
}

/**
 * The answers that make the month's totals wrong until given (D-367, D-624),
 * counted by the same call as Home's list so the two cannot disagree; not shown
 * on Home, whose list says it.
 *
 * "Not now" lasts the session and writes nothing: a permanently dismissible
 * prompt for what doubles the month is how it got missed.
 */
function useWaitingNotice(offer: boolean): Notice | undefined {
  const t = useT()
  const db = useDocumentStore((state) => state.db)
  const revision = useDocumentStore((state) => state.revision)
  const navigate = useNavigate()
  const pathname = useLocation().pathname
  const onHome = pathname === '/'
  const [dismissed, setDismissed] = useState(false)

  // Not read at all when not offered, or on Home: a document that keeps no
  // ledger has no tables for it to read, and Home reads it itself.
  const counts = useMemo(
    () => (db === undefined || !offer || onHome ? undefined : waitingCounts(waitingItems(db, today(), documentCurrency(db)))),
    [db, revision, offer, onHome],
  )

  if (counts === undefined || counts.totals === 0 || dismissed) return undefined

  return {
    id: 'waiting',
    body: (
      <Phrase
        text={t(countKey('chrome.notices.totals', counts.totals))}
        parts={{ count: <span className="tabular-nums">{counts.totals}</span> }}
      />
    ),
    actions: [
      // Never filled (D-630): it points away from the screen under it, which
      // keeps its own one primary.
      { label: t('chrome.notices.actions.openHome'), onClick: () => navigate('/') },
      { label: t('chrome.notices.actions.notNow'), onClick: () => setDismissed(true), quiet: true },
    ],
  }
}

/**
 * Unsaved work found at launch (D-532). Not now keeps the snapshot for the next
 * launch: no exit that looks safe may throw the work away.
 */
const recovery = createStore<Snapshot | undefined>(undefined)

/** `App`'s crash recovery: offer this snapshot back. */
export function offerRestore(snapshot: Snapshot): void {
  recovery.set(snapshot)
}

/** `2026-11-02 14:05`: the day as every date on screen is (D-023), and the minute. */
function moment(at: number): string {
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${instantDay(at)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function useRestoreNotice(): Notice | undefined {
  const t = useT()
  const snapshot = recovery.use()
  const busy = useDocumentStore((state) => state.busy) !== undefined
  // Restoring opens the snapshot in this window, so not over unsaved work here.
  const isDirty = useDocumentStore((state) => state.isDirty)
  const openBytes = useDocumentStore((state) => state.openBytes)

  if (snapshot === undefined) return undefined

  return {
    id: 'restore',
    body: (
      <>
        <Phrase
          text={t('chrome.notices.restore')}
          parts={{
            name: (
              <strong className="font-medium">
                <Bidi>{snapshot.documentName}</Bidi>
              </strong>
            ),
            when: moment(snapshot.savedAt),
          }}
        />
      </>
    ),
    actions: [
      {
        label: t('chrome.notices.actions.restore'),
        onClick: () => {
          recovery.set(undefined)
          void openBytes(snapshot.bytes, snapshot.documentName)
        },
        disabled: busy || isDirty,
        lead: true,
      },
      {
        label: t('chrome.notices.actions.discard'),
        onClick: () => {
          recovery.set(undefined)
          clearSnapshot()
        },
        disabled: busy,
      },
      { label: t('chrome.notices.actions.notNow'), onClick: () => recovery.set(undefined), quiet: true },
    ],
  }
}

/** Both separators, because a Windows path reaches this code as typed. */
function fileName(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut === -1 ? path : path.slice(cut + 1)
}
