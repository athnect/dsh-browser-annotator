import * as React from 'react'
import agentSource from 'virtual:page-agent-source'
import {
  AGENT_API_VERSION,
  AGENT_GLOBAL,
  LIMITS,
  type AgentTool,
  type PickMode,
  type SelectionMark,
} from '../shared/contract'
import { redactSecrets } from '../shared/redact'
import { redactUrlForContext } from '../shared/url'
import { parseAgentDrain } from '../shared/validate'
import { formatRecordingDuration } from '../shared/format'
import {
  parseAgentRunResult,
  type AgentRunCommand,
  type AgentRunOutcome,
  type AnnotationSummary,
  type BrowserError,
  type PageState,
  type SnapshotPage,
} from '../shared/tools'
import { parseBrowserAddress } from './address'
import { BrowserBar } from './BrowserBar'
import { BrowserCommandFailure, createBrowserCommandHandler, type BrowserCommandHandler } from './browser-commands'
import {
  readCheckpoint,
  removeCheckpoint,
  writeCheckpoint,
  type BrowserCheckpoint,
  type CheckpointStorage,
} from './checkpoint'
import { STYLES } from './styles'
import { removeTitle, setTitle } from './title-store'
import { GuestLeaseSession, desktopBridge, storageAccountFor } from './guest-lease'
import { clickInputEvents, hasNativeInput, keyDownUpEvents } from './native-input'
import { FeedbackOverlay, FeedbackToggle, type FeedbackStatus, type FeedbackTool } from './FeedbackOverlay'
import {
  blobFromPngDataUrl,
  stageFeedbackInComposer,
  type StageFailure,
} from './delivery'
import {
  MAX_RECORDING_MS,
  startScreenRecording,
  type ScreenRecordingClip,
  type ScreenRecordingSession,
} from './screen-recorder'
import {
  addSelection,
  clearBatch,
  emptyBatch,
  marksForUrl,
  removeSelection,
  setComment as changeComment,
  type SelectionBatch,
} from './selection-state'
import type { BrowserTabProps, Translate, WebviewElement } from './dsh-types'
import type { BrowserTabExecutor } from './bridge'

type GuestState = 'acquiring' | 'ready' | 'failed' | 'unsupported'
type AgentFailureReason =
  | 'executeJavaScript-unavailable'
  | 'executeJavaScript-timeout'
  | 'page-error'
  | 'handshake-failed'
type AgentState = 'ready' | 'unavailable' | 'failed' | 'loading'

interface WebviewNavigationEvent extends Event {
  url?: string
  isMainFrame?: boolean
  isInPlace?: boolean
}

interface WebviewTitleEvent extends Event {
  title?: string
}

interface WebviewFailEvent extends Event {
  isMainFrame?: boolean
  errorCode?: number
}

type ExecuteOutcome =
  | { kind: 'ok'; value: unknown }
  | { kind: 'timeout' }
  | { kind: 'error' }
  | { kind: 'cancelled' }

type ExecuteOutcomeWithoutCancel = Exclude<ExecuteOutcome, { kind: 'cancelled' }>

type InteractiveResult =
  | { ok: true; selection: import('../shared/contract').PendingSelection; pendingCount: number }
  | { ok: false; error: BrowserError }

interface InteractiveRequest {
  comment: string
  resolve(result: InteractiveResult): void
}

const INTERACTIVE_PICK_TIMEOUT_MS = 120_000

const WORKSPACE_FALLBACK_MS = 4000
const PICK_POLL_MS = 100
const AGENT_RETRY_DELAYS_MS = [150, 300]
const AGENT_EXECUTE_TIMEOUT_MS = 2000
const AGENT_PROBE = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.version==='number'?api.version:0})()`
const AGENT_ARM = (tool: AgentTool): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.arm==='function'?api.arm(${JSON.stringify(tool)}):false})()`
const AGENT_DISARM = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.disarm==='function')api.disarm();return true})()`
const AGENT_DRAIN = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.drain==='function'?api.drain():'[]'})()`
const AGENT_SET_MARKS = (marks: readonly SelectionMark[]): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.setMarks==='function')api.setMarks(${JSON.stringify(marks)});return true})()`
const AGENT_CLEAR_VISUAL = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.clearVisual==='function')api.clearVisual();return true})()`
const AGENT_VISUAL_COUNT = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.visualCount==='function'?api.visualCount():0})()`
const AGENT_COMMIT_COMMENT = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.commitCommentEdit==='function')api.commitCommentEdit();return true})()`
const AGENT_SET_FEEDBACK_OPEN = (open: boolean): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.setFeedbackOpen==='function')api.setFeedbackOpen(${JSON.stringify(open)});return true})()`
const AGENT_RUN = (commandJson: string): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.run==='function'?api.run(${JSON.stringify(commandJson)}):JSON.stringify({ok:false,error:{code:'agent-unavailable',message:'The page agent is not available.'}})})()`
const AGENT_INJECT = `${agentSource}\n;${AGENT_PROBE}`

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds))
}

function localCheckpointStorage(): CheckpointStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

async function runAgentCommand(view: WebviewElement, code: string): Promise<unknown> {
  try {
    return await view.executeJavaScript(code, false)
  } catch {
    return undefined
  }
}

