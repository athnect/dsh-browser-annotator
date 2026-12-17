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
const ANNOTATE = 'Annotate page'
const CLOSE_MODE = 'Close annotation mode'
const CLOSE_OVERLAY = 'Close annotations'
const DRAW = 'Draw'
const RECTANGLE = 'Rectangle'
const TEXT_TOOL = 'Text'
const POINTER_TOOL = 'Select elements or drag a region'
const CLEAR_ANNOTATIONS = 'Clear annotations and attachments'
const SEND_FEEDBACK = 'Send feedback'
const PROMPT_LABEL = 'Tell the agent what to change'
const CAPTURE_SCREENSHOT = 'Capture screenshot'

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

function rootElement(): HTMLElement {
  const root = document.querySelector('.dsh-browser-annotator-root')
  if (root === null) throw new Error('missing annotator root')
  return root as HTMLElement
}

function rootAttribute(name: string): string {
  return rootElement().getAttribute(name) ?? ''
}

function toggleButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: new RegExp(`^(${ANNOTATE}|${CLOSE_MODE})$`) }) as HTMLButtonElement
}

function promptInput(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: PROMPT_LABEL }) as HTMLTextAreaElement
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: SEND_FEEDBACK }) as HTMLButtonElement
}

function toolButton(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

async function startReadyTab(harness: BrowserHarness): Promise<ReturnType<BrowserHarness['render']>> {
  const rendered = await startReady(harness, INITIAL_URL)
  await waitFor(() => {
    if (toggleButton().disabled) throw new Error('waiting for the annotation control')
  })
  return rendered
}

async function openFeedback(harness: BrowserHarness): Promise<void> {
  fireEvent.click(toggleButton())
  await waitFor(() => {
    if (rootAttribute('data-feedback-open') !== 'true') throw new Error('waiting for the feedback overlay')
    if (harness.views[0]?.armed !== 'element') throw new Error('waiting for pointer mode')
  })
}

async function waitForCounts(selection: number, visual: number): Promise<void> {
  await waitFor(() => {
    if (rootAttribute('data-selection-count') !== String(selection)) {
      throw new Error(`waiting for selection count ${selection}`)
    }
    if (rootAttribute('data-visual-count') !== String(visual)) {
      throw new Error(`waiting for visual count ${visual}`)
    }
  })
}

afterEach(() => {
  cleanupBrowserHarness()
})

describe('Browser annotation runtime', () => {
  it('acquires a plugin-scoped guest and configures the webview', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await waitFor(() => {
      expect(harness.bridge.acquire).toHaveBeenCalledTimes(1)
    })
    expect(harness.bridge.acquire.mock.calls[0]?.[0]).toBe('dsh-browser-annotator:cwd:/mock/workspace')
    const view = harness.views[0]!
    expect(view.getAttribute('name')).toBe('lease-1')
    expect(view.getAttribute('partition')).toBe('persist:annotator-test-1')
    expect(view.hasAttribute('allowpopups')).toBe(true)
    expect(view.getAttribute('data-sidebar-browser-frame')).toBe('webview')
    expect(view.clearHistory).toHaveBeenCalledTimes(1)
    expect(toggleButton().getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('toolbar', { name: 'Annotation tools' })).toBeNull()
  })

  it('places the annotation toggle beside Go in the URL bar', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const bar = document.querySelector('.dsh-browser-annotator-bar') as HTMLElement
    const go = within(bar).getByRole('button', { name: 'Go' }) as HTMLButtonElement
    const toggle = within(bar).getByRole('button', { name: ANNOTATE }) as HTMLButtonElement
    const buttons = [...bar.querySelectorAll('button')]
    expect(buttons.indexOf(toggle)).toBe(buttons.indexOf(go) + 1)
    expect(bar.contains(toggle)).toBe(true)
    expect(document.querySelector('.dsh-browser-annotator-page .dsh-browser-annotator-feedback-toggle')).toBeNull()

    await openFeedback(harness)
    expect(bar.contains(toggleButton())).toBe(true)
  })

  it('grows the prompt textarea with the instruction and caps its height', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await openFeedback(harness)
    const input = promptInput()
    expect(input.tagName).toBe('TEXTAREA')
    expect(input.rows).toBe(1)
    let scrollHeight = 88
    Object.defineProperty(input, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight,
    })

    fireEvent.change(input, { target: { value: 'Please make this section a little wider.' } })
    await waitFor(() => {
      expect(input.style.height).toBe('88px')
    })
    expect(input.style.overflowY).toBe('hidden')

    scrollHeight = 240
    fireEvent.change(input, { target: { value: 'A very long instruction '.repeat(12) } })
    await waitFor(() => {
      expect(input.style.height).toBe('160px')
    })
    expect(input.style.overflowY).toBe('auto')
  })

  it('opens the floating feedback UI from the URL-bar toggle and closes it again', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    expect(toggleButton().getAttribute('aria-label')).toBe(ANNOTATE)

    await openFeedback(harness)
    expect(rootAttribute('data-feedback-open')).toBe('true')
    expect(toggleButton().getAttribute('aria-pressed')).toBe('true')
    expect(toggleButton().getAttribute('aria-label')).toBe(CLOSE_MODE)
    expect(screen.getByRole('toolbar', { name: 'Annotation tools' })).toBeTruthy()
    expect(promptInput().placeholder).toBe(PROMPT_LABEL)
    expect(toolButton(POINTER_TOOL).getAttribute('aria-pressed')).toBe('true')
    expect(toolButton(DRAW).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: CLOSE_OVERLAY }))
    await waitFor(() => {
      expect(rootAttribute('data-feedback-open')).toBe('false')
      expect(view.armed).toBeNull()
    })
    expect(screen.queryByRole('toolbar', { name: 'Annotation tools' })).toBeNull()
    expect(toggleButton().getAttribute('aria-label')).toBe(ANNOTATE)
  })

  it('switches between pointer, pen, rectangle, and text tools', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)

    fireEvent.click(toolButton(DRAW))
    await waitFor(() => {
      expect(view.armed).toBe('pen')
    })
    expect(toolButton(DRAW).getAttribute('aria-pressed')).toBe('true')
    expect(toolButton(POINTER_TOOL).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(toolButton(RECTANGLE))
    await waitFor(() => {
      expect(view.armed).toBe('rect')
    })
    expect(toolButton(RECTANGLE).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(toolButton(TEXT_TOOL))
    await waitFor(() => {
      expect(view.armed).toBe('text')
    })
    fireEvent.click(toolButton(POINTER_TOOL))
    await waitFor(() => {
      expect(view.armed).toBe('element')
    })
    expect(rootAttribute('data-feedback-open')).toBe('true')
  })

  it('saves the change instruction with the prompt checkmark and clears it after sending', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await openFeedback(harness)
    expect(promptInput().maxLength).toBe(2000)
    expect((screen.getByRole('button', { name: 'Save instruction' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(promptInput(), { target: { value: 'Make the primary button wider' } })
    const save = screen.getByRole('button', { name: 'Save instruction' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => {
      screen.getByText('Instruction saved. Press Send when you are ready.')
    })
    expect(promptInput().value).toBe('Make the primary button wider')

    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
    expect(harness.sessionPrompt.mock.calls[0]?.[0]).toEqual([
      { type: 'text', text: 'Make the primary button wider' },
    ])
    await waitFor(() => {
      expect(promptInput().value).toBe('')
      screen.getByText('Sent to the session.')
    })
  })

  it('sends pointer selections with a screenshot and clears the batch only after success', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    fireEvent.change(promptInput(), { target: { value: 'Align this card with the summary.' } })

    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    const [content, mode, signal] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
      string,
      AbortSignal | undefined,
    ]
    expect(mode).toBe('queue')
    expect(signal).toBe(harness.tab.signal)
    expect(harness.fileUpload.uploadImage).toHaveBeenCalledTimes(1)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('User instruction:\nAlign this card with the summary.')
    expect(text).toContain('1. Element selection')
    expect(text).toContain('Label: button "Place order"')
    expect(text).toContain('User comment: (none)')
    await waitFor(() => {
      expect(rootAttribute('data-selection-count')).toBe('0')
      screen.getByText('Sent to the session.')
    })
    expect(rootAttribute('data-feedback-open')).toBe('true')
    expect(harness.views[0]!.armed).toBe('element')
  })

  it('drains a just-clicked selection before sending when Send is pressed immediately', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    view.queue.push(makePickEvent({ label: 'img "Sailing"' }))
    fireEvent.change(promptInput(), { target: { value: 'Testing it' } })
    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('User instruction:\nTesting it')
    expect(text).toContain('1. Element selection')
    expect(text).toContain('Label: img "Sailing"')
    await waitFor(() => {
      expect(rootAttribute('data-selection-count')).toBe('0')
    })
  })

  it('sends drawn annotations with the instruction and screenshot, then clears them', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    act(() => {
      view.emitVisual(2)
    })
    await waitForCounts(0, 2)
    fireEvent.change(promptInput(), { target: { value: 'Match the spacing in the highlighted areas.' } })

    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(view.capturePage).toHaveBeenCalledTimes(1)
    expect(harness.fileUpload.uploadImage).toHaveBeenCalledTimes(1)
    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('User instruction:\nMatch the spacing in the highlighted areas.')
    expect(text).toContain('Visual annotations: 2 marks are drawn on the attached screenshot.')
    expect(text).toContain('Page: Shop page')
    expect(text).toContain(`URL: ${INITIAL_URL}`)
    await waitFor(() => {
      expect(rootAttribute('data-visual-count')).toBe('0')
      expect(view.visualClearCalls).toBeGreaterThan(0)
      screen.getByText('Sent to the session.')
    })
    expect(view.armed).toBe('element')
    expect(promptInput().value).toBe('')
  })

  it('keeps annotations and the prompt when screenshot capture fails', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    act(() => {
      view.emitVisual(1)
    })
    await waitForCounts(0, 1)
    fireEvent.change(promptInput(), { target: { value: 'Keep this feedback.' } })
    view.captureFails = true

    fireEvent.click(sendButton())
    await waitFor(() => {
      screen.getByText('The screenshot could not be captured.')
    })
    expect(harness.sessionPrompt).not.toHaveBeenCalled()
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
    expect(rootAttribute('data-visual-count')).toBe('1')
    expect(promptInput().value).toBe('Keep this feedback.')
    expect(rootAttribute('data-feedback-open')).toBe('true')
    expect(view.armed).toBe('element')
  })

  it('keeps the instruction when the session rejects the message', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await openFeedback(harness)
    harness.sessionPrompt.mockResolvedValueOnce({ ok: false })
    fireEvent.change(promptInput(), { target: { value: 'Try again.' } })
    fireEvent.click(sendButton())
    await waitFor(() => {
      screen.getByText('The message could not be sent.')
    })
    expect(promptInput().value).toBe('Try again.')
    expect(rootAttribute('data-feedback-open')).toBe('true')
  })

  it('reports empty feedback without prompting or uploading', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(sendButton())
    await waitFor(() => {
      screen.getByText('Add an annotation, capture a screenshot or recording, or tell the agent what to change first.')
    })
    expect(harness.sessionPrompt).not.toHaveBeenCalled()
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
  })

  it('captures a screenshot without annotations and sends it as feedback', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    const capture = toolButton(CAPTURE_SCREENSHOT)
    expect(capture.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(capture)
    await waitFor(() => {
      screen.getByText('Screenshot attached. Send when ready.')
    })
    expect(view.capturePage).toHaveBeenCalledTimes(1)
    expect(capture.getAttribute('aria-pressed')).toBe('true')
    expect(rootAttribute('data-screenshot-ready')).toBe('true')
    expect(harness.sessionPrompt).not.toHaveBeenCalled()

    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(view.capturePage).toHaveBeenCalledTimes(1)
    expect(harness.fileUpload.uploadImage).toHaveBeenCalledTimes(1)
    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Screenshot: attached for the current page (https://shop.example/checkout).')
    expect(text).toContain('Page: Shop page')
    expect(text).toContain('URL: https://shop.example/checkout')
    expect(text).not.toContain('Visual annotations:')
    await waitFor(() => {
      expect(rootAttribute('data-screenshot-ready')).toBe('false')
      screen.getByText('Sent to the session.')
    })
    expect(capture.getAttribute('aria-pressed')).toBe('false')
  })

  it('clears a captured screenshot and reports capture failure', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    view.captureFails = true
    fireEvent.click(toolButton(CAPTURE_SCREENSHOT))
    await waitFor(() => {
      screen.getByText('The screenshot could not be captured.')
    })
    expect(rootAttribute('data-screenshot-ready')).toBe('false')

    view.captureFails = false
    fireEvent.click(toolButton(CAPTURE_SCREENSHOT))
    await waitFor(() => {
      screen.getByText('Screenshot attached. Send when ready.')
    })
    fireEvent.click(toolButton(CLEAR_ANNOTATIONS))
    await waitFor(() => {
      expect(rootAttribute('data-screenshot-ready')).toBe('false')
    })
    expect(toolButton(CAPTURE_SCREENSHOT).getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => {
      expect(toolButton(CLEAR_ANNOTATIONS).disabled).toBe(true)
    })
  })

  it('drains a just-clicked selection before capturing an explicit screenshot', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    view.queue.push(makePickEvent({ label: 'img "Sailing"' }))
    const capture = toolButton(CAPTURE_SCREENSHOT)
    fireEvent.click(capture)
    await waitFor(() => {
      screen.getByText('Screenshot attached. Send when ready.')
    })
    expect(rootAttribute('data-selection-count')).toBe('1')
    expect(rootAttribute('data-screenshot-ready')).toBe('true')
    expect(view.capturePage).toHaveBeenCalledTimes(1)

    fireEvent.change(promptInput(), { target: { value: 'Testing it' } })
    fireEvent.click(sendButton())
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(view.capturePage).toHaveBeenCalledTimes(2)
    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    const text = content[1]?.text ?? ''
    expect(text).toContain('User instruction:\nTesting it')
    expect(text).toContain('1. Element selection')
    expect(text).toContain('Label: img "Sailing"')
  })

  it('clears visual and pointer annotations with the trash control', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await selectViaUi(harness)
    act(() => {
      view.emitVisual(1)
    })
    await waitForCounts(1, 1)
    fireEvent.change(promptInput(), { target: { value: 'Keep this instruction.' } })
    const marksBefore = view.setMarksCalls
    fireEvent.click(toolButton(CLEAR_ANNOTATIONS))
    await waitForCounts(0, 0)
    expect(view.visualClearCalls).toBe(1)
    expect(view.setMarksCalls).toBeGreaterThan(marksBefore)
    expect(promptInput().value).toBe('Keep this instruction.')
    await waitFor(() => {
      expect((screen.getByRole('button', { name: CLEAR_ANNOTATIONS }) as HTMLButtonElement).disabled).toBe(true)
    })
  })

  it('does not resend marks while the instruction changes', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await selectViaUi(harness)
    await waitFor(() => {
      if (view.setMarksCalls === 0) throw new Error('waiting for selection marks')
    })
    const before = view.setMarksCalls
    fireEvent.change(promptInput(), { target: { value: 'A new instruction' } })
    await waitFor(() => {
      expect(promptInput().value).toBe('A new instruction')
    })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 150))
    })
    expect(view.setMarksCalls).toBe(before)
  })

  it('closes feedback mode with Escape while the prompt is focused', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.keyDown(promptInput(), { key: 'Escape' })
    await waitFor(() => {
      expect(rootAttribute('data-feedback-open')).toBe('false')
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('closes feedback mode and disarms when the tab becomes hidden, keeping the batch', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    const view = harness.views[0]!
    expect(rootAttribute('data-selection-count')).toBe('1')
    expect(rootAttribute('data-feedback-open')).toBe('true')

    act(() => {
      harness.setVisible(false)
    })
    await waitFor(() => {
      expect(view.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
    })
    expect(rootAttribute('data-selection-count')).toBe('1')
    expect(view.isConnected).toBe(true)

    act(() => {
      harness.setVisible(true)
    })
    await waitFor(() => {
      if (toggleButton().disabled) throw new Error('waiting for visible tab')
    })
    expect(rootAttribute('data-selection-count')).toBe('1')
    expect(rootAttribute('data-feedback-open')).toBe('false')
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
    expect(toggleButton().disabled).toBe(true)

    view.failInjection = false
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(
      () => {
        if (toggleButton().disabled) throw new Error('waiting for retry injection')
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
        if (toggleButton().disabled) throw new Error('waiting for the new page injection')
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
    expect(toggleButton().disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(view.injected).toBe(true)
  })

  it('closes the overlay and disarms on in-page navigation without resetting the page agent', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    const disarmsBefore = view.disarmCalls
    act(() => {
      view.emitInPageNavigation(PAGE_TWO_URL, 'Cart')
    })
    await waitFor(() => {
      expect(view.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
    })
    expect(view.disarmCalls).toBeGreaterThan(disarmsBefore)
    expect(agentState()).toBe('ready')
    expect(view.injected).toBe(true)
    expect(browserUrl()).toBe(PAGE_TWO_URL)
    await waitFor(() => {
      if (toggleButton().disabled) throw new Error('waiting for in-page navigation')
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the pending batch across full navigation and clears marks for the new page', async () => {
    const harness = createBrowserHarness()
    await startReadyTab(harness)
    await selectViaUi(harness)
    const view = harness.views[0]!
    const marksBefore = view.setMarksCalls
    act(() => {
      view.emitPageNavigation(PAGE_TWO_URL)
    })
    await waitFor(
      () => {
        if (toggleButton().disabled) throw new Error('waiting for navigation injection')
      },
      { timeout: 4000 },
    )
    await waitFor(() => {
      expect(view.setMarksCalls).toBeGreaterThan(marksBefore)
    })
    expect(rootAttribute('data-selection-count')).toBe('1')
    expect(rootAttribute('data-feedback-open')).toBe('false')
    expect(browserUrl()).toBe(PAGE_TWO_URL)
  })

  it('routes snapshot through the tool bridge, closes feedback mode, and returns pending annotations', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    await selectViaUi(harness)
    expect(harness.views[0]!.armed).toBe('element')
    expect(rootAttribute('data-feedback-open')).toBe('true')

    await act(async () => {
      await tools.router.handleCommand(toolCommand('cmd-snapshot', 'snapshot'))
    })
    expect(harness.views[0]!.armed).toBeNull()
    expect(rootAttribute('data-feedback-open')).toBe('false')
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

  it('opens feedback mode for an interactive tool pick, adds the pick, and closes again', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-pick', 'annotate', { mode: 'region', comment: 'Agent region' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'region') throw new Error('waiting for interactive arm')
      if (rootAttribute('data-feedback-open') !== 'true') throw new Error('waiting for feedback overlay')
    })
    expect(screen.getByText('An agent requested a selection; choose an element or region on the page.')).toBeTruthy()
    expect(toolButton(DRAW).disabled).toBe(true)
    expect(promptInput().disabled).toBe(true)
    expect((screen.getByRole('button', { name: CLOSE_OVERLAY }) as HTMLButtonElement).disabled).toBe(false)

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
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
    })
    expect(rootAttribute('data-selection-count')).toBe('1')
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
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
    })
    expect(rootAttribute('data-selection-count')).toBe('0')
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
    expect(rootAttribute('data-selection-count')).toBe('0')
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
    })
  })

  it('cancels an interactive tool pick from the close control and locks tools', async () => {
    const harness = createBrowserHarness()
    const tools = connectToolBridge(harness)
    await startReadyTab(harness)
    const pending = tools.router.handleCommand(
      toolCommand('cmd-stop', 'annotate', { mode: 'element', comment: '' }),
    )
    await waitFor(() => {
      if (harness.views[0]!.armed !== 'element') throw new Error('waiting for interactive arm')
    })
    expect(toolButton(POINTER_TOOL).disabled).toBe(true)
    expect(toolButton(DRAW).disabled).toBe(true)
    expect(toolButton(TEXT_TOOL).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: CLOSE_OVERLAY }))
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
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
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
    await waitFor(() => {
      expect(harness.views[0]!.armed).toBeNull()
      expect(rootAttribute('data-feedback-open')).toBe('false')
    })
  })

  it('cancels an interactive tool pick before Send shares the existing batch', async () => {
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
    fireEvent.click(sendButton())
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
    expect(harness.fileUpload.uploadImage).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      screen.getByText('Sent to the session.')
      expect(rootAttribute('data-selection-count')).toBe('0')
    })
    expect(rootAttribute('data-feedback-open')).toBe('true')
    expect(screen.queryByText('An agent requested a selection; choose an element or region on the page.')).toBeNull()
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
