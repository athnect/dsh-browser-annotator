// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopBrowserReservationLike } from '../../src/client/guest-lease'
import { createBridgeRouter, createTabRegistry, type SidebarRightLike } from '../../src/client/bridge'
import type { BridgeCommand, BridgeReply } from '../../src/shared/bridge'
import {
  FAILING_URL,
  INITIAL_URL,
  PAGE_TWO_URL,
  cleanupBrowserHarness,
  createBrowserHarness,
  agentState,
  browserUrl,
  makePickEvent,
  selectViaUi,
  startReady,
  type BrowserHarness,
} from './browser-harness'

const NEXT_URL = 'https://shop.example/next'

function toolCommand(
  id: string,
  name: BridgeCommand['name'],
  args: Record<string, unknown> = {},
  sessionId = 'session-1',
): BridgeCommand {
  return { v: 1, type: 'command', id, sessionId, name, args, timeoutMs: 5000 } as BridgeCommand
}

function connectToolBridge(harness: BrowserHarness) {
  const registry = createTabRegistry()
  const replies: BridgeReply[] = []
  const sidebar: SidebarRightLike = {
    mounted: { getSnapshot: () => 'session-1' },
    isExpanded: () => true,
    toggleExpanded: vi.fn(),
    focus: vi.fn(),
    openTab: (kind, options) => {
      ;(harness.openTab as unknown as (kind: string, options: unknown) => void)(kind, options)
    },
  }
  const router = createBridgeRouter({
    sidebarRight: sidebar,
    registry,
    reply: async (message) => {
      replies.push(message)
    },
    openWaitMs: 500,
  })
  harness.bridgeHandle = {
    registerTab: (executor) => registry.register(executor),
    markTabActive: (sessionId, tabId) => registry.markActive(sessionId, tabId),
  }
  return { registry, replies, sidebar, router }
}

function pickButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Pick element' }) as HTMLButtonElement
}

async function startReadyTab(harness: BrowserHarness): Promise<ReturnType<BrowserHarness['render']>> {
  const rendered = await startReady(harness, INITIAL_URL)
  await waitFor(() => {
    if (pickButton().disabled) throw new Error('waiting for picking to become available')
  })
  return rendered
}

afterEach(() => {
  cleanupBrowserHarness()
})

