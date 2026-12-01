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
 * Everything the app has to say, in one place and in one order (D-130).
 *
 * There used to be four independent bars — `DiskConflictBar`, `PendingOpenBar`,
 * the error strip and the resume banner — each added where it was needed, each
 * rendering its own bordered row, and each pushing the content down by another
 * 40px. Nothing had ever decided what happens when three of them are true at
 * once, and after D-127 they can be: a watcher can fire while a document is
 * waiting to open and an import is half-reviewed.
 *
 * So they are one region, and the order is **consequence**, which is the shape
 * the home dashboard already ranks things in (D-108):
 *
 * 1. **The disk conflict**, because `save` *refuses* while it is true. Nothing
 *    else on this list can be finished until it is answered.
 * 2. **The document waiting to open**, because something outside the app is
 *    blocked on the answer — a double-click that appears to have done nothing.
 *    A new document asked for over unsaved work waits in the same rank and
 *    asks the same three things (M38 F1). **Unsaved work found at launch**
 *    leads this rank (M54 F6, D-532): Restore, Discard, or Not now, which keeps
 *    it to ask again next time — never a Cancel that throws it away.
 * 3. **The error**, because it reports something that already failed. It is
 *    the past; the two above are the present. It is said as an alert (M54 F6).
 * 3½. **The copy kept before a large read** (M34 U6, D-399), because where it
 *    is has to be said once, and in a browser it is gone with the page unless
 *    it is downloaded — a present-tense question, but about a file rather than
 *    about what is in the document.
 * 4. **What waits for an answer** (M31 U1, D-367): the card settlements that
 *    count the month twice (D-160), the transfers, and everything else Home's
 *    list holds, as one count. Below the three above because they are about the
 *    document as a file and this is about what is in it.
 * 5. **A newer Emerald** (M42 U8, D-502), last, because it is about the app
 *    and not about anything open in it — and quiet: no dialog, nothing that
 *    takes focus, gone on Later until the next start or the next day's check.
 *
 * **One primary action across the region, and it belongs to the notice at the
 * top** — docs/11's rule about a screen's single primary action, applied to a
 * stack that can hold four of them. A lower notice keeps its leading verb and
 * loses the fill, so the eye is told where to start rather than offered four
 * equally loud answers.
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
  /** Work still running: the one progress indicator where the dot is (M54 F6). */
  readonly working?: boolean
  /** Something failed: said as an alert, not politely (M54 F6). */
  readonly alert?: boolean
}

