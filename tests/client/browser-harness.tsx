import * as React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { BrowserAnnotatorBody } from '../../src/client/BrowserAnnotatorBody'
import { COPY } from '../../src/client/copy'
import type {
  BrowserBridgeHandle,
  BrowserTabProps,
  ConversationService,
  DraftAttachment,
  FileUploadService,
  FileUploadResult,
  ImageUploadResult,
  InputActions,
  QuoteSummary,
  SessionsService,
  TabActions,
  TabInfo,
  Translate,
  UseTabInfo,
  UseWorkspaces,
  WebviewElement,
  WorkspaceSnapshot,
} from '../../src/client/dsh-types'
import type { BrowserTabExecutor } from '../../src/client/bridge'
import type { DesktopBrowserReservationLike } from '../../src/client/guest-lease'
import type { AgentTool, PageEvent, RawSelection } from '../../src/shared/contract'

export const INITIAL_URL = 'https://shop.example/checkout'
export const PAGE_TWO_URL = 'https://shop.example/cart'
export const FAILING_URL = 'https://shop.example/failing'
export const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo='
export const TITLE = 'Shop page'

export interface FakeWebview extends HTMLElement {
  queue: PageEvent[]
  injected: boolean
  failInjection: boolean
  captureFails: boolean
  armed: AgentTool | null
  armedCalls: AgentTool[]
  disarmCalls: number
  setMarksCalls: number
  visualClearCalls: number
  visualCount: number
  emitVisual(count: number): void
  runHandler: ((command: Record<string, unknown>) => unknown) | null
  pendingComment: { order: number; comment: string } | null
  deferProbes: number
  pendingProbes: Array<(value: number) => void>
  loadURLs: string[]
  loadURL: ReturnType<typeof vi.fn>
  getURL(): string
  getTitle(): string
  isLoading(): boolean
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  executeJavaScript: ReturnType<typeof vi.fn>
  capturePage: ReturnType<typeof vi.fn>
  clearHistory: ReturnType<typeof vi.fn>
  sendInputEvent: ReturnType<typeof vi.fn> | undefined
  insertText: ReturnType<typeof vi.fn> | undefined
  reloadCalls: number
  goBackCalls: number
  goForwardCalls: number
  emitDomReady(): void
  emitPageNavigation(url: string, title?: string): void
  emitInPageNavigation(url: string, title?: string): void
  emitCrash(): void
  emitStartLoading(): void
  emitStopLoading(): void
  emitTitle(title: string): void
  emitFailLoad(): void
}

export interface FakeBrowserBridge {
  acquire: ReturnType<typeof vi.fn>
  release: ReturnType<typeof vi.fn>
  onOpenRequested: ReturnType<typeof vi.fn>
  openUrl(url: string): void
}

export interface BrowserHarness {
  views: FakeWebview[]
  bridge: FakeBrowserBridge
  tab: TabInfo & { actions: TabActions }
  abortController: AbortController
  inputActions: InputActions & {
    insertQuote: ReturnType<typeof vi.fn>
    addAttachments: ReturnType<typeof vi.fn>
    removeAttachment: ReturnType<typeof vi.fn>
  }
  conversation: ConversationService & {
    createDrafts: ReturnType<typeof vi.fn>
    releaseDraftAttachments: ReturnType<typeof vi.fn>
    releaseDraftAttachment: ReturnType<typeof vi.fn>
  }
  sessionPrompt: ReturnType<typeof vi.fn>
  fileUpload: { uploadImage: ReturnType<typeof vi.fn>; upload: ReturnType<typeof vi.fn> }
  openTab: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  bindCommands: ReturnType<typeof vi.fn>
  refreshCommand: (() => void) | undefined
  setTabOpen(open: boolean): void
  setVisible(visible: boolean): void
  render(): ReturnType<typeof render>
  rerender(): void
  unmount(): void
  useTabInfo: UseTabInfo
  t: Translate
  sessionId: string
  bridgeHandle: BrowserBridgeHandle
}

export interface BrowserHarnessOptions {
  initialUrl?: string | null
  autoNavigate?: boolean
  title?: string
  sessionId?: string
  insertQuoteResult?: boolean
  addAttachmentsResult?: boolean
  sessionAvailable?: boolean
  uploadResult?: ImageUploadResult
  redirectWorkspace?: boolean
}