describe('Browser annotation runtime', () => {
  it('acquires a plugin-scoped guest and configures the webview', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    expect(harness.bridge.acquire).toHaveBeenCalledWith('dsh-browser-annotator:cwd:/mock/workspace')
    const view = harness.views[0]!
    expect(view.getAttribute('name')).toBe('lease-1')
    expect(view.getAttribute('partition')).toBe('persist:annotator-test-1')
    expect(view.hasAttribute('allowpopups')).toBe(true)
    expect(view.getAttribute('data-sidebar-browser-frame')).toBe('webview')
    expect(view.clearHistory).toHaveBeenCalledTimes(1)
  })

  it('keeps the batch when the composer rejects the quote', async () => {
    const harness = createBrowserHarness({ insertQuoteResult: false })
    await startReadyTab(harness)
    const card = await selectViaUi(harness)
    const comment = within(card).getByLabelText('Comment')
    fireEvent.change(comment, { target: { value: 'Make the button wider.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to prompt' }))

    await waitFor(() => {
      screen.getByText('The composer did not accept the quote.')
    })
    expect(harness.inputActions.insertQuote).toHaveBeenCalledTimes(1)
    const [context, summary] = harness.inputActions.insertQuote.mock.calls[0] as [
      string,
      { label: string; title: string; body: string },
    ]
    expect(context).toContain('Browser selection context (v1).')
    expect(context).toContain('User comment: "Make the button wider."')
    expect(summary).toMatchObject({ label: 'Page selection', title: 'Checkout', body: '1 item' })
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('sends the batch and clears it only after the prompt succeeds', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))

    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    const [content, mode, signal] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; text?: string }>,
      string,
      AbortSignal | undefined,
    ]
    expect(mode).toBe('queue')
    expect(content).toHaveLength(1)
    expect(content[0]?.type).toBe('text')
    expect(content[0]?.text).toContain('Browser selection context (v1).')
    expect(signal).toBe(harness.tab.signal)
    await waitFor(() => {
      screen.getByText('Sent to the session.')
      screen.getByText('Nothing selected yet. Pick an element or drag a region on the page.')
    })
  })

  it('keeps the batch when screenshot capture fails', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    harness.views[0]!.captureFails = true
    fireEvent.click(screen.getByLabelText('Include screenshot'))
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))

    await waitFor(() => {
      screen.getByText('The screenshot could not be captured.')
    })
    expect(harness.sessionPrompt).not.toHaveBeenCalled()
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('uploads the current-page screenshot and sends it with the prompt', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    fireEvent.click(screen.getByLabelText('Include screenshot'))
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))

    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(harness.fileUpload.uploadImage).toHaveBeenCalledTimes(1)
    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    expect(content[1]?.type).toBe('text')
    expect(content[1]?.text).toContain('Screenshot: attached for the current page')
    await waitFor(() => {
      screen.getByText('Sent to the session.')
    })
  })

  it('does not resend marks when a comment changes', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const card = await selectViaUi(harness)
    await waitFor(() => {
      if (harness.views[0]!.setMarksCalls === 0) throw new Error('waiting for marks')
    })
    const before = harness.views[0]!.setMarksCalls
    const comment = within(card).getByLabelText('Comment')
    fireEvent.change(comment, { target: { value: 'A new comment' } })
    await waitFor(() => {
      expect((comment as HTMLTextAreaElement).value).toBe('A new comment')
    })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 50))
    })
    expect(harness.views[0]!.setMarksCalls).toBe(before)
  })

  it('starts with a closed panel, opens on the first selection, and toggles by count', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    expect(screen.queryByRole('region', { name: 'Selections' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Selections' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    await selectViaUi(harness)
    expect(screen.getByRole('region', { name: 'Selections' })).toBeTruthy()
    const countToggle = screen.getByRole('button', { name: '1 selection' })
    expect(countToggle.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(countToggle)
    expect(screen.queryByRole('region', { name: 'Selections' })).toBeNull()
    expect(screen.getByRole('button', { name: '1 selection' }).getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '1 selection' }))
    expect(screen.getByRole('region', { name: 'Selections' })).toBeTruthy()
  })

  it('stops picking from the annotation row', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    fireEvent.click(pickButton())
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBe('element')
    })
    expect(pickButton().getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Stop picking' }))
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
    expect(pickButton().getAttribute('aria-pressed')).toBe('false')
  })

  it('disarms picking when the tab becomes hidden', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    fireEvent.click(pickButton())
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBe('element')
    })
    act(() => {
      harness.setVisible(false)
    })
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
    expect(harness.views[0]!.disarmCalls).toBeGreaterThan(0)
    expect(pickButton().getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps the guest and batch when hidden and shown again', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    const view = harness.views[0]!

    act(() => {
      harness.setVisible(false)
    })
    await waitFor(() => {
      if (view.armed !== null) throw new Error('waiting for disarm')
    })
    expect(view.isConnected).toBe(true)
    expect(screen.getAllByRole('article')).toHaveLength(1)

    act(() => {
      harness.setVisible(true)
    })
    await waitFor(() => {
      if (pickButton().disabled) throw new Error('waiting for the restored tab')
    })
    expect(harness.views).toHaveLength(1)
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('marks the tab active when it becomes visible', async () => {
    const harness = createBrowserHarness()
    const markTabActive = vi.fn()
    harness.bridgeHandle = {
      registerTab: vi.fn(() => () => undefined),
      markTabActive,
    }
    await startReadyTab(harness)
    expect(markTabActive).toHaveBeenCalledWith('session-1', 'tab-1')
    markTabActive.mockClear()
    act(() => {
      harness.setVisible(false)
    })
    expect(markTabActive).not.toHaveBeenCalled()
    act(() => {
      harness.setVisible(true)
    })
    await waitFor(() => {
      expect(markTabActive).toHaveBeenCalledWith('session-1', 'tab-1')
    })
  })

  it('opens a new Browser tab for an approved popup request', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    act(() => {
      harness.bridge.openUrl('https://shop.example/popup')
    })
    await waitFor(() => {
      expect(harness.openTab).toHaveBeenCalledTimes(1)
    })
    expect(harness.openTab).toHaveBeenCalledWith('browser', {
      params: { url: 'https://shop.example/popup' },
      revealIfOpened: false,
    })
  })

  it('releases the lease exactly once when the tab closes', async () => {
    const harness = createBrowserHarness()
    const rendered = await startReadyTab(harness)
    expect(harness.bridge.release).not.toHaveBeenCalled()
    rendered.unmount()
    await waitFor(() => {
      expect(harness.bridge.release).toHaveBeenCalledTimes(1)
    })
    expect(harness.bridge.release).toHaveBeenCalledWith('lease-1')
  })

  it('releases a pending acquisition when the tab signal aborts', async () => {
    const harness = createBrowserHarness()
    let resolveAcquire: ((reservation: DesktopBrowserReservationLike) => void) | null = null
    const pending = new Promise<DesktopBrowserReservationLike>((resolve) => {
      resolveAcquire = resolve
    })
    harness.bridge.acquire.mockImplementation(() => pending)
    const rendered = harness.render()
    await waitFor(() => {
      expect(harness.bridge.acquire).toHaveBeenCalledTimes(1)
    })

    act(() => {
      harness.abortController.abort()
    })
    await act(async () => {
      resolveAcquire!({ lease: 'lease-pending', partition: 'persist:pending' })
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(harness.bridge.release).toHaveBeenCalledWith('lease-pending')
    })
    expect(harness.bridge.release).toHaveBeenCalledTimes(1)
    expect(harness.views).toHaveLength(0)
    rendered.unmount()
    expect(harness.bridge.release).toHaveBeenCalledTimes(1)
  })

  it('shows a retry notice when injection fails and recovers on retry', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    view.failInjection = true
    act(() => {
      view.emitPageNavigation(FAILING_URL)
    })
    const alert = await waitFor(() => screen.getByRole('alert'), { timeout: 4000 })
    expect(
      within(alert).getByText('The annotator did not finish starting on this page. Try Retry.'),
    ).toBeTruthy()
    expect(pickButton().disabled).toBe(true)

    view.failInjection = false
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(
      () => {
        if (pickButton().disabled) throw new Error('waiting for retry injection')
      },
      { timeout: 4000 },
    )
  })

  it('allows Go to navigate after injection failed', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    view.failInjection = true
    act(() => {
      view.emitPageNavigation(FAILING_URL)
    })
    await waitFor(() => screen.getByRole('alert'), { timeout: 4000 })

    fireEvent.change(screen.getByLabelText('Page URL'), { target: { value: NEXT_URL } })
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    await waitFor(() => {
      expect(view.loadURLs).toContain(NEXT_URL)
    })
  })

  it('ignores a stale probe that resolves after navigation', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    view.deferProbes = 1
    act(() => {
      view.emitPageNavigation(FAILING_URL)
    })
    await waitFor(() => {
      if (view.pendingProbes.length !== 1) throw new Error('waiting for the deferred probe')
    })

    act(() => {
      view.emitPageNavigation(PAGE_TWO_URL)
    })
    await waitFor(
      () => {
        if (pickButton().disabled) throw new Error('waiting for the new page injection')
      },
      { timeout: 4000 },
    )
    expect(screen.queryByRole('alert')).toBeNull()

    act(() => {
      view.pendingProbes[0]!(0)
    })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 50))
    })
    expect(pickButton().disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(view.injected).toBe(true)
  })

  it('labels selections from another page', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    expect(screen.queryByText('Other page')).toBeNull()

    act(() => {
      harness.views[0]!.emitPageNavigation(PAGE_TWO_URL)
    })
    await waitFor(
      () => {
        if (pickButton().disabled) throw new Error('waiting for navigation injection')
      },
      { timeout: 4000 },
    )
    await waitFor(() => {
      screen.getByText('Other page')
    })
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('routes snapshot through the tool bridge, disarms manual picking, and returns pending annotations', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    await selectViaUi(harness)
    expect(harness.views[0]!.armed).toBe('element')

    await act(async () => {
      await tools.router.handleCommand(toolCommand('cmd-snapshot', 'snapshot'))
    })
    expect(harness.views[0]!.armed).toBeNull()
    expect(pickButton().getAttribute('aria-pressed')).toBe('false')
    expect(tools.sidebar.focus).toHaveBeenCalledWith('tab-1')
    expect(tools.replies).toHaveLength(1)
    expect(tools.replies[0]).toMatchObject({
      v: 1,
      id: 'cmd-snapshot',
      ok: true,
      result: {
        page: { url: INITIAL_URL },
        annotations: [{ id: expect.any(String), label: 'button "Place order"' }],
      },
    })
  })

  it('navigates through the tool bridge and returns the new page state', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    await act(async () => {
      await tools.router.handleCommand(
        toolCommand('cmd-nav', 'navigate', { action: 'open', url: PAGE_TWO_URL }),
      )
    })
    expect(tools.replies).toHaveLength(1)
    expect(tools.replies[0]).toMatchObject({
      v: 1,
      id: 'cmd-nav',
      ok: true,
      result: { page: { url: PAGE_TWO_URL }, ready: true, loading: false },
    })
    expect(browserUrl()).toBe(PAGE_TWO_URL)
    expect(agentState()).toBe('ready')
  })

  it('completes an interactive tool pick, adds it to the batch, and returns it', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-pick', 'annotate', { mode: 'region', comment: 'Agent region' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'region') throw new Error('waiting for interactive arm')
    })
    expect(screen.getByText('An agent requested a selection; choose an element or region on the page.')).toBeTruthy()
    harness.views[0]!.queue.push(
      makePickEvent({
        scope: 'region',
        element: undefined,
        region: { text: 'Region text' },
        label: 'Region 100x40',
      }),
    )
    await act(async () => {
      await pending
    })
    expect(tools.replies[0]).toMatchObject({
      v: 1,
      id: 'cmd-pick',
      ok: true,
      result: {
        pendingCount: 1,
        selection: { scope: 'region', comment: 'Agent region' },
      },
    })
    expect(screen.getAllByRole('article')).toHaveLength(1)
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('cancels an interactive tool pick without leaving stale UI or a reply', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-cancel', 'annotate', { mode: 'element', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'element') throw new Error('waiting for interactive arm')
    })
    tools.router.handleCancel({ v: 1, type: 'cancel', id: 'cmd-cancel' })
    await act(async () => {
      await pending
    })
    expect(tools.replies).toHaveLength(0)
    expect(screen.queryByText('An agent requested a selection; choose an element or region on the page.')).toBeNull()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('resolves an interactive tool pick as browser-hidden when the tab is hidden', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-hidden', 'annotate', { mode: 'element', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'element') throw new Error('waiting for interactive arm')
    })
    act(() => {
      harness.setVisible(false)
    })
    await act(async () => {
      await pending
    })
    expect(tools.replies).toEqual([
      {
        v: 1,
        id: 'cmd-hidden',
        ok: false,
        error: expect.objectContaining({ code: 'browser-hidden' }),
      },
    ])
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('cancels an interactive tool pick from Stop picking and locks pick-mode buttons', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-stop', 'annotate', { mode: 'element', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'element') throw new Error('waiting for interactive arm')
    })
    expect((screen.getByRole('button', { name: 'Pick element' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Pick region' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Stop picking' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Stop picking' }))
    await act(async () => {
      await pending
    })
    expect(tools.replies).toEqual([
      {
        v: 1,
        id: 'cmd-stop',
        ok: false,
        error: expect.objectContaining({ code: 'cancelled' }),
      },
    ])
    expect(screen.queryByText('An agent requested a selection; choose an element or region on the page.')).toBeNull()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('cancels an interactive tool pick when the guest crashes', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-crash', 'annotate', { mode: 'element', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'element') throw new Error('waiting for interactive arm')
    })
    act(() => {
      harness.views[0]!.emitCrash()
    })
    await act(async () => {
      await pending
    })
    expect(tools.replies).toEqual([
      {
        v: 1,
        id: 'cmd-crash',
        ok: false,
        error: expect.objectContaining({ code: 'cancelled' }),
      },
    ])
    expect(screen.queryByText('An agent requested a selection; choose an element or region on the page.')).toBeNull()
  })

  it('cancels an interactive tool pick before Send now sends the existing batch', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    await selectViaUi(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-send-pick', 'annotate', { mode: 'region', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'region') throw new Error('waiting for interactive arm')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await act(async () => {
      await pending
    })
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(tools.replies).toEqual([
      {
        v: 1,
        id: 'cmd-send-pick',
        ok: false,
        error: expect.objectContaining({ code: 'cancelled' }),
      },
    ])
    await waitFor(() => {
      screen.getByText('Sent to the session.')
      screen.getByText('Nothing selected yet. Pick an element or drag a region on the page.')
    })
    expect(screen.queryByText('An agent requested a selection; choose an element or region on the page.')).toBeNull()
  })

  it('disarms in-page navigation without resetting the page agent', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    fireEvent.click(pickButton())
    await waitFor(() => {
      expect(view.armed).toBe('element')
    })
    const disarmsBefore = view.disarmCalls
    act(() => {
      view.emitInPageNavigation(PAGE_TWO_URL, 'Cart')
    })
    await waitFor(() => {
      expect(view.armed).toBeNull()
    })
    expect(view.disarmCalls).toBeGreaterThan(disarmsBefore)
    expect(agentState()).toBe('ready')
    expect(view.injected).toBe(true)
    expect(browserUrl()).toBe(PAGE_TWO_URL)
    await waitFor(() => {
      if (pickButton().disabled) throw new Error('waiting for in-page navigation')
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('completes navigate commands that resolve through in-page navigation', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const view = harness.views[0]!
    const hashUrl = `${INITIAL_URL}#section`
    view.loadURL = vi.fn(async (nextUrl: string) => {
      view.loadURLs.push(nextUrl)
      view.emitInPageNavigation(nextUrl)
    })
    await act(async () => {
      await tools.router.handleCommand(
        toolCommand('cmd-hash', 'navigate', { action: 'open', url: hashUrl }),
      )
    })
    expect(tools.replies[0]).toMatchObject({
      v: 1,
      id: 'cmd-hash',
      ok: true,
      result: { page: { url: hashUrl }, ready: true, loading: false },
    })

    view.canGoBack = () => true
    view.goBack = vi.fn(() => {
      view.emitInPageNavigation(PAGE_TWO_URL)
    })
    await act(async () => {
      await tools.router.handleCommand(toolCommand('cmd-back', 'navigate', { action: 'back' }))
    })
    expect(tools.replies[1]).toMatchObject({
      v: 1,
      id: 'cmd-back',
      ok: true,
      result: { page: { url: PAGE_TWO_URL }, ready: true, loading: false },
    })
  })

  it('clicks through native input when the webview supports it and falls back otherwise', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const view = harness.views[0]!
    view.sendInputEvent = vi.fn(async () => {})
    view.insertText = vi.fn(async () => {})

    await act(async () => {
      await tools.router.handleCommand(toolCommand('cmd-click', 'click', { ref: 'e1' }))
    })
    expect(tools.replies[0]).toMatchObject({
      v: 1,
      id: 'cmd-click',
      ok: true,
      result: { via: 'native', target: { ref: 'e1' } },
    })
    const events = view.sendInputEvent.mock.calls.map((call) => call[0]) as Array<Record<string, unknown>>
    expect(events.map((event) => event.type)).toEqual(['mouseMove', 'mouseDown', 'mouseUp'])
    expect(events[1]).toMatchObject({ x: 60, y: 40, button: 'left', clickCount: 1 })

    view.sendInputEvent = undefined
    view.insertText = undefined
    await act(async () => {
      await tools.router.handleCommand(toolCommand('cmd-click-fallback', 'click', { ref: 'e1' }))
    })
    expect(tools.replies[1]).toMatchObject({
      v: 1,
      id: 'cmd-click-fallback',
      ok: true,
      result: { via: 'dom', target: { ref: 'e1' } },
    })
  })
})
