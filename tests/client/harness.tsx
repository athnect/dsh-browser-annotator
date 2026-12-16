import * as React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { AnnotatorTab } from '../../src/client/AnnotatorTab'
import { COPY } from '../../src/client/copy'
import type {
  AnnotatorTabProps,
  FileUploadService,
  ImageUploadResult,
  InputActions,
  QuoteSummary,
  SessionsService,
  TabActions,
  TabInfo,
  Translate,
  UseTabInfo,
  WebviewElement,
  WorkspaceSnapshot,
} from '../../src/client/dsh-types'
import type { DesktopBrowserReservationLike } from '../../src/client/guest-lease'
import type { PageEvent, PickMode, RawSelection } from '../../src/shared/contract'

export const INITIAL_URL = 'https://shop.example/checkout'
export const PAGE_TWO_URL = 'https://shop.example/cart'
export const FAILING_URL = 'https://shop.example/failing'
export const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo='

export interface FakeWebview extends HTMLElement {
  queue: PageEvent[]
  injected: boolean
  failInjection: boolean
  captureFails: boolean
  armed: PickMode | null
  armedCalls: PickMode[]
  disarmCalls: number
  setMarksCalls: number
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
  emitDomReady(): void
  emitPageNavigation(url: string): void
}

export interface FakeBridge {
  acquire: ReturnType<typeof vi.fn>
  release: ReturnType<typeof vi.fn>
  onOpenRequested: ReturnType<typeof vi.fn>
  openUrl(url: string): void
}

export interface Harness {
  views: FakeWebview[]
  bridge: FakeBridge
  tab: TabInfo & { actions: TabActions }
  abortController: AbortController
  inputActions: InputActions & { insertQuote: ReturnType<typeof vi.fn> }
  sessionPrompt: ReturnType<typeof vi.fn>
  openTab: ReturnType<typeof vi.fn>
  fileUpload: FakeFileUpload
  render(): ReturnType<typeof render>
  rerender(): void
}

interface FakeFileUpload {
  uploadImage: ReturnType<typeof vi.fn>
}

export interface HarnessOptions {
  initialUrl?: string | null
  autoNavigate?: boolean
  insertQuoteResult?: boolean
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
  harness: Harness,
  autoNavigate: boolean,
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
  view.deferProbes = 0
  view.pendingProbes = []
  view.loadURLs = []
  let url = 'about:blank'
  let title = ''

  view.getURL = () => url
  view.getTitle = () => title
  view.isLoading = () => false
  view.canGoBack = () => false
  view.canGoForward = () => false
  view.goBack = () => {}
  view.goForward = () => {}
  view.reload = () => {}

  view.emitDomReady = () => {
    view.dispatchEvent(new Event('dom-ready'))
  }

  view.emitPageNavigation = (nextUrl: string) => {
    url = nextUrl
    view.injected = false
    view.armed = null
    view.queue.length = 0
    view.dispatchEvent(new Event('did-start-loading'))
    const navigateEvent = new Event('did-navigate')
    Object.assign(navigateEvent, { url: nextUrl, isMainFrame: true })
    view.dispatchEvent(navigateEvent)
    window.setTimeout(() => {
      if (!view.isConnected) return
      view.emitDomReady()
      view.dispatchEvent(new Event('did-stop-loading'))
    }, 0)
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
      return 1
    }
    if (code.includes('api.version')) {
      if (view.deferProbes > 0) {
        view.deferProbes -= 1
        return await new Promise<number>((resolve) => {
          view.pendingProbes.push(resolve)
        })
      }
      return view.injected ? 1 : 0
    }
    if (code.includes('api.drain')) return JSON.stringify(view.queue.splice(0))
    if (code.includes('api.arm(')) {
      const match = /api\.arm\(("(?:element|region)")\)/.exec(code)
      const mode = match === null ? null : (JSON.parse(match[1]!) as PickMode)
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

  harness.views.push(view)
  return view
}

export function createHarness(options: HarnessOptions = {}): Harness {
  const autoNavigate = options.autoNavigate ?? true
  const abortController = new AbortController()
  const listeners = new Map<string, Set<(url: string) => void>>()
  let leaseCounter = 0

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
  } as FakeBridge

