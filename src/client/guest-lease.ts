export interface DesktopBrowserReservationLike {
  lease: string
  partition: string
}

export interface DesktopBrowserBridgeLike {
  acquire(workspace: string): Promise<DesktopBrowserReservationLike>
  release(lease: string): Promise<void>
  onOpenRequested(lease: string, listener: (url: string) => void): () => void
}

export interface WorkspaceSnapshotLike {
  phase: string
  items: Array<{ path: string; sessionIds: string[] }>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function desktopBridge(scope: unknown): DesktopBrowserBridgeLike | undefined {
  if (!isObject(scope)) return undefined
  const desktop = scope.dshDesktop
  if (!isObject(desktop) || desktop.protocolVersion !== 1) return undefined
  const browser = desktop.browser
  if (!isObject(browser)) return undefined
  if (
    typeof browser.acquire !== 'function' ||
    typeof browser.release !== 'function' ||
    typeof browser.onOpenRequested !== 'function'
  ) {
    return undefined
  }
  return browser as unknown as DesktopBrowserBridgeLike
}

export function canUseDesktopBridge(scope: unknown): boolean {
  return desktopBridge(scope) !== undefined
}

export function storageAccountFor(snapshot: WorkspaceSnapshotLike | undefined, sessionId: string): string | undefined {
  if (snapshot === undefined || snapshot.phase !== 'ready') return undefined
  const items = Array.isArray(snapshot.items) ? snapshot.items : []
  const match = items.find(
    (item) => Array.isArray(item.sessionIds) && item.sessionIds.some((id) => id === sessionId),
  )
  return match === undefined
    ? `dsh-browser-annotator:session:${sessionId}`
    : `dsh-browser-annotator:cwd:${match.path}`
}

export class GuestLeaseSession {
  private readonly bridge: DesktopBrowserBridgeLike
  private readonly storageAccount: string
  private readonly onOpen: (url: string) => void
  private disposed = false
  private startPromise: Promise<DesktopBrowserReservationLike> | undefined
  private disposePromise: Promise<void> | undefined
  private lease: string | undefined
  private unsubscribe: (() => void) | undefined
  private releasePromise: Promise<void> | undefined

  constructor(bridge: DesktopBrowserBridgeLike, storageAccount: string, onOpen: (url: string) => void) {
    this.bridge = bridge
    this.storageAccount = storageAccount
    this.onOpen = onOpen
  }

  start(): Promise<DesktopBrowserReservationLike> {
    if (this.startPromise === undefined) {
      this.startPromise = this.acquireAndSubscribe()
    }
    return this.startPromise
  }

  dispose(): Promise<void> {
    if (this.disposePromise === undefined) {
      this.disposed = true
      this.disposePromise = this.performDispose()
    }
    return this.disposePromise
  }

  private async acquireAndSubscribe(): Promise<DesktopBrowserReservationLike> {
    const reservation = await this.bridge.acquire(this.storageAccount)
    this.lease = reservation.lease
    if (this.disposed) {
      await this.releaseOnce(reservation.lease)
      return reservation
    }
    try {
      this.unsubscribe = this.bridge.onOpenRequested(reservation.lease, (url) => {
        try {
          this.onOpen(url)
        } catch {
          // A failed open request must not break the guest bridge.
        }
      })
    } catch (error) {
      await this.releaseOnce(reservation.lease)
      throw error
    }
    return reservation
  }

  private async performDispose(): Promise<void> {
    if (this.unsubscribe !== undefined) {
      const unsubscribe = this.unsubscribe
      this.unsubscribe = undefined
      try {
        unsubscribe()
      } catch {
        // A stale subscription must not stop lease cleanup.
      }
    }
    if (this.startPromise !== undefined) {
      try {
        await this.startPromise
      } catch {
        // Acquisition failed; there is no lease to release.
      }
    }
    if (this.lease !== undefined) await this.releaseOnce(this.lease)
  }

  private releaseOnce(lease: string): Promise<void> {
    if (this.releasePromise === undefined) {
      this.releasePromise = (async () => {
        try {
          await this.bridge.release(lease)
        } catch {
          // Release is best-effort; disposal still resolves.
        }
      })()
    }
    return this.releasePromise
  }
}