function createTranslate(): Translate {
  return (key, params) => {
    let template: string = (COPY as Record<string, string>)[key] ?? key
    if (params !== undefined) {
      template = template.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match,
      )
    }
    return template
  }
}

function fakeWebview(
  base: HTMLElement,
  harness: BrowserHarness,
  autoNavigate: boolean,
  initialTitle: string,
): FakeWebview {
  const view = base as unknown as FakeWebview
  view.queue = []
  view.injected = false
  view.failInjection = false
  view.captureFails = false
  view.armed = null
  view.armedCalls = []
  view.disarmCalls = 0
  view.setMarksCalls = 0
  view.visualClearCalls = 0
  view.visualCount = 0
  view.runHandler = null
  view.pendingComment = null
  view.deferProbes = 0
  view.pendingProbes = []
  view.loadURLs = []
  view.reloadCalls = 0
  view.goBackCalls = 0
  view.goForwardCalls = 0
  let url = 'about:blank'
  let title = ''

  view.getURL = () => url
  view.getTitle = () => title
  view.isLoading = () => false
  view.canGoBack = () => false
  view.canGoForward = () => false
  view.goBack = () => {
    view.goBackCalls += 1
  }
  view.goForward = () => {
    view.goForwardCalls += 1
  }
  view.reload = () => {
    view.reloadCalls += 1
  }

  view.emitDomReady = () => {
    view.dispatchEvent(new Event('dom-ready'))
  }

  view.emitStartLoading = () => {
    view.dispatchEvent(new Event('did-start-loading'))
  }

  view.emitStopLoading = () => {
    view.dispatchEvent(new Event('did-stop-loading'))
  }

  view.emitTitle = (nextTitle: string) => {
    title = nextTitle
    const event = new Event('page-title-updated')
    Object.assign(event, { title: nextTitle })
    view.dispatchEvent(event)
  }

  view.emitFailLoad = () => {
    const event = new Event('did-fail-load')
    Object.assign(event, { isMainFrame: true, errorCode: -2 })
    view.dispatchEvent(event)
  }

  view.emitPageNavigation = (nextUrl: string, nextTitle = initialTitle) => {
    url = nextUrl
    title = nextTitle
    view.injected = false
    view.armed = null
    view.queue.length = 0
    view.dispatchEvent(new Event('did-start-loading'))
    const start = new Event('did-start-navigation')
    Object.assign(start, { url: nextUrl, isMainFrame: true })
    view.dispatchEvent(start)
    const navigateEvent = new Event('did-navigate')
    Object.assign(navigateEvent, { url: nextUrl, isMainFrame: true })
    view.dispatchEvent(navigateEvent)
    window.setTimeout(() => {
      if (!view.isConnected) return
      view.emitDomReady()
      view.dispatchEvent(new Event('did-stop-loading'))
    }, 0)
  }

  view.emitInPageNavigation = (nextUrl: string, nextTitle = initialTitle) => {
    url = nextUrl
    title = nextTitle
    const start = new Event('did-start-navigation')
    Object.assign(start, { url: nextUrl, isMainFrame: true, isInPlace: true })
    view.dispatchEvent(start)
    const inPage = new Event('did-navigate-in-page')
    Object.assign(inPage, { url: nextUrl, isMainFrame: true })
    view.dispatchEvent(inPage)
  }

  view.emitCrash = () => {
    view.dispatchEvent(new Event('render-process-gone'))
  }

  view.emitVisual = (count: number) => {
    view.visualCount = count
    view.queue.push({ v: 1, type: 'visual', count })
  }

  view.loadURL = vi.fn(async (nextUrl: string) => {
    view.loadURLs.push(nextUrl)
    if (!autoNavigate) return
    window.setTimeout(() => {
      if (view.isConnected) view.emitPageNavigation(nextUrl)
    }, 0)
  })

  view.executeJavaScript = vi.fn(async (code: string) => {
    if (code.includes('page-agent-stub')) {
      if (view.failInjection) return 0
      view.injected = true
      return 3
    }
    if (code.includes('api.version')) {
      if (view.deferProbes > 0) {
        view.deferProbes -= 1
        return await new Promise<number>((resolve) => {
          view.pendingProbes.push(resolve)
        })
      }
      return view.injected ? 3 : 0
    }
    if (code.includes('api.run(')) {
      const match = /api\.run\(("(?:\\.|[^"\\])*")\)/.exec(code)
      if (match === null) {
        return JSON.stringify({ ok: false, error: { code: 'invalid-command', message: 'Invalid command.' } })
      }
      let command: Record<string, unknown>
      try {
        command = JSON.parse(JSON.parse(match[1]!)) as Record<string, unknown>
      } catch {
        return JSON.stringify({ ok: false, error: { code: 'invalid-command', message: 'Invalid command.' } })
      }
      if (view.runHandler !== null) {
        const custom = view.runHandler(command)
        if (custom !== undefined) return JSON.stringify(custom)
      }
      return JSON.stringify(defaultRun(command, view))
    }
    if (code.includes('api.commitCommentEdit')) {
      if (view.pendingComment !== null) {
        view.queue.push({ v: 1, type: 'comment', order: view.pendingComment.order, comment: view.pendingComment.comment })
        view.pendingComment = null
      }
      return true
    }
    if (code.includes('api.drain')) return JSON.stringify(view.queue.splice(0))
    if (code.includes('api.clearVisual')) {
      view.visualClearCalls += 1
      view.visualCount = 0
      return true
    }
    if (code.includes('api.visualCount')) return view.visualCount
    if (code.includes('api.arm(')) {
      const match = /api\.arm\(("(?:element|region|pen|rect|text)")\)/.exec(code)
      const mode = match === null ? null : (JSON.parse(match[1]!) as AgentTool)
      view.armed = mode
      if (mode !== null) view.armedCalls.push(mode)
      return true
    }
    if (code.includes('api.disarm')) {
      view.armed = null
      view.disarmCalls += 1
      return true
    }
    if (code.includes('api.setMarks(')) {
      view.setMarksCalls += 1
      return true
    }
    return true
  })

  view.capturePage = vi.fn(async () => {
    if (view.captureFails) throw new Error('capture failed')
    return { toDataURL: () => PNG_DATA_URL }
  })
  view.clearHistory = vi.fn()
  view.sendInputEvent = undefined
  view.insertText = undefined

  harness.views.push(view)
  return view
}

