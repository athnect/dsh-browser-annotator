import { describe, expect, it, vi } from 'vitest'
import {
  BrowserCommandFailure,
  createBrowserCommandHandler,
  type BrowserCommandDeps,
} from '../../src/client/browser-commands'
import { LIMITS, type PendingSelection, type RawSelection } from '../../src/shared/contract'
import type {
  AgentRunCommand,
  AgentRunOutcome,
  AnnotationSummary,
  BrowserError,
  CommandArgs,
} from '../../src/shared/tools'

const rect = { x: 10, y: 20, width: 100, height: 40 }
const pageState = {
  url: 'https://shop.example/page',
  title: 'Shop page',
  viewport: { width: 1280, height: 800, dpr: 1 },
  scroll: { x: 0, y: 0 },
  loading: false,
}
const rawSelection: RawSelection = {
  scope: 'element',
  rect,
  documentRect: rect,
  page: { url: pageState.url, title: pageState.title, viewport: pageState.viewport },
  element: { tag: 'button', locators: [{ kind: 'testid', value: 'save', unique: true }], name: 'Save' },
  label: 'button "Save"',
}
const pending = (overrides: Partial<PendingSelection> = {}): PendingSelection => ({
  ...rawSelection,
  id: 'sel-1',
  order: 1,
  capturedAt: '2026-12-16T00:00:00.000Z',
  comment: '',
  ...overrides,
})
const summary = (overrides: Partial<AnnotationSummary> = {}): AnnotationSummary => ({
  id: 'sel-1',
  order: 1,
  scope: 'element',
  label: 'button "Save"',
  pageTitle: 'Shop page',
  pageUrl: 'https://shop.example/page',
  comment: '',
  capturedAt: '2026-12-16T00:00:00.000Z',
  locatorCount: 1,
  ...overrides,
})

function setup(overrides: Partial<BrowserCommandDeps> = {}) {
  const batchItems: PendingSelection[] = []
  const batch = {
    list: vi.fn(() => batchItems),
    add: vi.fn((raw: RawSelection, comment: string) => {
      if (batchItems.length >= LIMITS.maxItems) {
        return { ok: false as const, error: { code: 'selection-limit' as const, message: 'Selection limit reached (12).' } }
      }
      const item = pending({
        ...raw,
        ...(raw.scope === 'region' ? { element: undefined } : {}),
        id: `sel-${batchItems.length + 1}`,
        order: batchItems.length + 1,
        comment,
      })
      batchItems.push(item)
      return { ok: true as const, selection: item, pendingCount: batchItems.length }
    }),
    remove: vi.fn((id: string) => {
      const index = batchItems.findIndex((item) => item.id === id)
      if (index === -1) return false
      batchItems.splice(index, 1)
      return true
    }),
    clear: vi.fn(() => {
      batchItems.length = 0
    }),
    summaries: vi.fn(() =>
      batchItems.map((item) => summary({ id: item.id, order: item.order, comment: item.comment })),
    ),
  }
  const deps: BrowserCommandDeps = {
    sessionId: 'session-1',
    tabId: 'tab-1',
    isVisible: () => true,
    activate: vi.fn(),
    page: () => pageState,
    navigate: vi.fn(async () => ({ ...pageState, ready: true })),
    ensureAgent: vi.fn(async () => true),
    runAgent: vi.fn(async () => ({ ok: false as const, error: { code: 'internal-error' as const, message: 'unused' } })),
    batch,
    pickInteractive: vi.fn(),
    ...overrides,
  }
  return { deps, batch, batchItems }
}

function snapshotOutcome(): AgentRunOutcome {
  return {
    ok: true,
    action: 'snapshot',
    page: {
      url: pageState.url,
      title: pageState.title,
      viewport: pageState.viewport,
      scroll: pageState.scroll,
    },
    text: 'Shop page text',
    elements: [{ ref: 'e1', tag: 'button', name: 'Save', rect, disabled: false }],
    elementsTruncated: false,
  }
}

async function execute(
  deps: BrowserCommandDeps,
  name: Parameters<ReturnType<typeof createBrowserCommandHandler>['execute']>[0],
  args: CommandArgs,
  signal = new AbortController().signal,
) {
  return createBrowserCommandHandler(deps).execute(name, args, signal)
}

