import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createBridgeRouter,
  createTabRegistry,
  startBridgeConnection,
  type BrowserTabExecutor,
  type EventSourceLike,
  type SidebarRightLike,
} from '../../src/client/bridge'
import { BRIDGE_ROUTES, type BridgeCommand, type BridgeReply } from '../../src/shared/bridge'
import type { BridgeCommandOutcome } from '../../src/shared/bridge'
import type {
  BridgeCommandName,
  CommandArgs,
  CommandResult,
  NavigateCommandResult,
  SnapshotCommandResult,
} from '../../src/shared/tools'

const snapshotResult: SnapshotCommandResult = {
  page: {
    url: 'https://shop.example/page',
    title: 'Shop page',
    viewport: { width: 1280, height: 800, dpr: 1 },
    scroll: { x: 0, y: 0 },
    loading: false,
  },
  elements: [],
  elementsTruncated: false,
  annotations: [],
}
const navigateResult: NavigateCommandResult = {
  page: { ...snapshotResult.page, loading: false },
  ready: true,
  loading: false,
}

function resultFor(name: BridgeCommandName): CommandResult {
  return name === 'navigate' ? navigateResult : snapshotResult
}

function command(
  id: string,
  name: BridgeCommandName = 'snapshot',
  args: Record<string, unknown> = {},
  sessionId = 'session-1',
): BridgeCommand {
  return { v: 1, type: 'command', id, sessionId, name, args, timeoutMs: 5000 } as BridgeCommand
}

function createSidebar(options: {
  mounted?: string
  expanded?: boolean
  onOpen?: (kind: string, params?: { params?: Record<string, unknown>; revealIfOpened?: boolean }) => void
} = {}) {
  const state = { mounted: options.mounted ?? 'session-1', expanded: options.expanded ?? true }
  const calls = { toggle: 0, focus: [] as string[], open: [] as Array<{ kind: string; options: unknown }> }
  const sidebar: SidebarRightLike = {
    mounted: { getSnapshot: () => state.mounted },
    isExpanded: () => state.expanded,
    toggleExpanded: () => {
      state.expanded = !state.expanded
      calls.toggle += 1
    },
    focus: (tabId) => {
      calls.focus.push(tabId)
    },
    openTab: (kind, tabOptions) => {
      calls.open.push({ kind, options: tabOptions })
      options.onOpen?.(kind, tabOptions)
    },
  }
  return { sidebar, state, calls }
}

function createExecutor(
  overrides: Partial<BrowserTabExecutor> = {},
): { executor: BrowserTabExecutor; state: { visible: boolean; activations: number } } {
  const state = { visible: true, activations: 0 }
  const executor: BrowserTabExecutor = {
    tabId: 'tab-1',
    sessionId: 'session-1',
    isVisible: () => state.visible,
    activate: () => {
      state.activations += 1
    },
    execute: vi.fn(async (name: BridgeCommandName) => ({ ok: true as const, result: resultFor(name) })),
    ...overrides,
  }
  return { executor, state }
}

function setup() {
  const registry = createTabRegistry()
  const replies: BridgeReply[] = []
  const reply = vi.fn(async (message: BridgeReply) => {
    replies.push(message)
  })
  return { registry, replies, reply }
}