export function createBrowserHarness(options: BrowserHarnessOptions = {}): BrowserHarness {
  const autoNavigate = options.autoNavigate ?? true
  const title = options.title ?? TITLE
  const sessionId = options.sessionId ?? 'session-1'
  const abortController = new AbortController()
  const listeners = new Map<string, Set<(url: string) => void>>()
  let leaseCounter = 0
  let tabOpen = true

  const bridge = {
    acquire: vi.fn(async (_workspace: string): Promise<DesktopBrowserReservationLike> => {
      leaseCounter += 1
      return { lease: `lease-${leaseCounter}`, partition: `persist:annotator-test-${leaseCounter}` }
    }),
    release: vi.fn(async (_lease: string) => {}),
    onOpenRequested: vi.fn((lease: string, listener: (url: string) => void) => {
      let set = listeners.get(lease)
      if (set === undefined) {
        set = new Set()
        listeners.set(lease, set)
      }
      set.add(listener)
      return () => {
        set?.delete(listener)
      }
    }),
    openUrl(nextUrl: string): void {
      for (const set of listeners.values()) {
        for (const listener of Array.from(set)) listener(nextUrl)
      }
    },
  } as FakeBrowserBridge

  const openTab = vi.fn()
  const close = vi.fn(() => {
    tabOpen = false
  })
  const bindCommands = vi.fn((commands: { refresh?: () => void }) => {
    harness.refreshCommand = commands.refresh
    return () => {
      harness.refreshCommand = undefined
    }
  })
  const tab: TabInfo & { actions: TabActions } = {
    id: 'tab-1',
    title: 'Browser',
    visible: true,
    navigation:
      options.initialUrl === null
        ? { params: {}, revision: 0 }
        : { params: { url: options.initialUrl ?? INITIAL_URL }, revision: 0 },
    actions: { openTab, close, bindCommands },
    signal: abortController.signal,
  }

  const sessionPrompt = vi.fn(async () => ({ ok: true }))
  const sessions: SessionsService = {
    binding: () => (options.sessionAvailable === false ? undefined : { session: { prompt: sessionPrompt } }),
  }
  const insertQuote = vi.fn((_text: string, _summary?: QuoteSummary) => options.insertQuoteResult ?? true)
  const addAttachments = vi.fn((_ids: readonly string[]) => options.addAttachmentsResult ?? true)
  const removeAttachment = vi.fn((_id: string) => true)
  const inputActions: InputActions & {
    insertQuote: ReturnType<typeof vi.fn>
    addAttachments: ReturnType<typeof vi.fn>
    removeAttachment: ReturnType<typeof vi.fn>
  } = { insertQuote, addAttachments, removeAttachment }
  const createDrafts = vi.fn(
    (_sessionId: string, files: readonly File[], _uploadImages: boolean): readonly DraftAttachment[] =>
      files.map((_file, index) => ({ id: `draft-${index + 1}` })),
  )
  const releaseDraftAttachments = vi.fn()
  const releaseDraftAttachment = vi.fn()
  const conversation = {
    createDrafts,
    releaseDraftAttachments,
    releaseDraftAttachment,
  } as ConversationService & {
    createDrafts: ReturnType<typeof vi.fn>
    releaseDraftAttachments: ReturnType<typeof vi.fn>
    releaseDraftAttachment: ReturnType<typeof vi.fn>
  }
  const uploadImage = vi.fn(
    async (): Promise<ImageUploadResult> =>
      options.uploadResult ?? { ok: true, value: { receiptId: 'receipt-1' } },
  )
  const upload = vi.fn(async (): Promise<FileUploadResult> => ({
    ok: true,
    value: { receiptId: 'recording-receipt-1' },
  }))
  const fileUpload = { uploadImage, upload }
  const t = createTranslate()
  const useTabInfo: UseTabInfo = () => ({ tab })
  const useWorkspaces: UseWorkspaces = (selector) => {
    const snapshot: WorkspaceSnapshot = {
      phase: 'ready',
      items:
        options.redirectWorkspace === true
          ? []
          : [{ path: '/mock/workspace', sessionIds: ['session-1', sessionId] }],
    }
    return selector(snapshot)
  }
  const isTabOpen = (session: string, tabId: string) => tabOpen && session === sessionId && tabId === tab.id
  const executors = new Map<string, BrowserTabExecutor>()
  let bridgeHandle: BrowserBridgeHandle = {
    registerTab: (executor) => {
      executors.set(executor.tabId, executor)
      return () => {
        if (executors.get(executor.tabId) === executor) executors.delete(executor.tabId)
      }
    },
    markTabActive: () => undefined,
  }

  const createProps = (): BrowserTabProps => ({
    sessionId,
    useTabInfo,
    useWorkspaces,
    inputActions,
    conversation,
    t,
    sessions,
    fileUpload: fileUpload as unknown as FileUploadService,
    isTabOpen,
    bridge: bridgeHandle,
  })

  let rendered: ReturnType<typeof render> | null = null
  const harness: BrowserHarness = {
    views: [],
    bridge,
    tab,
    abortController,
    inputActions,
    conversation,
    sessionPrompt,
    fileUpload,
    openTab,
    close,
    bindCommands,
    refreshCommand: undefined,
    setTabOpen(open) {
      tabOpen = open
    },
    setVisible(visible) {
      tab.visible = visible
      harness.rerender()
    },
    render: () => {
      rendered = render(<BrowserAnnotatorBody {...createProps()} />)
      return rendered
    },
    rerender: () => {
      if (rendered !== null) rendered.rerender(<BrowserAnnotatorBody {...createProps()} />)
    },
    unmount: () => {
      rendered?.unmount()
      rendered = null
    },
    useTabInfo,
    t,
    sessionId,
    get bridgeHandle() {
      return bridgeHandle
    },
    set bridgeHandle(handle: BrowserBridgeHandle) {
      bridgeHandle = handle
    },
  }

  const originalCreateElement = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, elementOptions?: ElementCreationOptions) => {
    if (String(tagName).toLowerCase() === 'webview') {
      return fakeWebview(originalCreateElement('div'), harness, autoNavigate, title) as unknown as HTMLElement
    }
    return originalCreateElement(tagName, elementOptions)
  }) as typeof document.createElement)

  ;(window as unknown as { dshDesktop?: unknown }).dshDesktop = {
    protocolVersion: 1,
    browser: bridge,
  }
  return harness
}

