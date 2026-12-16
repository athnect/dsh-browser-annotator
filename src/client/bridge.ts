import {
  BRIDGE_ROUTES,
  isRecordingAttachmentRef,
  parseBridgeCancel,
  parseBridgeCommand,
  type BridgeCommandOutcome,
  type BridgeReply,
  type RecordingAttachmentRef,
} from '../shared/bridge'
import type { BridgeCommandName, BrowserErrorCode, CommandArgs, NavigateCommandArgs } from '../shared/tools'
import { parseBrowserAddress } from './address'

export interface SidebarRightLike {
  mounted: { getSnapshot(): string | undefined }
  isExpanded(): boolean
  toggleExpanded(): void
  focus(tabId: string): void
  openTab(kind: string, options?: { params?: Record<string, unknown>; revealIfOpened?: boolean }): void
}

export interface BrowserTabExecutor {
  readonly tabId: string
  readonly sessionId: string
  isVisible(): boolean
  activate(): void
  execute(name: BridgeCommandName, args: CommandArgs, signal: AbortSignal): Promise<BridgeCommandOutcome>
}

export interface TabRegistry {
  register(executor: BrowserTabExecutor): () => void
  markActive(sessionId: string, tabId: string): void
  select(sessionId: string): BrowserTabExecutor | undefined
  waitFor(sessionId: string, timeoutMs: number): Promise<BrowserTabExecutor | undefined>
}

export interface BridgeRouter {
  handleCommand(raw: unknown): Promise<void>
  handleCancel(raw: unknown): void
  isBusy(): boolean
  bindReply(reply: (message: BridgeReply) => Promise<void>): void
}

export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void
  removeEventListener?(type: string, listener: (event: { data?: unknown }) => void): void
  close(): void
}

interface TabEntry {
  executor: BrowserTabExecutor
  activeAt: number
}

interface TabWaiter {
  sessionId: string
  resolve: (executor: BrowserTabExecutor | undefined) => void
  timer: ReturnType<typeof setTimeout>
}

export function createTabRegistry(): TabRegistry {
  let clock = 0
  const entries = new Map<string, TabEntry>()
  const waiters = new Set<TabWaiter>()
  const entryKey = (sessionId: string, tabId: string): string => `${sessionId}\u0000${tabId}`

  function select(sessionId: string): BrowserTabExecutor | undefined {
    let best: TabEntry | undefined
    for (const entry of entries.values()) {
      if (entry.executor.sessionId !== sessionId) continue
      if (best === undefined || entry.activeAt > best.activeAt) best = entry
    }
    return best?.executor
  }

  function resolveWaiters(sessionId: string): void {
    for (const waiter of Array.from(waiters)) {
      if (waiter.sessionId !== sessionId) continue
      const executor = select(sessionId)
      if (executor === undefined) continue
      clearTimeout(waiter.timer)
      waiters.delete(waiter)
      waiter.resolve(executor)
    }
  }

  return {
    register(executor) {
      entries.set(entryKey(executor.sessionId, executor.tabId), { executor, activeAt: ++clock })
      resolveWaiters(executor.sessionId)
      return () => {
        const key = entryKey(executor.sessionId, executor.tabId)
        if (entries.get(key)?.executor === executor) entries.delete(key)
      }
    },
    markActive(sessionId, tabId) {
      const entry = entries.get(entryKey(sessionId, tabId))
      if (entry !== undefined) entry.activeAt = ++clock
    },
    select,
    waitFor(sessionId, timeoutMs) {
      const existing = select(sessionId)
      if (existing !== undefined) return Promise.resolve(existing)
      return new Promise((resolve) => {
        const waiter: TabWaiter = {
          sessionId,
          resolve,
          timer: setTimeout(() => {
            waiters.delete(waiter)
            resolve(undefined)
          }, timeoutMs),
        }
        ;(waiter.timer as { unref?: () => void }).unref?.()
        waiters.add(waiter)
      })
    },
  }
}

interface ActiveCommand {
  id: string
  controller: AbortController
  cancelled: boolean
}