describe('client bridge router', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reveals the Browser, runs a command, and posts a typed reply', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar, state, calls } = createSidebar({ expanded: false })
    const { executor, state: executorState } = createExecutor()
    registry.register(executor)
    registry.markActive('session-1', 'tab-1')
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })

    await router.handleCommand(command('cmd-1'))

    expect(calls.toggle).toBe(1)
    expect(state.expanded).toBe(true)
    expect(calls.focus).toEqual(['tab-1'])
    expect(executorState.activations).toBe(1)
    expect(executor.execute).toHaveBeenCalledWith(
      'snapshot',
      { includeText: true, maxElements: 40, maxTextLength: 1500 },
      expect.any(AbortSignal),
    )
    expect(replies).toEqual([{ v: 1, id: 'cmd-1', ok: true, result: snapshotResult }])
    expect(router.isBusy()).toBe(false)
  })

  it('chooses the most recently active tab and ignores unmounted sessions', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar, state } = createSidebar()
    const first = createExecutor()
    const second = createExecutor({ tabId: 'tab-2' })
    registry.register(first.executor)
    registry.register(second.executor)
    registry.markActive('session-1', 'tab-1')
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })

    await router.handleCommand(command('cmd-1'))
    registry.markActive('session-1', 'tab-2')
    await router.handleCommand(command('cmd-2'))
    expect(first.executor.execute).toHaveBeenCalledTimes(1)
    expect(second.executor.execute).toHaveBeenCalledTimes(1)

    state.mounted = 'session-2'
    await router.handleCommand(command('cmd-3'))
    expect(first.executor.execute).toHaveBeenCalledTimes(1)
    expect(second.executor.execute).toHaveBeenCalledTimes(1)
    expect(replies).toHaveLength(2)
  })

  it('keeps the same tab id distinct across sessions', async () => {
    const { registry, reply } = setup()
    const { sidebar, state } = createSidebar()
    const first = createExecutor({ sessionId: 'session-1', tabId: 'tab-1' })
    const second = createExecutor({ sessionId: 'session-2', tabId: 'tab-1' })
    registry.register(first.executor)
    registry.register(second.executor)
    registry.markActive('session-1', 'tab-1')
    registry.markActive('session-2', 'tab-1')
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })

    await router.handleCommand(command('cmd-1', 'snapshot', {}, 'session-1'))
    expect(first.executor.execute).toHaveBeenCalledTimes(1)
    expect(second.executor.execute).not.toHaveBeenCalled()

    state.mounted = 'session-2'
    await router.handleCommand(command('cmd-2', 'snapshot', {}, 'session-2'))
    expect(first.executor.execute).toHaveBeenCalledTimes(1)
    expect(second.executor.execute).toHaveBeenCalledTimes(1)
  })

  it('opens a Browser tab for navigate open when none exists', async () => {
    const { registry, replies, reply } = setup()
    let executor: BrowserTabExecutor | undefined
    const { sidebar, state, calls } = createSidebar({
      expanded: false,
      onOpen: () => {
        executor = createExecutor().executor
        registry.register(executor)
      },
    })
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply, openWaitMs: 5000 })

    await router.handleCommand(
      command('cmd-open', 'navigate', { action: 'open', url: 'https://shop.example/page' }),
    )

    expect(state.expanded).toBe(true)
    expect(calls.open).toEqual([{ kind: 'browser', options: { revealIfOpened: false } }])
    expect(executor).toBeDefined()
    expect(calls.focus).toEqual(['tab-1'])
    expect(executor!.execute).toHaveBeenCalledWith(
      'navigate',
      { action: 'open', url: 'https://shop.example/page' },
      expect.any(AbortSignal),
    )
    expect(replies).toEqual([{ v: 1, id: 'cmd-open', ok: true, result: navigateResult }])
  })

  it('replies browser-not-open when the opened tab never registers', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar } = createSidebar({ expanded: true })
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply, openWaitMs: 5000 })
    const pending = router.handleCommand(
      command('cmd-open', 'navigate', { action: 'open', url: 'https://shop.example/page' }),
    )
    await vi.advanceTimersByTimeAsync(5000)
    await pending
    expect(replies).toEqual([
      {
        v: 1,
        id: 'cmd-open',
        ok: false,
        error: expect.objectContaining({ code: 'browser-not-open' }),
      },
    ])
    expect(router.isBusy()).toBe(false)
  })

  it('rejects an invalid navigate URL before opening a tab', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar, calls } = createSidebar()
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })
    await router.handleCommand(
      command('cmd-bad', 'navigate', { action: 'open', url: 'javascript:alert(1)' }),
    )
    expect(calls.open).toHaveLength(0)
    expect(replies).toEqual([
      {
        v: 1,
        id: 'cmd-bad',
        ok: false,
        error: expect.objectContaining({ code: 'invalid-url' }),
      },
    ])
  })

  it('replies browser-not-open for other commands and browser-hidden when focus cannot reveal', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar } = createSidebar()
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })
    await router.handleCommand(command('cmd-missing'))
    expect(replies[0]).toMatchObject({ v: 1, id: 'cmd-missing', ok: false, error: { code: 'browser-not-open' } })

    const hidden = createExecutor({ isVisible: () => false })
    registry.register(hidden.executor)
    await router.handleCommand(command('cmd-hidden'))
    expect(replies[1]).toMatchObject({ v: 1, id: 'cmd-hidden', ok: false, error: { code: 'browser-hidden' } })
    expect(hidden.executor.execute).not.toHaveBeenCalled()
  })

  it('returns browser-busy while another command is pending', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar } = createSidebar()
    let resolveExecution: ((value: BridgeCommandOutcome) => void) | undefined
    const { executor } = createExecutor({
      execute: vi.fn(
        () =>
          new Promise<BridgeCommandOutcome>((resolve) => {
            resolveExecution = resolve
          }),
      ),
    })
    registry.register(executor)
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })

    const first = router.handleCommand(command('cmd-1'))
    const second = router.handleCommand(command('cmd-2'))
    await second
    expect(replies).toEqual([
      { v: 1, id: 'cmd-2', ok: false, error: expect.objectContaining({ code: 'browser-busy' }) },
    ])
    expect(router.isBusy()).toBe(true)
    resolveExecution!({ ok: true, result: snapshotResult })
    await first
    expect(replies[1]).toMatchObject({ v: 1, id: 'cmd-1', ok: true })
    expect(router.isBusy()).toBe(false)
  })

  it('aborts on cancel without posting a late reply and releases the lock', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar } = createSidebar()
    let signal: AbortSignal | undefined
    const { executor } = createExecutor({
      execute: vi.fn(
        (_name, _args, commandSignal) =>
          new Promise<BridgeCommandOutcome>((resolve) => {
            signal = commandSignal
            commandSignal.addEventListener('abort', () =>
              resolve({ ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }),
            )
          }),
      ),
    })
    registry.register(executor)
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })

    const pending = router.handleCommand(command('cmd-1'))
    await Promise.resolve()
    expect(router.isBusy()).toBe(true)
    router.handleCancel({ v: 1, type: 'cancel', id: 'cmd-1' })
    expect(signal?.aborted).toBe(true)
    await pending
    expect(replies).toHaveLength(0)
    expect(router.isBusy()).toBe(false)
  })

  it('maps thrown execution failures to internal-error', async () => {
    const { registry, replies, reply } = setup()
    const { sidebar } = createSidebar()
    const { executor } = createExecutor({
      execute: vi.fn(async () => {
        throw new Error('boom')
      }),
    })
    registry.register(executor)
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply })
    await router.handleCommand(command('cmd-1'))
    expect(replies).toEqual([
      { v: 1, id: 'cmd-1', ok: false, error: expect.objectContaining({ code: 'internal-error' }) },
    ])
    expect(router.isBusy()).toBe(false)
  })
})