export function agentState(): string | null {
  return document.querySelector('.dsh-browser-annotator-root')?.getAttribute('data-browser-agent') ?? null
}

export function browserUrl(): string | null {
  return document.querySelector('.dsh-browser-annotator-root')?.getAttribute('data-browser-url') ?? null
}

export async function startReady(
  harness: BrowserHarness,
  expectedUrl?: string,
): Promise<ReturnType<typeof render>> {
  const rendered = harness.render()
  await waitFor(() => {
    if (harness.views.length !== 1) throw new Error('waiting for the webview')
  })
  await act(async () => {
    harness.views[0]!.emitDomReady()
  })
  await waitFor(
    () => {
      if (agentState() !== 'ready') throw new Error(`waiting for ready, got ${String(agentState())}`)
      if (expectedUrl !== undefined && browserUrl() !== expectedUrl) {
        throw new Error(`waiting for url ${expectedUrl}, got ${String(browserUrl())}`)
      }
    },
    { timeout: 5000 },
  )
  return rendered
}

export function cleanupBrowserHarness(): void {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
  delete (window as unknown as { dshDesktop?: unknown }).dshDesktop
}

export function makeSelection(overrides: Partial<RawSelection> = {}): RawSelection {
  return {
    scope: 'element',
    rect: { x: 10, y: 20, width: 100, height: 40 },
    documentRect: { x: 10, y: 20, width: 100, height: 40 },
    page: {
      url: INITIAL_URL,
      title: 'Checkout',
      viewport: { width: 1280, height: 800, dpr: 1 },
    },
    element: {
      tag: 'button',
      locators: [{ kind: 'testid', value: 'place-order', unique: true }],
      name: 'Place order',
      text: 'Place order',
    },
    label: 'button "Place order"',
    ...overrides,
  }
}