export function Notices({
  offerResume,
}: {
  /**
   * False during onboarding and while the mapper has the window: onboarding is
   * a flow with its own way out (docs/06). The name is older than the notice it
   * gated — an import walked away from mid-review — which went with the review
   * screen in M28 U5 (D-313): nothing is staged before Write any more.
   */
  offerResume: boolean
}) {
  const conflict = useDiskConflictNotice()
  const restore = useRestoreNotice()
  const pending = usePendingOpenNotice()
  const replacing = usePendingReplaceNotice()
  const failure = useErrorNotice()
  const kept = useKeptCopyNotice()
  // It reads the ledger's tables, which a document that keeps none has not
  // got (M25 U2).
  const keepsLedger = useKeepsLedger()
  const waiting = useWaitingNotice(offerResume && keepsLedger)
  const update = useUpdateNotice()

  // The array order *is* the ranking. Written out rather than sorted by a
  // number, because four fixed things in a fixed order is what this is.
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
      {/* The same marker the dashboard's ranked list uses, so a stack of two
          reads as one list rather than as two unrelated bars. */}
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
 * "This file changed on disk." The visible half of D-092.
 *
 * The app holds the document in memory and writes it back whole, so anything
 * else that touched the file — a second window, a sync client, the Claude
 * plugin — is undone by the next Save unless the user is told. Save refuses
 * while this is true, which is why it leads the region.
 *
 * Two situations, and only one of them has a safe answer:
 *
 * - **Nothing unsaved here.** Reloading loses nothing, so it leads.
 * - **Unsaved work here too.** Neither reloading nor overwriting is lossless,
 *   so neither is offered as *the* answer: saving a copy leads, because it is
 *   the only choice that keeps both versions, and the other two say plainly
 *   what they discard. Doing the arithmetic for the user here would mean
 *   picking whose work to throw away.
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
 * **Where the copy from before is** (M34 U6, D-399). In the shell it is a file
 * among the document's earlier copies already (D-470), so the notice says its
 * name and opens the list; in a browser it is held in this page, and
 * downloading it is the one way it is kept.
 */
function useKeptCopyNotice(): Notice | undefined {
  const t = useT()
  const kept = useDocumentStore((state) => state.keptCopy)
  const documentName = useDocumentStore((state) => state.documentName)
  const download = useDocumentStore((state) => state.downloadKeptCopy)
  const dismiss = useDocumentStore((state) => state.dismissKeptCopy)

  if (kept === undefined) return undefined

  // *Back up now* keeps a copy of the document as it is now; a large read keeps
  // one from before it (M54 F6): the sentence names which.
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
 * "Another document is waiting to open, and this one has unsaved work."
 *
 * The shell can hand the app a document at any moment — a double-click while
 * the app is already running, the File menu's Open recent, a second launch
 * (D-128). Opening replaces everything in the window, so when there is unsaved
 * work the arrival becomes a question instead of an event.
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
    // A save that refused — because the file changed underneath us — leaves the
    // conflict above this one, which is the notice to answer first.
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

/**
 * "untitled-2026-10.emd has unsaved changes." (M38 F1, U3) — New or Open…
 * asked for over unsaved work, held rather than obeyed, and answered like a
 * document waiting to open: save first, discard, or stay.
 */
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
 * **A newer Emerald, or the answer to Check for updates now** (M42 U8, D-502). The shell asks and
 * decides; this only says it. Download opens the release page in the browser, and Later hides it
 * until the next start or the next day's check. A scheduled check that finds nothing says nothing.
 *
 * **On Windows with the setting on** (M42 U9, D-503) the shell downloads it first, and this says
 * `<version> is ready` with **Install and restart**, which closes the window the ordinary way —
 * the unsaved-work question included — and opens Emerald again on the document open now.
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
 * **A cause a person can act on, never the raw one** (M54 F6): Chromium's
 * `net::ERR_…` and electron-updater's `HttpError` say where it broke for a
 * developer. Offline is the one a person can fix; the rest is GitHub's.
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
 * "17 answers wait on Home, and 5 of them change this month's totals." (M31 U1, D-367)
 *
 * Two notices once — the card settlements (D-160) and the transfers (D-356) —
 * each a count pointing at the queue on the accounts screen, and nothing about
 * the other eight questions an import leaves. Now one, over everything Home's
 * *Waiting for an answer* lists, from the same call, so the bar and the list
 * cannot disagree. It points at the list and is not shown on Home, where the
 * list says the same a few lines lower.
 *
 * **"Not now" is a session, not a decision.** Nothing is written; it comes back
 * next time the document is opened — a permanently dismissible prompt for the
 * thing that doubles the month is how it got missed in the first place.
 *
 * **Only for what changes the month's totals** (M64 U12, D-624). It was every
 * answer Home waits on, on every screen but Home — thirteen on the synthetic
 * year, a bar over Settings saying a shop had no category. Home's own list
 * (D-616) says those a strip below its answer; this bar stays for the answers
 * that make the month's figures wrong until they are given, the thing it was
 * for (D-367), and names that, never only a count.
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
  // ledger has no tables for it to read (M25 U2), and Home reads it itself.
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
      // It goes to the list, where each is answered: the button says so (M54 F6).
      // **Never filled** (M64 F2, D-630): it points away from the screen under
      // it, which keeps its own one primary (*One primary action per screen*).
      { label: t('chrome.notices.actions.openHome'), onClick: () => navigate('/') },
      { label: t('chrome.notices.actions.notNow'), onClick: () => setDismissed(true), quiet: true },
    ],
  }
}

/**
 * **Unsaved work found at launch** (M54 F6, D-532), offered once the window is
 * up. It was `window.confirm`, whose Cancel cleared the snapshot, so the exit
 * that looks safe threw the work away. Now a notice naming the document:
 * **Restore** opens it; **Discard** clears it; **Not now** hides the notice and
 * keeps the snapshot, to be offered at the next launch.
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