describe('Browser command handler core', () => {
  it('validates navigation and maps load/agent failures', async () => {
    const { deps } = setup()
    const ok = await execute(deps, 'navigate', { action: 'open', url: pageState.url })
    expect(ok).toEqual({
      ok: true,
      result: { page: pageState, ready: true, loading: false },
    })
    expect(deps.navigate).toHaveBeenCalledWith({ action: 'open', url: pageState.url }, expect.any(AbortSignal))

    const timeout = setup({
      navigate: vi.fn(async () => {
        throw new BrowserCommandFailure('navigation-timeout', 'The page did not finish loading.')
      }),
    })
    expect(await execute(timeout.deps, 'navigate', { action: 'reload', url: undefined })).toMatchObject({
      ok: false,
      error: { code: 'navigation-timeout' },
    })

    const failed = setup({
      navigate: vi.fn(async () => ({ ...pageState, error: 'Load failed.', ready: false })),
    })
    expect(await execute(failed.deps, 'navigate', { action: 'reload', url: undefined })).toMatchObject({
      ok: false,
      error: { code: 'navigation-failed' },
    })

    const notReady = setup({
      navigate: vi.fn(async () => ({ ...pageState, ready: false })),
    })
    expect(await execute(notReady.deps, 'navigate', { action: 'reload', url: undefined })).toMatchObject({
      ok: false,
      error: { code: 'agent-unavailable' },
    })

    const thrown = setup({
      navigate: vi.fn(async () => {
        throw new Error('network died')
      }),
    })
    expect(await execute(thrown.deps, 'navigate', { action: 'open', url: pageState.url })).toMatchObject({
      ok: false,
      error: { code: 'navigation-failed' },
    })
  })

  it('merges snapshot annotations and rejects malformed agent output', async () => {
    const { deps, batchItems } = setup()
    batchItems.push(pending())
    deps.runAgent = vi.fn(async () => snapshotOutcome())
    const result = await execute(deps, 'snapshot', { includeText: true, maxElements: 40, maxTextLength: 1500 })
    expect(result).toMatchObject({
      ok: true,
      result: {
        page: pageState,
        text: 'Shop page text',
        elements: [{ ref: 'e1', name: 'Save' }],
        elementsTruncated: false,
        annotations: [{ id: 'sel-1' }],
      },
    })
    expect(deps.ensureAgent).toHaveBeenCalledWith(3000, expect.any(AbortSignal))

    const malformed = setup({
      runAgent: vi.fn(async () => ({ ok: true, action: 'snapshot', page: {}, elements: [] }) as unknown as AgentRunOutcome),
    })
    expect(await execute(malformed.deps, 'snapshot', { includeText: true, maxElements: 40, maxTextLength: 1500 })).toMatchObject({
      ok: false,
      error: { code: 'internal-error' },
    })

    const unavailable = setup({ ensureAgent: vi.fn(async () => false) })
    expect(await execute(unavailable.deps, 'snapshot', { includeText: true, maxElements: 40, maxTextLength: 1500 })).toMatchObject({
      ok: false,
      error: { code: 'agent-unavailable' },
    })
  })

  it('adds ref and region annotations, enforcing capacity and comment caps', async () => {
    const { deps, batch, batchItems } = setup()
    deps.runAgent = vi.fn(async (command: AgentRunCommand): Promise<AgentRunOutcome> =>
      command.action === 'annotate_ref'
        ? { ok: true, action: 'annotate_ref', selection: rawSelection }
        : {
            ok: true,
            action: 'annotate_region',
            selection: { ...rawSelection, scope: 'region', element: undefined, region: { text: 'Region' }, label: 'Region 10x10' },
          },
    )
    const ref = await execute(deps, 'annotate', {
      target: { ref: 'e1' },
      mode: 'element',
      comment: 'x'.repeat(LIMITS.maxCommentLength + 20),
    })
    expect(ref).toMatchObject({ ok: true, result: { pendingCount: 1, selection: { comment: 'x'.repeat(LIMITS.maxCommentLength) } } })
    expect(batch.add).toHaveBeenCalledWith(rawSelection, 'x'.repeat(LIMITS.maxCommentLength))

    const region = await execute(deps, 'annotate', {
      target: { rect },
      mode: 'region',
      comment: 'Region note',
    })
    expect(region).toMatchObject({ ok: true, result: { pendingCount: 2 } })
    expect(deps.runAgent).toHaveBeenLastCalledWith({ action: 'annotate_region', rect }, expect.any(AbortSignal))

    const full = setup()
    full.batchItems.push(...Array.from({ length: LIMITS.maxItems }, (_, index) => pending({ id: `s${index}`, order: index + 1 })))
    full.deps.runAgent = vi.fn(async () => snapshotOutcome())
    const rejected = await execute(full.deps, 'annotate', { target: { ref: 'e1' }, mode: 'element', comment: '' })
    expect(rejected).toMatchObject({ ok: false, error: { code: 'selection-limit' } })
    expect(full.deps.runAgent).not.toHaveBeenCalled()

    batchItems.length = 0
    expect(batch.list).toBeDefined()
  })

  it('lists, removes, clears, and budget-caps annotations', async () => {
    const { deps, batchItems } = setup()
    batchItems.push(pending({ id: 'sel-1' }))
    expect(await execute(deps, 'annotations', { action: 'list', detail: 'summary' })).toMatchObject({
      ok: true,
      result: { count: 1, items: [{ id: 'sel-1' }] },
    })
    expect(await execute(deps, 'annotations', { action: 'list', detail: 'full' })).toMatchObject({
      ok: true,
      result: { count: 1, items: [{ id: 'sel-1', scope: 'element' }] },
    })
    expect(await execute(deps, 'annotations', { action: 'remove', id: 'missing', detail: 'summary' })).toMatchObject({
      ok: false,
      error: { code: 'not-found' },
    })
    expect(await execute(deps, 'annotations', { action: 'remove', id: 'sel-1', detail: 'summary' })).toMatchObject({
      ok: true,
      result: { count: 0, items: [] },
    })

    const huge = setup()
    huge.batchItems.push(
      ...Array.from({ length: LIMITS.maxItems }, (_, index) => ({
        ...pending({ id: `big-${index}`, order: index + 1 }),
        extra: 'x'.repeat(6000),
      })),
    )
    const capped = await execute(huge.deps, 'annotations', { action: 'list', detail: 'full' })
    expect(capped).toMatchObject({
      ok: true,
      result: { count: LIMITS.maxItems, truncated: true },
    })
    expect(capped.ok && 'result' in capped && Array.isArray((capped.result as any).items) && (capped.result as any).items[0]?.id).toBe('big-0')

    huge.batchItems.push(pending({ id: 'tmp', order: 14 }))
    expect(await execute(huge.deps, 'annotations', { action: 'clear', detail: 'summary' })).toEqual({
      ok: true,
      result: { count: 0, items: [] },
    })
  })

  it('supports interactive picks, cancellation, hiding, timeouts, and failures', async () => {
    const success = setup()
    success.deps.pickInteractive = vi.fn(async () => ({
      ok: true as const,
      selection: pending(),
      pendingCount: 1,
    }))
    expect(await execute(success.deps, 'annotate', { target: undefined, mode: 'element', comment: 'Later' })).toMatchObject({
      ok: true,
      result: { pendingCount: 1 },
    })
    expect(success.deps.pickInteractive).toHaveBeenCalledWith('element', 'Later', expect.any(AbortSignal))

    for (const reason of ['cancelled', 'browser-hidden'] as const) {
      const pendingPick = setup()
      let started: (() => void) | undefined
      const gate = new Promise<void>((resolve) => {
        started = resolve
      })
      pendingPick.deps.pickInteractive = vi.fn(
        (_mode: 'element' | 'region', _comment: string, signal: AbortSignal) =>
          new Promise<{ ok: true; selection: PendingSelection; pendingCount: number } | { ok: false; error: BrowserError }>((resolve) => {
            started!()
            signal.addEventListener('abort', () =>
              resolve({ ok: false, error: { code: 'cancelled', message: 'Cancelled.' } }),
            )
          }),
      )
      const handler = createBrowserCommandHandler(pendingPick.deps)
      const promise = handler.execute('annotate', { target: undefined, mode: 'element', comment: '' }, new AbortController().signal)
      await gate
      handler.cancelPending(reason)
      expect(await promise).toMatchObject({
        ok: false,
        error: { code: reason === 'browser-hidden' ? 'browser-hidden' : 'cancelled' },
      })
    }

    const timeout = setup({
      pickInteractive: vi.fn(async () => ({
        ok: false as const,
        error: { code: 'timeout' as const, message: 'The pick timed out.' },
      })),
    })
    expect(await execute(timeout.deps, 'annotate', { target: undefined, mode: 'region', comment: '' })).toMatchObject({
      ok: false,
      error: { code: 'timeout' },
    })

    const outer = setup()
    outer.deps.isVisible = () => false
    expect(await execute(outer.deps, 'annotate', { target: undefined, mode: 'element', comment: '' })).toMatchObject({
      ok: false,
      error: { code: 'browser-hidden' },
    })
  })

  it('maps thrown errors and rejects malformed results', async () => {
    const thrown = setup({
      runAgent: vi.fn(async () => {
        throw new Error('page crashed')
      }),
    })
    expect(await execute(thrown.deps, 'snapshot', { includeText: true, maxElements: 40, maxTextLength: 1500 })).toMatchObject({
      ok: false,
      error: { code: 'agent-unavailable' },
    })

    const malformed = setup()
    malformed.deps.pickInteractive = vi.fn(async () => ({
      ok: true as const,
      selection: { bad: true } as unknown as PendingSelection,
      pendingCount: 1,
    }))
    expect(await execute(malformed.deps, 'annotate', { target: undefined, mode: 'element', comment: '' })).toMatchObject({
      ok: false,
      error: { code: 'internal-error' },
    })

    const aborted = new AbortController()
    aborted.abort()
    const { deps } = setup()
    expect(await execute(deps, 'navigate', { action: 'reload', url: undefined }, aborted.signal)).toMatchObject({
      ok: false,
      error: { code: 'cancelled' },
    })
  })
})