  const openTab = vi.fn()
  const tab = {
    id: 'tab-1',
    visible: true,
    navigation: options.initialUrl === null ? undefined : { params: { url: options.initialUrl ?? INITIAL_URL } },
    actions: { openTab },
    signal: abortController.signal,
  } as TabInfo & { actions: TabActions }

  const sessionPrompt = vi.fn(async () => ({ ok: true }))
  const sessions: SessionsService = {
    binding: () => (options.sessionAvailable === false ? undefined : { session: { prompt: sessionPrompt } }),
  }
  const insertQuote = vi.fn((_text: string, _summary?: QuoteSummary) => options.insertQuoteResult ?? true)
  const inputActions: InputActions & { insertQuote: ReturnType<typeof vi.fn> } = { insertQuote }
  const uploadImage = vi.fn(async () => options.uploadResult ?? { ok: true as const, value: { receiptId: 'receipt-1' } })
  const fileUpload = { uploadImage } as FakeFileUpload
  const t = createTranslate()
  const useTabInfo: UseTabInfo = () => ({ tab })
  const useWorkspaces: NonNullable<AnnotatorTabProps['useWorkspaces']> = (selector) => {
    const snapshot: WorkspaceSnapshot = {
      phase: 'ready',
      items: options.redirectWorkspace === true ? [] : [{ path: '/mock/workspace', sessionIds: ['session-1'] }],
    }
    return selector(snapshot)
  }

  const createProps = (): AnnotatorTabProps => ({
    sessionId: 'session-1',
    useTabInfo,
    useWorkspaces,
    inputActions,
    t,
    sessions,
    fileUpload: fileUpload as unknown as FileUploadService,
  })

  let rendered: ReturnType<typeof render> | null = null
  const harness: Harness = {
    views: [],
    bridge,
    tab,
    abortController,
    inputActions,
    sessionPrompt,
    openTab,
    fileUpload,
    render: () => {
      rendered = render(<AnnotatorTab {...createProps()} />)
      return rendered
    },
    rerender: () => {
      if (rendered !== null) rendered.rerender(<AnnotatorTab {...createProps()} />)
    },
  }

  const originalCreateElement = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, elementOptions?: ElementCreationOptions) => {
    if (String(tagName).toLowerCase() === 'webview') {
      return fakeWebview(originalCreateElement('div'), harness, autoNavigate) as unknown as HTMLElement
    }
    return originalCreateElement(tagName, elementOptions)
  }) as typeof document.createElement)

  ;(window as unknown as { dshDesktop?: unknown }).dshDesktop = {
    protocolVersion: 1,
    browser: bridge,
  }

  return harness
}

export async function startReadyTab(harness: Harness): Promise<ReturnType<typeof harness.render>> {
  const rendered = harness.render()
  await waitFor(() => {
    if (harness.views.length !== 1) throw new Error('waiting for the webview')
  })
  await act(async () => {
    harness.views[0]!.emitDomReady()
  })
  await waitFor(
    () => {
      const button = screen.getByRole('button', { name: 'Pick element' }) as HTMLButtonElement
      if (button.disabled) throw new Error('waiting for page injection')
    },
    { timeout: 4000 },
  )
  return rendered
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

export function makePickEvent(overrides: Partial<RawSelection> = {}): PageEvent {
  return { v: 1, type: 'pick', selection: makeSelection(overrides) }
}

export async function selectViaUi(harness: Harness, event: PageEvent = makePickEvent()): Promise<HTMLElement> {
  const pickButton = screen.getByRole('button', { name: 'Pick element' })
  fireEvent.click(pickButton)
  await waitFor(() => {
    if (harness.views[0]?.armed !== 'element') throw new Error('waiting for arm')
  })
  harness.views[0]!.queue.push(event)
  let card: HTMLElement | null = null
  await waitFor(() => {
    card = screen.getAllByRole('article')[0] ?? null
    if (card === null) throw new Error('waiting for a selection card')
  })
  return card!
}