export function createBridgeRouter(options: {
  sidebarRight: SidebarRightLike
  registry: TabRegistry
  reply: (message: BridgeReply) => Promise<void>
  openWaitMs?: number
}): BridgeRouter {
  const openWaitMs = options.openWaitMs ?? 5000
  let sendReply = options.reply
  let active: ActiveCommand | null = null

  async function send(message: BridgeReply): Promise<void> {
    try {
      await sendReply(message)
    } catch {
      // The Host may have disconnected; nothing else to do.
    }
  }

  async function fail(id: string, code: BrowserErrorCode, message: string): Promise<void> {
    await send({ v: 1, id, ok: false, error: { code, message } })
  }

  function ensureExpanded(): void {
    if (!options.sidebarRight.isExpanded()) options.sidebarRight.toggleExpanded()
  }

  return {
    bindReply(reply) {
      sendReply = reply
    },
    isBusy: () => active !== null,
    handleCancel(raw) {
      const cancel = parseBridgeCancel(raw)
      if (cancel === null || active === null || active.id !== cancel.id) return
      active.cancelled = true
      active.controller.abort()
    },
    async handleCommand(raw) {
      const command = parseBridgeCommand(raw)
      if (command === null) return
      if (options.sidebarRight.mounted.getSnapshot() !== command.sessionId) return
      if (active !== null) {
        await fail(command.id, 'browser-busy', 'Another browser command is still running.')
        return
      }
      const entry: ActiveCommand = { id: command.id, controller: new AbortController(), cancelled: false }
      active = entry
      try {
        const sidebar = options.sidebarRight
        let executor = options.registry.select(command.sessionId)
        if (executor === undefined) {
          const navigateArgs = command.args as NavigateCommandArgs
          if (command.name !== 'navigate' || navigateArgs.action !== 'open') {
            await fail(command.id, 'browser-not-open', 'Open the Browser tab in this session first.')
            return
          }
          const address = parseBrowserAddress(
            navigateArgs.url ?? '',
            typeof window !== 'undefined' ? window.location.origin : '',
          )
          if (!address.ok) {
            await fail(command.id, 'invalid-url', 'Enter a valid HTTP(S) URL.')
            return
          }
          ensureExpanded()
          try {
            sidebar.openTab('browser', { revealIfOpened: false })
          } catch {
            await fail(command.id, 'browser-not-open', 'The Browser tab could not be opened.')
            return
          }
          executor = await options.registry.waitFor(command.sessionId, openWaitMs)
          if (entry.cancelled) return
          if (executor === undefined) {
            await fail(command.id, 'browser-not-open', 'The Browser tab did not open in time.')
            return
          }
        }
        ensureExpanded()
        try {
          sidebar.focus(executor.tabId)
        } catch {
          await fail(command.id, 'browser-hidden', 'The Browser tab could not be brought into view.')
          return
        }
        options.registry.markActive(command.sessionId, executor.tabId)
        executor.activate()
        await Promise.resolve()
        if (entry.cancelled) return
        if (!executor.isVisible()) {
          await fail(command.id, 'browser-hidden', 'The Browser tab is not visible.')
          return
        }
        const outcome = await executor.execute(command.name, command.args, entry.controller.signal)
        if (entry.cancelled) return
        if (outcome.ok) {
          await send({ v: 1, id: command.id, ok: true, result: outcome.result })
        } else {
          await send({ v: 1, id: command.id, ok: false, error: outcome.error })
        }
      } catch {
        if (!entry.cancelled) {
          await fail(command.id, 'internal-error', 'The Browser command could not be completed.')
        }
      } finally {
        if (active === entry) active = null
      }
    },
  }
}

function parseEventData(event: { data?: unknown }): unknown {
  if (typeof event.data === 'string') {
    try {
      return JSON.parse(event.data) as unknown
    } catch {
      return undefined
    }
  }
  return event.data
}

export function startBridgeConnection(options: {
  router: Pick<BridgeRouter, 'handleCommand' | 'handleCancel'> & { bindReply?: BridgeRouter['bindReply'] }
  createEventSource?: (url: string) => EventSourceLike
  fetchImpl?: typeof fetch
  routes?: typeof BRIDGE_ROUTES
}): () => void {
  const routes = options.routes ?? BRIDGE_ROUTES
  const fetchImpl =
    options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))
  const createEventSource =
    options.createEventSource ?? ((url: string) => new EventSource(url) as unknown as EventSourceLike)

  const postReply = async (message: BridgeReply): Promise<void> => {
    try {
      await fetchImpl(routes.reply, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(message),
      })
    } catch {
      // The Host may be gone; the tool call will time out on its side.
    }
  }
  options.router.bindReply?.(postReply)

  let source: EventSourceLike
  try {
    source = createEventSource(routes.events)
  } catch {
    return () => undefined
  }
  const onCommand = (event: { data?: unknown }): void => {
    const raw = parseEventData(event)
    if (raw !== undefined) void options.router.handleCommand(raw)
  }
  const onCancel = (event: { data?: unknown }): void => {
    const raw = parseEventData(event)
    if (raw !== undefined) options.router.handleCancel(raw)
  }
  source.addEventListener('command', onCommand)
  source.addEventListener('cancel', onCancel)
  return () => {
    source.removeEventListener?.('command', onCommand)
    source.removeEventListener?.('cancel', onCancel)
    source.close()
  }
}

/** Load one uploaded browser recording through the same-origin preview route. */
export async function fetchRecordingPreview(
  ref: RecordingAttachmentRef,
  signal?: AbortSignal,
): Promise<Blob> {
  if (!isRecordingAttachmentRef(ref)) throw new Error('Invalid recording reference.')
  const query = new URLSearchParams({
    attachmentId: ref.attachmentId,
    name: ref.name,
    bytes: String(ref.bytes),
  })
  const response = await fetch(`${BRIDGE_ROUTES.recording}?${query.toString()}`, {
    method: 'GET',
    headers: { accept: 'video/webm' },
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) throw new Error(`Recording preview failed with HTTP ${String(response.status)}.`)
  const blob = await response.blob()
  if (blob.size === 0) throw new Error('The recording preview was empty.')
  return blob.type === 'video/webm' ? blob : new Blob([blob], { type: 'video/webm' })
}