function defaultRun(command: Record<string, unknown>, view: FakeWebview): unknown {
  const url = view.getURL()
  const title = view.getTitle()
  const viewport = { width: 1280, height: 800, dpr: 1 }
  const action = command.action
  if (action === 'snapshot') {
    return {
      ok: true,
      action: 'snapshot',
      page: { url, title, viewport, scroll: { x: 0, y: 0 } },
      text: 'Page text',
      elements: [],
      elementsTruncated: false,
    }
  }
  if (action === 'annotate_ref') {
    const selection = makeSelection({ page: { url, title, viewport } })
    return { ok: true, action: 'annotate_ref', selection }
  }
  if (action === 'annotate_region') {
    return {
      ok: true,
      action: 'annotate_region',
      selection: {
        ...makeSelection({ page: { url, title, viewport } }),
        scope: 'region',
        element: undefined,
        region: { text: 'Region text' },
        label: 'Region 100x40',
      },
    }
  }
  if (action === 'prepare_click') {
    return {
      ok: true,
      action: 'prepare_click',
      target: { ref: command.ref, label: 'button "Place order"' },
      center: { x: 60, y: 40 },
    }
  }
  if (action === 'click_fallback') {
    return { ok: true, action: 'click_fallback', target: { ref: command.ref, label: 'button "Place order"' } }
  }
  if (action === 'prepare_type') {
    return { ok: true, action: 'prepare_type', target: { ref: command.ref, label: 'input "Title"' } }
  }
  if (action === 'type_fallback') {
    return {
      ok: true,
      action: 'type_fallback',
      target: { ref: command.ref, label: 'input "Title"' },
      length: typeof command.text === 'string' ? command.text.length : 0,
    }
  }
  if (action === 'press_fallback') {
    return { ok: true, action: 'press_fallback', key: command.key }
  }
  if (action === 'scroll') {
    return {
      ok: true,
      action: 'scroll',
      scroll: { x: 0, y: 600 },
      ...(command.ref !== undefined ? { target: { ref: command.ref, label: 'button "Bottom"' } } : {}),
    }
  }
  return { ok: false, error: { code: 'internal-error', message: 'Unsupported fake agent command.' } }
}

export function makePickEvent(overrides: Partial<RawSelection> = {}): PageEvent {
  return { v: 1, type: 'pick', selection: makeSelection(overrides) }
}

export async function selectViaUi(harness: BrowserHarness, event: PageEvent = makePickEvent()): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: COPY['feedback.annotate'] }))
  await waitFor(() => {
    if (harness.views[0]?.armed !== 'element') throw new Error('waiting for arm')
  })
  harness.views[0]!.queue.push(event)
  await waitFor(() => {
    if (document.querySelector('[data-selection-count]')?.getAttribute('data-selection-count') !== '1') {
      throw new Error('waiting for a pending selection')
    }
  })
}