async function readVisualCount(view: WebviewElement): Promise<number> {
  const value = await runAgentCommand(view, AGENT_VISUAL_COUNT)
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

async function captureViewportScreenshot(view: WebviewElement): Promise<Blob | null> {
  try {
    const image = await view.capturePage()
    const dataUrl =
      image !== null && image !== undefined && typeof image.toDataURL === 'function' ? image.toDataURL() : ''
    if (typeof dataUrl !== 'string' || dataUrl === '') return null
    return blobFromPngDataUrl(dataUrl)
  } catch {
    return null
  }
}

async function executeWithTimeout(
  view: WebviewElement,
  code: string,
): Promise<ExecuteOutcomeWithoutCancel> {
  let timer: number | undefined
  const call = Promise.resolve()
    .then(() => view.executeJavaScript(code, false))
    .then(
      (value): ExecuteOutcomeWithoutCancel => ({ kind: 'ok', value }),
      (): ExecuteOutcomeWithoutCancel => ({ kind: 'error' }),
    )
  const timeout = new Promise<ExecuteOutcomeWithoutCancel>((resolve) => {
    timer = window.setTimeout(() => resolve({ kind: 'timeout' }), AGENT_EXECUTE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([call, timeout])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

async function executeWithSignalTimeout(
  view: WebviewElement,
  code: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<ExecuteOutcome> {
  if (signal.aborted) return { kind: 'cancelled' }
  let timer: number | undefined
  let onAbort: (() => void) | undefined
  const call = Promise.resolve()
    .then(() => view.executeJavaScript(code, false))
    .then(
      (value): ExecuteOutcome => ({ kind: 'ok', value }),
      (): ExecuteOutcome => ({ kind: 'error' }),
    )
  const timeout = new Promise<ExecuteOutcome>((resolve) => {
    timer = window.setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs)
  })
  const aborted = new Promise<ExecuteOutcome>((resolve) => {
    onAbort = () => resolve({ kind: 'cancelled' })
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([call, timeout, aborted])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort)
  }
}

function createSelectionId(): string {
  try {
    const source = globalThis.crypto
    if (source !== undefined && typeof source.randomUUID === 'function') return source.randomUUID()
  } catch {
    // Fall through to a local identifier.
  }
  return `selection-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sendFailureText(reason: StageFailure, t: Translate): string {
  if (reason === 'empty') return t('send.empty')
  if (reason === 'context-too-large') return t('send.tooLarge')
  if (reason === 'capture-failed') return t('send.captureFailed')
  if (reason === 'composer-unavailable') return t('send.composerUnavailable')
  if (reason === 'attachment-rejected') return t('send.attachmentRejected')
  if (reason === 'insert-rejected') return t('send.insertRejected')
  return t('send.sendFailed')
}

export function BrowserAnnotatorBody(props: BrowserTabProps): React.ReactElement {
  const { sessionId, useTabInfo, useWorkspaces, t, sessions, inputActions, conversation } = props
  const { tab } = useTabInfo()
  const appOrigin = window.location.origin

  const initialRawRef = React.useRef<string | undefined>(undefined)
  if (initialRawRef.current === undefined) {
    const raw = tab.navigation?.params?.url
    initialRawRef.current = typeof raw === 'string' ? raw : ''
  }
  const initialRaw = initialRawRef.current
  const initialCheck = initialRaw === '' ? undefined : parseBrowserAddress(initialRaw, appOrigin)

  const [address, setAddress] = React.useState(initialCheck?.ok ? initialCheck.url : initialRaw)
  const [loadError, setLoadError] = React.useState(
    initialCheck !== undefined && !initialCheck.ok ? t('browser.invalid') : '',
  )
  const [guest, setGuest] = React.useState<GuestState>('acquiring')
  const [guestError, setGuestError] = React.useState('')
  const [currentUrl, setCurrentUrl] = React.useState('')
  const [pageTitle, setPageTitle] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [canGoBack, setCanGoBack] = React.useState(false)
  const [canGoForward, setCanGoForward] = React.useState(false)
  const [agentReady, setAgentReady] = React.useState(false)
  const [agentFailed, setAgentFailed] = React.useState(false)
  const [agentFailureReason, setAgentFailureReason] = React.useState<AgentFailureReason | null>(null)
  const [retryToken, setRetryToken] = React.useState(0)
  const [batch, setBatch] = React.useState<SelectionBatch>(() => emptyBatch())
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)
  const [feedbackTool, setFeedbackTool] = React.useState<FeedbackTool>('pointer')
  const [pageTool, setPageTool] = React.useState<AgentTool | null>(null)
  const [status, setStatus] = React.useState<FeedbackStatus | null>(null)
  const [visualCount, setVisualCount] = React.useState(0)
  const [screenshotClip, setScreenshotClip] = React.useState<Blob | null>(null)
  const [recordingClip, setRecordingClip] = React.useState<ScreenRecordingClip | null>(null)
  const [recording, setRecording] = React.useState(false)
  const [recordingElapsedMs, setRecordingElapsedMs] = React.useState(0)
  const [mediaBusy, setMediaBusy] = React.useState(false)
  const [working, setWorking] = React.useState(false)
  const [agentPickActive, setAgentPickActive] = React.useState(false)
  const [restoreTarget, setRestoreTarget] = React.useState<BrowserCheckpoint | null>(() =>
    initialRaw === '' ? (readCheckpoint(localCheckpointStorage(), sessionId, tab.id) ?? null) : null,
  )

  const hostRef = React.useRef<HTMLDivElement | null>(null)
  const webviewRef = React.useRef<WebviewElement | null>(null)
  const retryInjectionRef = React.useRef<(() => void) | null>(null)
  const pendingUrlRef = React.useRef(initialCheck?.ok ? initialCheck.url : '')
  const agentReadyRef = React.useRef(false)
  const currentUrlRef = React.useRef('')
  const tabActionsRef = React.useRef(tab.actions)
  const tRef = React.useRef(t)
  const mountedRef = React.useRef(true)
  const isTabOpenRef = React.useRef(props.isTabOpen)
  const navigateRef = React.useRef<(raw: string) => boolean>(() => false)
  const pageToolRef = React.useRef<AgentTool | null>(pageTool)
  const feedbackOpenRef = React.useRef(feedbackOpen)
  const feedbackToolRef = React.useRef<FeedbackTool>(feedbackTool)
  const visualCountRef = React.useRef(visualCount)
  const screenshotClipRef = React.useRef<Blob | null>(screenshotClip)
  const recordingClipRef = React.useRef<ScreenRecordingClip | null>(recordingClip)
  const recordingRef = React.useRef(recording)
  const mediaBusyRef = React.useRef(mediaBusy)
  const recordingStartedAtRef = React.useRef(0)
  const recordingTimerRef = React.useRef<number | undefined>(undefined)
  const recorderRef = React.useRef<ScreenRecordingSession | null>(null)
  const drainEventsRef = React.useRef<(raw: unknown) => void>(() => undefined)
  const drainChainRef = React.useRef<Promise<void>>(Promise.resolve())
  const keepFeedbackOpenRef = React.useRef(false)
  const batchRef = React.useRef(batch)
  const guestRef = React.useRef<GuestState>(guest)
  const tabVisibleRef = React.useRef(tab.visible !== false)
  const loadingRef = React.useRef(loading)
  const loadErrorRef = React.useRef(loadError)
  const pageTitleRef = React.useRef(pageTitle)
  const agentFailedRef = React.useRef(agentFailed)
  const navEpochRef = React.useRef(0)
  const lastPageRef = React.useRef<SnapshotPage | null>(null)
  const commandHandlerRef = React.useRef<BrowserCommandHandler | null>(null)
  const interactiveRef = React.useRef<InteractiveRequest | null>(null)

  tabActionsRef.current = tab.actions
  tRef.current = t
  currentUrlRef.current = currentUrl
  isTabOpenRef.current = props.isTabOpen
  pageToolRef.current = pageTool
  feedbackOpenRef.current = feedbackOpen
  feedbackToolRef.current = feedbackTool
  visualCountRef.current = visualCount
  screenshotClipRef.current = screenshotClip
  recordingClipRef.current = recordingClip
  recordingRef.current = recording
  mediaBusyRef.current = mediaBusy
  batchRef.current = batch
  guestRef.current = guest
  tabVisibleRef.current = tab.visible !== false
  loadingRef.current = loading
  loadErrorRef.current = loadError
  pageTitleRef.current = pageTitle
  agentFailedRef.current = agentFailed

  const applyVisualCount = React.useCallback((count: number): void => {
    const bounded = Number.isFinite(count)
      ? Math.max(0, Math.min(LIMITS.maxVisualMarks, Math.floor(count)))
      : 0
    visualCountRef.current = bounded
    setVisualCount(bounded)
  }, [])

  const applyPageTool = React.useCallback((nextTool: AgentTool | null): void => {
    pageToolRef.current = nextTool
    setPageTool(nextTool)
    const view = webviewRef.current
    if (view !== null && agentReadyRef.current) {
      void runAgentCommand(view, nextTool === null ? AGENT_DISARM : AGENT_ARM(nextTool))
    }
  }, [])

  const canAnnotateNow = React.useCallback((): boolean => {
    const url = currentUrlRef.current
    return (
      guestRef.current === 'ready' &&
      agentReadyRef.current &&
      url !== '' &&
      parseBrowserAddress(url, appOrigin).ok
    )
  }, [appOrigin])

  const cancelRecording = React.useCallback((): void => {
    if (recordingTimerRef.current !== undefined) {
      window.clearTimeout(recordingTimerRef.current)
      recordingTimerRef.current = undefined
    }
    const session = recorderRef.current
    recorderRef.current = null
    if (session !== null) session.cancel()
    if (recordingRef.current) {
      recordingRef.current = false
      setRecording(false)
      setRecordingElapsedMs(0)
    }
  }, [])

  const closeFeedback = React.useCallback(
    (cancelInteractive = true): void => {
      if (cancelInteractive && interactiveRef.current !== null) {
        commandHandlerRef.current?.cancelPending('cancelled')
      }
      cancelRecording()
      if (pageToolRef.current !== null) applyPageTool(null)
      if (feedbackOpenRef.current) {
        feedbackOpenRef.current = false
        setFeedbackOpen(false)
      }
      setStatus(null)
    },
    [applyPageTool, cancelRecording],
  )

  const clearMedia = React.useCallback((): void => {
    cancelRecording()
    screenshotClipRef.current = null
    recordingClipRef.current = null
    setScreenshotClip(null)
    setRecordingClip(null)
    setRecordingElapsedMs(0)
  }, [cancelRecording])

  const clearPendingSelections = React.useCallback((): void => {
    const next = clearBatch(batchRef.current)
    batchRef.current = next
    setBatch(next)
  }, [])

  const openFeedback = React.useCallback((): void => {
    if (!canAnnotateNow()) return
    feedbackOpenRef.current = true
    setFeedbackOpen(true)
    feedbackToolRef.current = 'pointer'
    setFeedbackTool('pointer')
    setStatus(null)
    applyPageTool('element')
    const view = webviewRef.current
    if (view !== null) {
      void readVisualCount(view).then((count) => {
        if (feedbackOpenRef.current) applyVisualCount(count)
      })
    }
  }, [applyPageTool, applyVisualCount, canAnnotateNow])

  const hasWorkspaces = typeof useWorkspaces === 'function'
  const selectedAccount = hasWorkspaces
    ? (useWorkspaces((snapshot) => storageAccountFor(snapshot, sessionId)) as string | undefined)
    : undefined
  const [storageAccount, setStorageAccount] = React.useState<string | undefined>(
    selectedAccount ?? (hasWorkspaces ? undefined : storageAccountFor({ phase: 'ready', items: [] }, sessionId)),
  )

  React.useEffect(() => {
    if (selectedAccount !== undefined) {
      setStorageAccount(selectedAccount)
      return undefined
    }
    if (!hasWorkspaces) {
      setStorageAccount(storageAccountFor({ phase: 'ready', items: [] }, sessionId))
      return undefined
    }
    const timer = window.setTimeout(() => {
      setStorageAccount((value) => value ?? storageAccountFor({ phase: 'ready', items: [] }, sessionId))
    }, WORKSPACE_FALLBACK_MS)
    return () => window.clearTimeout(timer)
  }, [hasWorkspaces, selectedAccount, sessionId])

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      window.setTimeout(() => {
        if (isTabOpenRef.current?.(sessionId, tab.id) === false) {
          removeCheckpoint(localCheckpointStorage(), sessionId, tab.id)
          removeTitle(sessionId, tab.id)
        }
      }, 0)
    }
  }, [sessionId, tab.id])

  React.useEffect(() => {
    if (!recording) return undefined
    const update = (): void => {
      setRecordingElapsedMs(
        Math.min(MAX_RECORDING_MS, Math.max(0, Date.now() - recordingStartedAtRef.current)),
      )
    }
    update()
    const timer = window.setInterval(update, 250)
    return () => window.clearInterval(timer)
  }, [recording])

  React.useEffect(
    () => () => {
      if (recordingTimerRef.current !== undefined) {
        window.clearTimeout(recordingTimerRef.current)
        recordingTimerRef.current = undefined
      }
      recorderRef.current?.cancel()
      recorderRef.current = null
    },
    [],
  )

  React.useLayoutEffect(() => {
    const host = hostRef.current
    if (host === null) return undefined
    const bridge = desktopBridge(globalThis)
    if (bridge === undefined) {
      setGuest('unsupported')
      setGuestError(tRef.current('browser.unsupported'))
      agentReadyRef.current = false
      setAgentReady(false)
      return undefined
    }
    if (storageAccount === undefined) {
      setGuest('acquiring')
      return undefined
    }
    if (tab.signal?.aborted === true) return undefined

    let cancelled = false
    let view: WebviewElement | null = null
    let localAgentReady = false
    let localAgentFailed = false
    let session: GuestLeaseSession | null = null
    let epoch = 0
    let attemptInFlight: Promise<boolean> | null = null
    let abortListener: (() => void) | null = null
    let firstDocument = true

    setGuest('acquiring')
    setGuestError('')
    setCurrentUrl('')
    currentUrlRef.current = ''
    setPageTitle('')
    setLoading(false)
    setCanGoBack(false)
    setCanGoForward(false)
    setAgentReady(false)
    agentReadyRef.current = false
    setAgentFailed(false)
    setAgentFailureReason(null)

    const teardown = (): void => {
      if (cancelled) return
      cancelled = true
      attemptInFlight = null
      commandHandlerRef.current?.cancelPending('cancelled')
      clearMedia()
      if (session !== null) void session.dispose()
      if (view !== null) {
        try {
          view.remove()
        } catch {
          // The webview is already detached.
        }
      }
      view = null
      webviewRef.current = null
      agentReadyRef.current = false
      retryInjectionRef.current = null
    }

    if (tab.signal !== undefined) {
      abortListener = (): void => {
        const wasActive = !cancelled
        teardown()
        if (wasActive && mountedRef.current) {
          setAgentReady(false)
          setAgentFailed(false)
          setGuest('failed')
          setGuestError(tRef.current('browser.guestFailed'))
        }
      }
      tab.signal.addEventListener('abort', abortListener, { once: true })
    }

    const updateAgentReady = (value: boolean): void => {
      localAgentReady = value
      agentReadyRef.current = value
      if (!cancelled) {
        setAgentReady(value)
        if (value) {
          localAgentFailed = false
          agentFailedRef.current = false
          setAgentFailed(false)
          setAgentFailureReason(null)
        }
      }
    }

    const markAgentFailed = (reason: AgentFailureReason): void => {
      localAgentReady = false
      localAgentFailed = true
      agentReadyRef.current = false
      agentFailedRef.current = true
      if (!cancelled) {
        setAgentReady(false)
        setAgentFailed(true)
        setAgentFailureReason(reason)
      }
    }

    const resetAgent = (): void => {
      epoch += 1
      attemptInFlight = null
      localAgentFailed = false
      agentFailedRef.current = false
      if (!cancelled) {
        setAgentFailed(false)
        setAgentFailureReason(null)
      }
      updateAgentReady(false)
    }

    const onOpen = (rawUrl: string): void => {
      const checked = parseBrowserAddress(rawUrl, window.location.origin)
      if (!checked.ok) return
      try {
        tabActionsRef.current?.openTab?.('browser', {
          params: { url: checked.url },
          revealIfOpened: false,
        })
      } catch {
        // The tab moved on; the popup request can be dropped.
      }
    }

    session = new GuestLeaseSession(bridge, storageAccount, onOpen)

    const applyTitle = (rawTitle: string): void => {
      const title = redactSecrets(rawTitle).slice(0, LIMITS.maxPageTitleLength)
      pageTitleRef.current = title
      setPageTitle(title)
      if (title !== '') setTitle(sessionId, tab.id, title)
      else removeTitle(sessionId, tab.id)
      if (currentUrlRef.current !== '' && parseBrowserAddress(currentUrlRef.current, window.location.origin).ok) {
        writeCheckpoint(localCheckpointStorage(), sessionId, tab.id, {
          url: currentUrlRef.current,
          title,
        })
      }
    }

    const syncNavigation = (urlHint?: string): void => {
      if (view === null || cancelled) return
      try {
        const nextUrl = typeof urlHint === 'string' && urlHint !== '' ? urlHint : view.getURL()
        if (typeof nextUrl === 'string' && nextUrl !== '' && !nextUrl.startsWith('about:')) {
          if (firstDocument) {
            firstDocument = false
            try {
              view.clearHistory?.()
            } catch {
              // History maintenance is best-effort.
            }
          }
          currentUrlRef.current = nextUrl
          setCurrentUrl(nextUrl)
          setAddress(nextUrl)
        }
        applyTitle(view.getTitle() || '')
        setCanGoBack(Boolean(typeof view.canGoBack === 'function' && view.canGoBack()))
        setCanGoForward(Boolean(typeof view.canGoForward === 'function' && view.canGoForward()))
      } catch {
        // The guest is gone; its events report it.
      }
    }

    const flushPending = async (): Promise<void> => {
      if (view === null || cancelled) return
      const target = pendingUrlRef.current
      if (target === '') return
      pendingUrlRef.current = ''
      try {
        await view.loadURL(target)
      } catch {
        if (!cancelled) {
          loadErrorRef.current = tRef.current('browser.loadFailed')
          setLoadError(loadErrorRef.current)
        }
      }
    }

    const pushMarks = (): void => {
      if (view === null || cancelled) return
      const marks = marksForUrl(batchRef.current, currentUrlRef.current)
      void runAgentCommand(view, AGENT_SET_MARKS(marks))
    }

    const clearManualMode = (resetVisual = true): void => {
      if (interactiveRef.current !== null) commandHandlerRef.current?.cancelPending('cancelled')
      if (pageToolRef.current !== null) {
        pageToolRef.current = null
        setPageTool(null)
        if (view !== null && agentReadyRef.current) void runAgentCommand(view, AGENT_DISARM)
      }
      if (feedbackOpenRef.current) {
        feedbackOpenRef.current = false
        setFeedbackOpen(false)
      }
      setStatus(null)
      clearMedia()
      if (resetVisual) applyVisualCount(0)
    }

    const clearPageForNavigation = (resetVisual = true, inPlace = false): void => {
      if (!recordingRef.current) {
        clearManualMode(resetVisual)
        return
      }
      // A recording may span user actions and page navigations. Keep the
      // overlay and recorder alive; only page-scoped annotations are dropped.
      if (interactiveRef.current !== null) commandHandlerRef.current?.cancelPending('cancelled')
      if (!inPlace) {
        applyVisualCount(0)
        screenshotClipRef.current = null
        setScreenshotClip(null)
      }
      setStatus(null)
    }

    const attemptAgent = (): Promise<boolean> => {
      if (attemptInFlight !== null) return attemptInFlight
      const attemptEpoch = epoch
      const promise = (async (): Promise<boolean> => {
        if (view === null || cancelled) return false
        if (typeof view.executeJavaScript !== 'function') {
          if (attemptEpoch === epoch && !cancelled) markAgentFailed('executeJavaScript-unavailable')
          return false
        }
        let reason: AgentFailureReason = 'handshake-failed'
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (cancelled || view === null || attemptEpoch !== epoch) return false
          const probe = await executeWithTimeout(view, AGENT_PROBE)
          if (cancelled || view === null || attemptEpoch !== epoch) return false
          if (probe.kind === 'timeout') {
            reason = 'executeJavaScript-timeout'
            break
          }
          if (probe.kind === 'error') {
            reason = 'page-error'
          } else {
            if (probe.value === AGENT_API_VERSION) {
              if (attemptEpoch === epoch) updateAgentReady(true)
              return attemptEpoch === epoch
            }
            const inject = await executeWithTimeout(view, AGENT_INJECT)
            if (cancelled || view === null || attemptEpoch !== epoch) return false
            if (inject.kind === 'timeout') {
              reason = 'executeJavaScript-timeout'
              break
            }
            if (inject.kind === 'error') {
              reason = 'page-error'
            } else if (inject.value === AGENT_API_VERSION) {
              if (attemptEpoch === epoch) updateAgentReady(true)
              return attemptEpoch === epoch
            } else {
              reason = 'handshake-failed'
            }
          }
          if (attempt < AGENT_RETRY_DELAYS_MS.length) {
            await delay(AGENT_RETRY_DELAYS_MS[attempt] ?? 300)
          }
        }
        if (attemptEpoch === epoch && !cancelled) markAgentFailed(reason)
        return false
      })()
      attemptInFlight = promise
      void promise.then(
        () => {
          if (attemptInFlight === promise) attemptInFlight = null
        },
        () => {
          if (attemptInFlight === promise) attemptInFlight = null
        },
      )
      return promise
    }

    const injectAndFlush = async (): Promise<void> => {
      const ok = await attemptAgent()
      if (!ok || cancelled || view === null) return
      if (pendingUrlRef.current !== '') await flushPending()
      if (pageToolRef.current !== null) await runAgentCommand(view, AGENT_ARM(pageToolRef.current))
      pushMarks()
    }

    const retryInjection = (): void => {
      if (cancelled || view === null) return
      epoch += 1
      attemptInFlight = null
      localAgentFailed = false
      agentFailedRef.current = false
      setAgentFailed(false)
      setAgentFailureReason(null)
      void injectAndFlush()
    }
    retryInjectionRef.current = retryInjection

    session
      .start()
      .then((reservation) => {
        if (cancelled) return
        view = document.createElement('webview') as WebviewElement
        view.className = 'dsh-browser-annotator-webview'
        view.setAttribute('name', reservation.lease)
        view.setAttribute('partition', reservation.partition)
        view.setAttribute('allowpopups', '')
        view.setAttribute('src', `about:blank#${reservation.lease}`)
        view.setAttribute('aria-label', tRef.current('browser.frameLabel'))
        view.setAttribute('data-sidebar-browser-frame', 'webview')

        view.addEventListener('did-start-navigation', (event) => {
          if (cancelled) return
          const navigation = event as WebviewNavigationEvent
          if (navigation.isMainFrame === false) return
          if (navigation.isInPlace === true) {
            clearPageForNavigation(false, true)
            return
          }
          navEpochRef.current += 1
          clearPageForNavigation()
          resetAgent()
        })
        view.addEventListener('dom-ready', () => {
          if (cancelled) return
          syncNavigation()
          void injectAndFlush()
        })
        view.addEventListener('did-start-loading', () => {
          if (cancelled) return
          loadingRef.current = true
          setLoading(true)
        })
        view.addEventListener('did-stop-loading', () => {
          if (cancelled) return
          loadingRef.current = false
          setLoading(false)
          syncNavigation()
          if (!localAgentReady && !localAgentFailed && attemptInFlight === null) void injectAndFlush()
        })
        view.addEventListener('did-navigate', (event) => {
          if (cancelled) return
          const navigation = event as WebviewNavigationEvent
          if (navigation.isMainFrame === false) return
          navEpochRef.current += 1
          loadErrorRef.current = ''
          setLoadError('')
          setStatus(null)
          clearPageForNavigation()
          syncNavigation(navigation.url)
          resetAgent()
        })
        view.addEventListener('did-navigate-in-page', (event) => {
          if (cancelled) return
          const navigation = event as WebviewNavigationEvent
          if (navigation.isMainFrame === false) return
          navEpochRef.current += 1
          loadingRef.current = false
          setLoading(false)
          clearPageForNavigation(false, true)
          syncNavigation(navigation.url)
          if (!localAgentReady && !localAgentFailed) void injectAndFlush()
          else if (localAgentReady) pushMarks()
        })
        view.addEventListener('page-title-updated', (event) => {
          if (cancelled || view === null) return
          const title = (event as WebviewTitleEvent).title
          const fallback = view.getTitle() ?? ''
          applyTitle(typeof title === 'string' && title !== '' ? title : fallback)
        })
        view.addEventListener('did-fail-load', (event) => {
          if (cancelled) return
          const failure = event as WebviewFailEvent
          if (failure.isMainFrame === true && failure.errorCode !== -3) {
            commandHandlerRef.current?.cancelPending('cancelled')
            if (feedbackOpenRef.current) {
              feedbackOpenRef.current = false
              setFeedbackOpen(false)
            }
            if (pageToolRef.current !== null) {
              pageToolRef.current = null
              setPageTool(null)
            }
            applyVisualCount(0)
            clearMedia()
            loadErrorRef.current = tRef.current('browser.loadFailed')
            setLoadError(loadErrorRef.current)
            loadingRef.current = false
            setLoading(false)
            epoch += 1
            attemptInFlight = null
            localAgentFailed = false
            setAgentFailed(false)
            setAgentFailureReason(null)
            updateAgentReady(false)
          }
        })
        const lost = (): void => {
          if (cancelled) return
          commandHandlerRef.current?.cancelPending('cancelled')
          if (feedbackOpenRef.current) {
            feedbackOpenRef.current = false
            setFeedbackOpen(false)
          }
          if (pageToolRef.current !== null) {
            pageToolRef.current = null
            setPageTool(null)
          }
          applyVisualCount(0)
          clearMedia()
          setGuest('failed')
          setGuestError(tRef.current('browser.guestFailed'))
          loadingRef.current = false
          setLoading(false)
          epoch += 1
          attemptInFlight = null
          localAgentFailed = false
          agentFailedRef.current = false
          setAgentFailed(false)
          setAgentFailureReason(null)
          updateAgentReady(false)
        }
        view.addEventListener('render-process-gone', lost)
        view.addEventListener('destroyed', lost)

        webviewRef.current = view
        host.appendChild(view)
        setGuest('ready')
      })
      .catch(() => {
        if (cancelled) return
        setGuest('failed')
        setGuestError(tRef.current('browser.guestFailed'))
        setAgentFailed(false)
        updateAgentReady(false)
      })

    return () => {
      if (abortListener !== null && tab.signal !== undefined) {
        tab.signal.removeEventListener('abort', abortListener)
      }
      teardown()
    }
  }, [storageAccount, retryToken, tab.id, sessionId, initialRaw])

  const navigate = (raw: string): boolean => {
    const checked = parseBrowserAddress(raw, window.location.origin)
    if (!checked.ok) {
      loadErrorRef.current = tRef.current('browser.invalid')
      setLoadError(loadErrorRef.current)
      return false
    }
    loadErrorRef.current = ''
    setLoadError('')
    setAddress(checked.url)
    setRestoreTarget(null)
    const view = webviewRef.current
    if (view === null || guest !== 'ready') {
      pendingUrlRef.current = checked.url
      return true
    }
    pendingUrlRef.current = ''
    void view.loadURL(checked.url).catch(() => {
      if (mountedRef.current) {
        loadErrorRef.current = tRef.current('browser.loadFailed')
        setLoadError(loadErrorRef.current)
      }
    })
    return true
  }
  navigateRef.current = navigate

  const lastNavigationRef = React.useRef({ revision: tab.navigation?.revision, raw: initialRaw })
  React.useEffect(() => {
    const revision = tab.navigation?.revision
    const raw = typeof tab.navigation?.params?.url === 'string' ? tab.navigation.params.url : ''
    if (revision === lastNavigationRef.current.revision && raw === lastNavigationRef.current.raw) return
    lastNavigationRef.current = { revision, raw }
    if (raw !== '') navigateRef.current(raw)
  }, [tab.navigation?.revision, tab.navigation?.params?.url])

  const retry = (): void => {
    const checked = parseBrowserAddress(address, window.location.origin)
    if (checked.ok) pendingUrlRef.current = checked.url
    setGuestError('')
    loadErrorRef.current = ''
    setLoadError('')
    setRetryToken((value) => value + 1)
  }

  const retryAgent = (): void => {
    setAgentFailed(false)
    setAgentFailureReason(null)
    retryInjectionRef.current?.()
  }

  const reload = (): void => {
    try {
      webviewRef.current?.reload()
    } catch {
      // Guest gone.
    }
  }

  const goBack = (): void => {
    try {
      webviewRef.current?.goBack()
    } catch {
      // Guest gone.
    }
  }

  const goForward = (): void => {
    try {
      webviewRef.current?.goForward()
    } catch {
      // Guest gone.
    }
  }

  React.useEffect(() => {
    const dispose = tabActionsRef.current?.bindCommands?.({ refresh: reload })
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, [tab.actions, tab.id])

  const waitForCondition = async (
    predicate: () => boolean,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<'ok' | 'timeout' | 'aborted'> => {
    if (signal.aborted) return 'aborted'
    if (predicate()) return 'ok'
    return new Promise((resolve) => {
      const started = Date.now()
      let timer: number | undefined
      let settled = false
      const cleanup = (): void => {
        if (timer !== undefined) window.clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
      }
      const finish = (result: 'ok' | 'timeout' | 'aborted'): void => {
        if (settled) return
        settled = true
        cleanup()
        resolve(result)
      }
      const onAbort = (): void => finish('aborted')
      const poll = (): void => {
        if (signal.aborted) {
          finish('aborted')
          return
        }
        if (predicate()) {
          finish('ok')
          return
        }
        if (Date.now() - started >= timeoutMs) {
          finish('timeout')
          return
        }
        timer = window.setTimeout(poll, 25)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      poll()
    })
  }

  const ensureAgentForCommand = async (timeoutMs: number, signal: AbortSignal): Promise<boolean> => {
    if (signal.aborted) return false
    if (agentReadyRef.current) return true
    if (agentFailedRef.current) retryInjectionRef.current?.()
    const result = await waitForCondition(
      () => agentReadyRef.current || agentFailedRef.current,
      timeoutMs,
      signal,
    )
    return result === 'ok' && agentReadyRef.current
  }

  const buildPageState = (): PageState => {
    const last = lastPageRef.current
    const matching = last !== null && last.url === currentUrlRef.current ? last : null
    const viewport =
      matching?.viewport ?? {
        width: Math.max(1, Number.isFinite(window.innerWidth) ? window.innerWidth : 1),
        height: Math.max(1, Number.isFinite(window.innerHeight) ? window.innerHeight : 1),
        dpr: Math.max(0.1, Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1),
      }
    const page: PageState = {
      url: currentUrlRef.current,
      title: pageTitleRef.current,
      viewport,
      scroll: matching?.scroll ?? { x: 0, y: 0 },
      loading: loadingRef.current,
    }
    if (loadErrorRef.current !== '') page.error = loadErrorRef.current
    return page
  }

  const navigateForCommand = async (
    input: import('../shared/tools').NavigateCommandArgs,
    signal: AbortSignal,
  ): Promise<PageState & { ready: boolean }> => {
    if (signal.aborted) throw new BrowserCommandFailure('cancelled', 'The browser command was cancelled.')
    if (guestRef.current !== 'ready' || webviewRef.current === null) {
      const guestReady = await waitForCondition(
        () => guestRef.current === 'ready' && webviewRef.current !== null,
        10_000,
        signal,
      )
      if (guestReady === 'aborted') throw new BrowserCommandFailure('cancelled', 'The browser command was cancelled.')
      if (guestReady === 'timeout') throw new BrowserCommandFailure('browser-not-open', 'The Browser tab did not become ready in time.')
    }
    const view = webviewRef.current
    if (view === null || guestRef.current !== 'ready') {
      throw new BrowserCommandFailure('browser-not-open', 'Open the Browser tab first.')
    }
    pendingUrlRef.current = ''
    const before = navEpochRef.current
    const fail = (error: BrowserCommandFailure): never => {
      loadingRef.current = false
      setLoading(false)
      throw error
    }
    if (input.action === 'open') {
      const checked = parseBrowserAddress(input.url ?? '', appOrigin)
      if (!checked.ok) throw new BrowserCommandFailure('invalid-url', 'Enter a valid HTTP(S) address.')
      loadingRef.current = true
      setLoading(true)
      try {
        await view.loadURL(checked.url)
      } catch {
        fail(new BrowserCommandFailure('navigation-failed', 'The page could not be loaded.'))
      }
    } else if (input.action === 'back' || input.action === 'forward') {
      const canGo = input.action === 'back' ? view.canGoBack() : view.canGoForward()
      if (!canGo) throw new BrowserCommandFailure('navigation-failed', 'There is no page to navigate to.')
      loadingRef.current = true
      setLoading(true)
      try {
        if (input.action === 'back') view.goBack()
        else view.goForward()
      } catch {
        fail(new BrowserCommandFailure('navigation-failed', 'The page could not be loaded.'))
      }
    } else {
      loadingRef.current = true
      setLoading(true)
      try {
        view.reload()
      } catch {
        fail(new BrowserCommandFailure('navigation-failed', 'The page could not be reloaded.'))
      }
    }
    const started = await waitForCondition(() => navEpochRef.current > before, 5000, signal)
    if (started === 'aborted') fail(new BrowserCommandFailure('cancelled', 'The browser command was cancelled.'))
    if (started === 'timeout') fail(new BrowserCommandFailure('navigation-timeout', 'The page did not start loading in time.'))
    const loaded = await waitForCondition(() => !loadingRef.current, 10_000, signal)
    if (loaded === 'aborted') fail(new BrowserCommandFailure('cancelled', 'The browser command was cancelled.'))
    if (loaded === 'timeout') fail(new BrowserCommandFailure('navigation-timeout', 'The page did not finish loading in time.'))
    if (loadErrorRef.current !== '') throw new BrowserCommandFailure('navigation-failed', loadErrorRef.current)
    const ready = await ensureAgentForCommand(3000, signal)
    if (signal.aborted) throw new BrowserCommandFailure('cancelled', 'The browser command was cancelled.')
    if (!ready) {
      if (loadErrorRef.current !== '') throw new BrowserCommandFailure('navigation-failed', loadErrorRef.current)
      throw new BrowserCommandFailure('agent-unavailable', 'The page agent did not become ready.')
    }
    const page = buildPageState()
    return { ...page, ready: true }
  }

  const runAgentForCommand = async (command: AgentRunCommand, signal: AbortSignal): Promise<AgentRunOutcome> => {
    if (signal.aborted) {
      return { ok: false, error: { code: 'cancelled', message: 'The browser command was cancelled.' } }
    }
    const view = webviewRef.current
    if (view === null || typeof view.executeJavaScript !== 'function') {
      return { ok: false, error: { code: 'agent-unavailable', message: 'The page agent is not available.' } }
    }
    const code = AGENT_RUN(JSON.stringify(command))
    const outcome = await executeWithSignalTimeout(view, code, 5000, signal)
    if (outcome.kind === 'cancelled') {
      return { ok: false, error: { code: 'cancelled', message: 'The browser command was cancelled.' } }
    }
    if (outcome.kind === 'timeout') {
      return { ok: false, error: { code: 'timeout', message: 'The page did not respond in time.' } }
    }
    if (outcome.kind === 'error') {
      return { ok: false, error: { code: 'agent-unavailable', message: 'The page agent could not run the command.' } }
    }
    if (typeof outcome.value !== 'string') {
      return { ok: false, error: { code: 'internal-error', message: 'The page returned an invalid result.' } }
    }
    if (outcome.value.length > LIMITS.maxAgentResultLength) {
      return { ok: false, error: { code: 'internal-error', message: 'The page returned a result that was too large.' } }
    }
    let raw: unknown
    try {
      raw = JSON.parse(outcome.value) as unknown
    } catch {
      return { ok: false, error: { code: 'internal-error', message: 'The page returned an invalid result.' } }
    }
    const parsed = parseAgentRunResult(command, raw)
    if (parsed === null) {
      return { ok: false, error: { code: 'internal-error', message: 'The page returned an invalid result.' } }
    }
    if (parsed.ok && parsed.action === 'snapshot') lastPageRef.current = parsed.page
    return parsed
  }

  const batchSummaries = (): AnnotationSummary[] =>
    batchRef.current.items.map((item) => ({
      id: item.id,
      order: item.order,
      scope: item.scope,
      label: item.label,
      pageTitle: item.page.title,
      pageUrl: redactUrlForContext(item.page.url),
      comment: item.comment,
      capturedAt: item.capturedAt,
      locatorCount: item.element?.locators.length ?? 0,
    }))

  const addBatchSelection = (
    raw: import('../shared/contract').RawSelection,
    comment: string,
  ): { ok: true; selection: import('../shared/contract').PendingSelection; pendingCount: number } | { ok: false; error: BrowserError } => {
    if (batchRef.current.items.length >= LIMITS.maxItems) {
      return { ok: false, error: { code: 'selection-limit', message: 'Selection limit reached (12).' } }
    }
    const added = addSelection(batchRef.current, raw, {
      id: createSelectionId(),
      capturedAt: new Date().toISOString(),
    })
    if (!added.added) {
      return { ok: false, error: { code: 'selection-limit', message: 'Selection limit reached (12).' } }
    }
    let next = added.batch
    const id = next.items[next.items.length - 1]!.id
    if (comment !== '') next = changeComment(next, id, comment)
    const selection = next.items.find((item) => item.id === id)!
    batchRef.current = next
    setBatch(next)
    setStatus(null)
    return { ok: true, selection, pendingCount: next.items.length }
  }

  const finishInteractive = (result: InteractiveResult): void => {
    const active = interactiveRef.current
    if (active === null) return
    interactiveRef.current = null
    setAgentPickActive(false)
    setStatus(null)
    if (pageToolRef.current !== null) applyPageTool(null)
    if (feedbackOpenRef.current && !keepFeedbackOpenRef.current) {
      feedbackOpenRef.current = false
      setFeedbackOpen(false)
    }
    active.resolve(result)
  }

  const pickInteractive = async (
    pickMode: PickMode,
    comment: string,
    signal: AbortSignal,
  ): Promise<InteractiveResult> => {
    if (signal.aborted) {
      return { ok: false, error: { code: 'cancelled', message: 'The selection was cancelled.' } }
    }
    if (!tabVisibleRef.current || guestRef.current !== 'ready') {
      return { ok: false, error: { code: 'browser-hidden', message: 'The Browser tab is not visible.' } }
    }
    if (!agentReadyRef.current) {
      const ready = await ensureAgentForCommand(3000, signal)
      if (signal.aborted) return { ok: false, error: { code: 'cancelled', message: 'The selection was cancelled.' } }
      if (!ready) {
        return { ok: false, error: { code: 'agent-unavailable', message: 'The page agent is not ready.' } }
      }
    }
    if (interactiveRef.current !== null) {
      return { ok: false, error: { code: 'browser-busy', message: 'A selection request is already active.' } }
    }
    return new Promise<InteractiveResult>((resolve) => {
      let timer: number | undefined
      let settled = false
      const onAbort = (): void => {
        finishInteractive({ ok: false, error: { code: 'cancelled', message: 'The selection was cancelled.' } })
      }
      const cleanup = (): void => {
        if (timer !== undefined) {
          window.clearTimeout(timer)
          timer = undefined
        }
        signal.removeEventListener('abort', onAbort)
      }
      const settle = (result: InteractiveResult): void => {
        if (settled) return
        settled = true
        cleanup()
        resolve(result)
      }
      interactiveRef.current = { comment, resolve: settle }
      setAgentPickActive(true)
      setStatus({ text: tRef.current('pick.agentRequested'), tone: 'info' })
      feedbackOpenRef.current = true
      setFeedbackOpen(true)
      feedbackToolRef.current = 'pointer'
      setFeedbackTool('pointer')
      applyPageTool(pickMode)
      signal.addEventListener('abort', onAbort, { once: true })
      timer = window.setTimeout(() => {
        finishInteractive({ ok: false, error: { code: 'timeout', message: 'The selection request timed out.' } })
      }, INTERACTIVE_PICK_TIMEOUT_MS)
      if (signal.aborted) onAbort()
    })
  }

  React.useEffect(() => {
    if (tab.visible !== false) return
    if (interactiveRef.current !== null) commandHandlerRef.current?.cancelPending('browser-hidden')
    if (pageToolRef.current !== null || feedbackOpenRef.current) closeFeedback(false)
  }, [tab.visible, closeFeedback])

  React.useEffect(() => {
    if (tab.visible === false) return undefined
    if (pageTool === null && !feedbackOpen) return undefined
    let stopped = false
    let running = false
    const timer = window.setInterval(() => {
      if (stopped || running) return
      const view = webviewRef.current
      if (view === null || !agentReadyRef.current) return
      running = true
      void drainAgentQueue(view, () => !stopped).finally(() => {
        running = false
      })
    }, PICK_POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [pageTool, tab.visible, feedbackOpen, applyVisualCount])

  const marksSignature = batch.items
    .map((item) =>
      [
        item.id,
        item.order,
        item.scope,
        item.comment,
        item.documentRect.x,
        item.documentRect.y,
        item.documentRect.width,
        item.documentRect.height,
        item.page.url,
      ].join(':'),
    )
    .join('|')
  const marks = React.useMemo(
    () => marksForUrl(batch, currentUrl),
    // Comments travel with the mark geometry so the page can show saved comment chips.
    [marksSignature, currentUrl],
  )

  React.useEffect(() => {
    if (!agentReady || guest !== 'ready') return
    const view = webviewRef.current
    if (view === null) return
    void runAgentCommand(view, AGENT_SET_MARKS(marks))
  }, [marks, agentReady, guest])

  React.useEffect(() => {
    if (!agentReady || guest !== 'ready') return
    const view = webviewRef.current
    if (view === null) return
    void runAgentCommand(view, AGENT_SET_FEEDBACK_OPEN(feedbackOpen))
  }, [feedbackOpen, agentReady, guest])

  const processAgentDrain = (raw: unknown): void => {
    const parsed = parseAgentDrain(raw)
    if (parsed.dropped > 0) {
      setStatus({ text: tRef.current('pick.malformed'), tone: 'error' })
    }
    for (const event of parsed.events) {
      if (event.type === 'visual') {
        applyVisualCount(event.count)
      } else if (event.type === 'comment') {
        const target = batchRef.current.items.find((item) => item.order === event.order)
        if (target !== undefined) {
          const next = changeComment(batchRef.current, target.id, event.comment)
          if (next !== batchRef.current) {
            batchRef.current = next
            setBatch(next)
          }
        }
      } else if (event.type === 'pick') {
        const activeInteractive = interactiveRef.current
        if (activeInteractive !== null) {
          const added = addBatchSelection(event.selection, activeInteractive.comment)
          if (added.ok) {
            finishInteractive({
              ok: true,
              selection: added.selection,
              pendingCount: added.pendingCount,
            })
          } else {
            finishInteractive({ ok: false, error: added.error })
          }
          continue
        }
        const result = addSelection(batchRef.current, event.selection, {
          id: createSelectionId(),
          capturedAt: new Date().toISOString(),
        })
        batchRef.current = result.batch
        setBatch(result.batch)
        if (!result.added) {
          setStatus({ text: tRef.current('selections.limit'), tone: 'error' })
        } else {
          if (parsed.dropped === 0) setStatus(null)
        }
      } else if (event.type === 'cancel') {
        if (interactiveRef.current !== null) {
          finishInteractive({
            ok: false,
            error: { code: 'cancelled', message: 'The selection was cancelled.' },
          })
        } else {
          pageToolRef.current = null
          setPageTool(null)
          feedbackOpenRef.current = false
          setFeedbackOpen(false)
          setStatus(null)
          clearPendingSelections()
        }
      } else if (event.type === 'error') {
        if (interactiveRef.current !== null) {
          finishInteractive({
            ok: false,
            error: { code: 'agent-unavailable', message: 'The page could not complete the selection.' },
          })
        } else {
          setStatus({ text: event.message || tRef.current('pick.agentError'), tone: 'error' })
        }
      }
    }
  }
  drainEventsRef.current = processAgentDrain

  const drainAgentQueue = React.useCallback(
    (view: WebviewElement, shouldProcess?: () => boolean): Promise<void> => {
      const next = drainChainRef.current
        .then(async () => {
          let raw: unknown
          try {
            raw = await view.executeJavaScript(AGENT_DRAIN, false)
          } catch {
            return
          }
          if (shouldProcess !== undefined && !shouldProcess()) return
          drainEventsRef.current(raw)
        })
        .catch(() => undefined)
      drainChainRef.current = next
      return next
    },
    [],
  )

  const canAnnotate =
    guest === 'ready' &&
    agentReady &&
    currentUrl !== '' &&
    parseBrowserAddress(currentUrl, window.location.origin).ok
  const hasAnnotations =
    visualCount > 0 ||
    batch.items.length > 0 ||
    screenshotClip !== null ||
    recordingClip !== null ||
    recording

  const toggleFeedback = (): void => {
    if (working) return
    if (feedbackOpenRef.current) {
      closeFeedback()
      clearPendingSelections()
    } else {
      openFeedback()
    }
  }

  const selectFeedbackTool = (tool: FeedbackTool): void => {
    if (!feedbackOpenRef.current || working || interactiveRef.current !== null) return
    feedbackToolRef.current = tool
    setFeedbackTool(tool)
    setStatus(null)
    if (tool === 'interact') {
      const view = webviewRef.current
      if (view !== null && agentReadyRef.current) void drainAgentQueue(view)
      applyPageTool(null)
    } else {
      applyPageTool(tool === 'pointer' ? 'element' : tool)
    }
  }

  const handleCaptureScreenshot = async (): Promise<void> => {
    if (working || interactiveRef.current !== null || mediaBusyRef.current || recordingRef.current) return
    const view = webviewRef.current
    if (view === null) {
      setStatus({ text: tRef.current('feedback.screenshotFailed'), tone: 'error' })
      return
    }
    const pageUrl = currentUrlRef.current
    mediaBusyRef.current = true
    setMediaBusy(true)
    try {
      if (agentReadyRef.current) {
        await drainAgentQueue(view)
        if (currentUrlRef.current !== pageUrl || !feedbackOpenRef.current) return
        await runAgentCommand(view, AGENT_SET_MARKS(marksForUrl(batchRef.current, currentUrlRef.current)))
        await delay(70)
      }
      const blob = await captureViewportScreenshot(view)
      if (currentUrlRef.current !== pageUrl || !feedbackOpenRef.current) return
      if (blob === null) {
        setStatus({ text: tRef.current('feedback.screenshotFailed'), tone: 'error' })
        return
      }
      screenshotClipRef.current = blob
      setScreenshotClip(blob)
      setStatus({ text: tRef.current('feedback.screenshotSaved'), tone: 'success' })
    } finally {
      mediaBusyRef.current = false
      setMediaBusy(false)
    }
  }

  const finishRecording = React.useCallback(async (announce = true): Promise<ScreenRecordingClip | null> => {
    if (recordingTimerRef.current !== undefined) {
      window.clearTimeout(recordingTimerRef.current)
      recordingTimerRef.current = undefined
    }
    const session = recorderRef.current
    if (session === null) return null
    recorderRef.current = null
    recordingRef.current = false
    setRecording(false)
    setRecordingElapsedMs(0)
    mediaBusyRef.current = true
    setMediaBusy(true)
    try {
      const clip = await session.stop()
      if (clip === null) {
        if (announce) setStatus({ text: tRef.current('feedback.recordingEmpty'), tone: 'error' })
        return null
      }
      recordingClipRef.current = clip
      setRecordingClip(clip)
      if (announce) {
        setStatus({
          text: tRef.current('feedback.recordingSaved', {
            time: formatRecordingDuration(clip.durationMs),
          }),
          tone: 'success',
        })
      }
      return clip
    } catch {
      if (announce) setStatus({ text: tRef.current('feedback.recordingEmpty'), tone: 'error' })
      return null
    } finally {
      mediaBusyRef.current = false
      setMediaBusy(false)
    }
  }, [])

  const startRecording = async (): Promise<void> => {
    if (
      working ||
      interactiveRef.current !== null ||
      mediaBusyRef.current ||
      recordingRef.current ||
      !feedbackOpenRef.current
    ) {
      return
    }
    const view = webviewRef.current
    if (view === null) {
      setStatus({ text: tRef.current('feedback.recordingFailed'), tone: 'error' })
      return
    }
    const pageUrl = currentUrlRef.current
    mediaBusyRef.current = true
    setMediaBusy(true)
    try {
      const session = await startScreenRecording(view)
      if (!feedbackOpenRef.current || currentUrlRef.current !== pageUrl) {
        session.cancel()
        return
      }
      recorderRef.current = session
      recordingStartedAtRef.current = Date.now()
      // Recording is for showing real page interactions by default; switching
      // to any annotation tool re-arms that tool without stopping the clip.
      feedbackToolRef.current = 'interact'
      setFeedbackTool('interact')
      if (pageToolRef.current !== null) applyPageTool(null)
      recordingRef.current = true
      recordingClipRef.current = null
      setRecordingClip(null)
      setRecordingElapsedMs(0)
      setRecording(true)
      setStatus(null)
      recordingTimerRef.current = window.setTimeout(() => {
        void finishRecording()
      }, MAX_RECORDING_MS)
    } catch {
      setStatus({ text: tRef.current('feedback.recordingFailed'), tone: 'error' })
    } finally {
      mediaBusyRef.current = false
      setMediaBusy(false)
    }
  }

  const handleToggleRecording = (): void => {
    if (working || interactiveRef.current !== null || mediaBusyRef.current) return
    if (recordingRef.current) void finishRecording()
    else void startRecording()
  }

  const handleClearAnnotations = async (): Promise<void> => {
    if (working || interactiveRef.current !== null || mediaBusyRef.current) return
    clearMedia()
    const view = webviewRef.current
    if (view !== null && agentReadyRef.current) await runAgentCommand(view, AGENT_CLEAR_VISUAL)
    applyVisualCount(0)
    const next = clearBatch(batchRef.current)
    batchRef.current = next
    setBatch(next)
    setStatus(null)
  }

  const handleCloseFeedback = (): void => {
    if (working) return
    closeFeedback()
    clearPendingSelections()
  }

  React.useEffect(() => {
    if (!feedbackOpen) return undefined
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || working) return
      event.preventDefault()
      event.stopPropagation()
      handleCloseFeedback()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [feedbackOpen, working])

  const handleSendFeedback = async (): Promise<void> => {
    if (working || mediaBusyRef.current) return
    if (interactiveRef.current !== null) {
      keepFeedbackOpenRef.current = true
      commandHandlerRef.current?.cancelPending('cancelled')
      keepFeedbackOpenRef.current = false
    }
    setWorking(true)
    setStatus(null)
    const toolBeforeSend = pageToolRef.current
    try {
      if (recordingRef.current) {
        const stopped = await finishRecording(false)
        if (stopped === null) {
          setStatus({ text: tRef.current('feedback.recordingEmpty'), tone: 'error' })
          return
        }
      }
      const view = webviewRef.current
      let pageUrl = currentUrlRef.current
      let pageTitleNow = pageTitleRef.current
      if (view !== null && agentReadyRef.current) {
        await runAgentCommand(view, AGENT_COMMIT_COMMENT)
        await drainAgentQueue(view)
        pageUrl = currentUrlRef.current
        pageTitleNow = pageTitleRef.current
      }
      const items = batchRef.current.items
      let marks = visualCountRef.current
      if (view !== null && agentReadyRef.current) marks = await readVisualCount(view)
      applyVisualCount(marks)
      const screenshotNow = screenshotClipRef.current
      const recordingNow = recordingClipRef.current
      if (
        items.length === 0 &&
        marks === 0 &&
        screenshotNow === null &&
        recordingNow === null
      ) {
        setStatus({ text: tRef.current('feedback.empty'), tone: 'error' })
        return
      }
      const needsLiveScreenshot = items.length > 0 || marks > 0
      const explicitScreenshot = screenshotNow !== null
      const needsScreenshot = needsLiveScreenshot || explicitScreenshot
      if (toolBeforeSend !== null) applyPageTool(null)
      if (needsLiveScreenshot && view !== null && agentReadyRef.current) {
        await runAgentCommand(view, AGENT_SET_MARKS(marksForUrl(batchRef.current, pageUrl)))
        await delay(70)
      }
      const boundSession = sessions.binding(sessionId)?.session
      const snapshot =
        boundSession !== undefined && typeof boundSession.getSnapshot === 'function'
          ? boundSession.getSnapshot()
          : undefined
      const uploadImages = snapshot === undefined ? true : snapshot.subagent === null
      const result = await stageFeedbackInComposer({
        items,
        currentPageUrl: pageUrl,
        pageTitle: pageTitleNow,
        visualAnnotationCount: marks,
        sessionId,
        inputActions,
        conversation,
        uploadImages,
        includeScreenshot: needsScreenshot,
        explicitScreenshot,
        captureScreenshot: needsScreenshot
          ? async (): Promise<Blob | undefined> => {
              if (needsLiveScreenshot) {
                if (view === null) return undefined
                return (await captureViewportScreenshot(view)) ?? undefined
              }
              return screenshotNow ?? undefined
            }
          : undefined,
        recording:
          recordingNow === null
            ? undefined
            : {
                blob: recordingNow.blob,
                name: 'browser-recording.webm',
                durationMs: recordingNow.durationMs,
                mimeType: recordingNow.mimeType,
              },
      })
      if (result.ok) {
        const next = clearBatch(batchRef.current)
        batchRef.current = next
        setBatch(next)
        applyVisualCount(0)
        clearMedia()
        if (view !== null && agentReadyRef.current) {
          await runAgentCommand(view, AGENT_CLEAR_VISUAL)
          await runAgentCommand(view, AGENT_SET_MARKS([]))
        }
        closeFeedback()
      } else {
        setStatus({ text: sendFailureText(result.reason, tRef.current), tone: 'error' })
      }
    } catch {
      setStatus({ text: tRef.current('send.sendFailed'), tone: 'error' })
    } finally {
      setWorking(false)
      if (feedbackOpenRef.current && canAnnotateNow()) {
        const activeTool = feedbackToolRef.current
        if (activeTool !== 'interact') {
          applyPageTool(activeTool === 'pointer' ? 'element' : activeTool)
        }
      }
    }
  }

  if (commandHandlerRef.current === null) {
    const commandBatch = {
      list: () => batchRef.current.items,
      add: (raw: import('../shared/contract').RawSelection, comment: string) => addBatchSelection(raw, comment),
      remove: (id: string) => {
        const next = removeSelection(batchRef.current, id)
        if (next === batchRef.current) return false
        batchRef.current = next
        setBatch(next)
        setStatus(null)
        return true
      },
      clear: () => {
        const next = clearBatch(batchRef.current)
        batchRef.current = next
        setBatch(next)
      },
      summaries: () => batchSummaries(),
    }
    commandHandlerRef.current = createBrowserCommandHandler({
      sessionId,
      tabId: tab.id,
      isVisible: () =>
        tabVisibleRef.current,
      activate: () => {
        try {
          webviewRef.current?.focus()
        } catch {
          // The guest may be gone.
        }
      },
      page: buildPageState,
      navigate: navigateForCommand,
      ensureAgent: ensureAgentForCommand,
      runAgent: runAgentForCommand,
      batch: commandBatch,
      pickInteractive,
      native: {
        available: () => {
          const view = webviewRef.current
          return view !== null && hasNativeInput(view)
        },
        click: async (center) => {
          const view = webviewRef.current
          if (view === null || !hasNativeInput(view) || typeof view.sendInputEvent !== 'function') return false
          try {
            for (const event of clickInputEvents(center)) await view.sendInputEvent(event)
            return true
          } catch {
            return false
          }
        },
        insertText: async (text) => {
          const view = webviewRef.current
          if (view === null || typeof view.insertText !== 'function') return false
          try {
            await view.insertText(text)
            return true
          } catch {
            return false
          }
        },
        pressKey: async (key) => {
          const view = webviewRef.current
          if (view === null || typeof view.sendInputEvent !== 'function') {
            throw new Error('Native key input is unavailable.')
          }
          for (const event of keyDownUpEvents(key)) await view.sendInputEvent(event)
        },
      },
    })
  }

  const bridgeHandle = props.bridge
  React.useEffect(() => {
    if (bridgeHandle === undefined) return undefined
    const executor: BrowserTabExecutor = {
      tabId: tab.id,
      sessionId,
      isVisible: () =>
        tabVisibleRef.current,
      activate: () => {
        try {
          webviewRef.current?.focus()
        } catch {
          // The guest may be gone.
        }
      },
      execute: async (name, args, signal) => {
        if (feedbackOpenRef.current || pageToolRef.current !== null) closeFeedback()
        return commandHandlerRef.current!.execute(name, args, signal)
      },
    }
    const dispose = bridgeHandle.registerTab(executor)
    bridgeHandle.markTabActive(sessionId, tab.id)
    return dispose
  }, [sessionId, tab.id, closeFeedback])

  React.useEffect(() => {
    if (tab.visible !== false) props.bridge?.markTabActive(sessionId, tab.id)
  }, [currentUrl, props.bridge, sessionId, tab.id, tab.visible])

  const externalUrl =
    currentUrl !== '' && parseBrowserAddress(currentUrl, window.location.origin).ok ? currentUrl : undefined
  const openExternal =
    externalUrl === undefined
      ? undefined
      : (): void => {
          try {
            window.open(externalUrl, '_blank', 'noopener,noreferrer')
          } catch {
            // Popup blocking is outside this plugin's control.
          }
        }

  const canRestore = restoreTarget !== null && guest === 'ready'
  const barDisabled = guest === 'unsupported'
  const showRestore = canRestore && currentUrl === '' && !loading
  const showEmptyState = guest === 'ready' && currentUrl === '' && !loading && !showRestore

  let stateTitle: string | null = null
  if (guest === 'unsupported') stateTitle = guestError || t('browser.unsupported')
  else if (guest === 'failed') stateTitle = guestError || t('browser.guestFailed')
  else if (guest === 'acquiring') stateTitle = t('browser.preparing')
  else if (showEmptyState) stateTitle = t('browser.empty')

  const agentState: AgentState =
    guest === 'unsupported'
      ? 'unavailable'
      : guest === 'failed'
        ? 'failed'
        : guest !== 'ready'
          ? 'loading'
          : agentReady
            ? 'ready'
            : agentFailed
              ? 'failed'
              : 'loading'

  const agentStatusText =
    guest === 'unsupported'
      ? t('browser.unsupported')
      : guest === 'failed'
        ? t('browser.guestFailed')
        : guest === 'acquiring'
          ? t('browser.preparing')
          : agentReady
            ? t('browser.agentReady')
            : agentFailed
              ? t('browser.agentUnavailable')
              : t('browser.agentPreparing')
  const agentFailureText =
    agentFailureReason === null ? t('browser.agentUnavailable') : t(`browser.agentFailure.${agentFailureReason}`)
  return (
    <div
      className="dsh-browser-annotator-root"
      data-browser-agent={agentState}
      data-browser-url={currentUrl}
      data-feedback-open={feedbackOpen ? 'true' : 'false'}
      data-feedback-tool={feedbackTool}
      data-selection-count={batch.items.length}
      data-visual-count={visualCount}
      data-screenshot-ready={screenshotClip !== null}
      data-recording={recording}
      data-recording-ready={recordingClip !== null}
      onPointerDown={() => props.bridge?.markTabActive(sessionId, tab.id)}
      onFocus={() => props.bridge?.markTabActive(sessionId, tab.id)}
    >
      <style>{STYLES}</style>
      <BrowserBar
        address={address}
        loading={loading}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        disabled={barDisabled}
        annotationToggle={
          guest === 'ready' && currentUrl !== '' ? (
            <FeedbackToggle
              open={feedbackOpen}
              canAnnotate={canAnnotate}
              toggleHint={agentStatusText}
              working={working}
              t={t}
              onToggle={toggleFeedback}
            />
          ) : undefined
        }
        t={t}
        onAddressChange={setAddress}
        onSubmit={() => navigate(address)}
        onBack={goBack}
        onForward={goForward}
        onReload={reload}
        onOpenExternal={openExternal}
      />
      {loadError !== '' ? (
        <div className="dsh-browser-annotator-notice dsh-browser-annotator-notice--error" role="alert">
          <span>{loadError}</span>
          <button type="button" className="dsh-browser-annotator-notice__action" onClick={() => navigate(address)}>
            {t('browser.retry')}
          </button>
        </div>
      ) : null}
      {guest === 'ready' && agentFailed ? (
        <div className="dsh-browser-annotator-notice dsh-browser-annotator-notice--error" role="alert">
          <span>{agentFailureText}</span>
          <button type="button" className="dsh-browser-annotator-notice__action" onClick={retryAgent}>
            {t('browser.retry')}
          </button>
        </div>
      ) : null}
      <div
        className="dsh-browser-annotator-page"
        aria-label={pageTitle === '' ? t('browser.frameLabel') : pageTitle}
      >
        <div ref={hostRef} className="dsh-browser-annotator-page-host" />
        {stateTitle !== null ? (
          <div
            className={`dsh-browser-annotator-state${guest === 'failed' ? ' dsh-browser-annotator-state--interactive' : ''}`}
          >
            <p className="dsh-browser-annotator-state__title">{stateTitle}</p>
            {guest === 'failed' ? (
              <div className="dsh-browser-annotator-state__actions">
                <button type="button" className="dsh-browser-annotator-button" onClick={retry}>
                  {t('browser.retry')}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        {showRestore && restoreTarget !== null ? (
          <div className="dsh-browser-annotator-state dsh-browser-annotator-state--interactive">
            <div className="dsh-browser-annotator-restore">
              <p className="dsh-browser-annotator-restore__title">{t('browser.restoreTitle')}</p>
              <p className="dsh-browser-annotator-restore__body">{t('browser.restoreBody')}</p>
              {restoreTarget.title !== '' ? (
                <p className="dsh-browser-annotator-restore__saved-title">{restoreTarget.title}</p>
              ) : null}
              <p className="dsh-browser-annotator-restore__url">{restoreTarget.url}</p>
              <div className="dsh-browser-annotator-restore__actions">
                <button
                  type="button"
                  className="dsh-browser-annotator-button"
                  onClick={() => navigate(restoreTarget.url)}
                >
                  {t('browser.restore')}
                </button>
                <button
                  type="button"
                  className="dsh-browser-annotator-button"
                  onClick={() => {
                    removeCheckpoint(localCheckpointStorage(), sessionId, tab.id)
                    setRestoreTarget(null)
                  }}
                >
                  {t('browser.dismiss')}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {loading && guest === 'ready' ? (
          <div className="dsh-browser-annotator-loading" role="status">
            {t('browser.loading')}
          </div>
        ) : null}
        <FeedbackOverlay
          open={feedbackOpen}
          tool={feedbackTool}
          status={status}
          working={working}
          agentPickActive={agentPickActive}
          hasAnnotations={hasAnnotations}
          screenshotReady={screenshotClip !== null}
          recording={recording}
          recordingMs={recordingElapsedMs}
          recordingReady={recordingClip !== null}
          mediaBusy={mediaBusy}
          t={t}
          onTool={selectFeedbackTool}
          onScreenshot={() => {
            void handleCaptureScreenshot()
          }}
          onToggleRecording={handleToggleRecording}
          onClear={() => {
            void handleClearAnnotations()
          }}
          onSend={() => {
            void handleSendFeedback()
          }}
          onClose={handleCloseFeedback}
        />
      </div>
    </div>
  )
}