class FakeEventSource implements EventSourceLike {
  readonly listeners = new Map<string, (event: { data?: unknown }) => void>()
  readonly close = vi.fn()

  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    this.listeners.set(type, listener)
  }

  removeEventListener(type: string): void {
    this.listeners.delete(type)
  }

  emit(type: string, data: unknown): void {
    this.listeners.get(type)?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 20; index += 1) await Promise.resolve()
}

describe('client bridge connection', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('connects to the events route, dispatches commands, posts replies, and closes', async () => {
    const registry = createTabRegistry()
    const { executor } = createExecutor()
    registry.register(executor)
    const router = createBridgeRouter({
      sidebarRight: createSidebar().sidebar,
      registry,
      reply: async () => undefined,
    })
    const source = new FakeEventSource()
    const urls: string[] = []
    const fetchImpl = vi.fn(async () => ({ ok: true }) as Response)
    const dispose = startBridgeConnection({
      router,
      createEventSource: (url) => {
        urls.push(url)
        return source
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(urls).toEqual([BRIDGE_ROUTES.events])

    source.emit('command', command('cmd-1'))
    await settle()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(BRIDGE_ROUTES.reply)
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'content-type': 'application/json' })
    expect(JSON.parse(String(init.body))).toEqual({ v: 1, id: 'cmd-1', ok: true, result: snapshotResult })

    dispose()
    expect(source.close).toHaveBeenCalledTimes(1)
  })

  it('dispatches cancel and remains quiet when the reply transport fails', async () => {
    const registry = createTabRegistry()
    const { sidebar } = createSidebar()
    let signal: AbortSignal | undefined
    const { executor } = createExecutor({
      execute: vi.fn(
        (_name, _args, commandSignal) =>
          new Promise<BridgeCommandOutcome>((resolve) => {
            signal = commandSignal
            commandSignal.addEventListener('abort', () =>
              resolve({ ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }),
            )
          }),
      ),
    })
    registry.register(executor)
    const router = createBridgeRouter({ sidebarRight: sidebar, registry, reply: async () => undefined })
    const source = new FakeEventSource()
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    })
    const dispose = startBridgeConnection({
      router,
      createEventSource: () => source,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    source.emit('command', command('cmd-1'))
    await settle()
    expect(signal).toBeDefined()
    source.emit('cancel', { v: 1, type: 'cancel', id: 'cmd-1' })
    await settle()
    expect(signal?.aborted).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
    dispose()
  })
})
