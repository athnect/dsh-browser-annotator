import * as React from 'react'
import agentSource from 'virtual:page-agent-source'
import { AGENT_GLOBAL, PROTOCOL_VERSION, type PickMode, type SelectionMark } from '../shared/contract'
import { normalizeHttpUrl } from '../shared/url'
import { parseAgentDrain } from '../shared/validate'
import { BrowserBar } from './BrowserBar'
import { SelectionPanel, type SelectionStatus } from './SelectionPanel'
import { SelectionToolbar } from './SelectionToolbar'
import { STYLES } from './styles'
import {
  addToPrompt,
  blobFromPngDataUrl,
  sendToSession,
  type AddPromptResult,
  type SendFailure,
} from './delivery'
import { GuestLeaseSession, desktopBridge, storageAccountFor } from './guest-lease'
import {
  addSelection,
  clearBatch,
  emptyBatch,
  marksForUrl,
  removeSelection,
  setComment as changeComment,
  type SelectionBatch,
} from './selection-state'
import type { AnnotatorTabProps, Translate, WebviewElement } from './dsh-types'

type GuestState = 'acquiring' | 'ready' | 'failed' | 'unsupported'

interface WebviewNavigationEvent extends Event {
  url?: string
}

interface WebviewTitleEvent extends Event {
  title?: string
}

interface WebviewFailEvent extends Event {
  isMainFrame?: boolean
  errorCode?: number
}

const WORKSPACE_FALLBACK_MS = 4000
const PICK_POLL_MS = 100
const AGENT_RETRY_DELAYS_MS = [120, 240]
const AGENT_PROBE = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.version==='number'?api.version:0})()`
const AGENT_ARM = (mode: PickMode): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.arm==='function'?api.arm(${JSON.stringify(mode)}):false})()`
const AGENT_DISARM = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.disarm==='function')api.disarm();return true})()`
const AGENT_DRAIN = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.drain==='function'?api.drain():'[]'})()`
const AGENT_SET_MARKS = (marks: readonly SelectionMark[]): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.setMarks==='function')api.setMarks(${JSON.stringify(marks)});return true})()`
const AGENT_INJECT = `${agentSource}\n;${AGENT_PROBE}`

async function runAgentCommand(view: WebviewElement, code: string): Promise<unknown> {
  try {
    return await view.executeJavaScript(code, false)
  } catch {
    return undefined
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds))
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

function addFailureText(reason: Exclude<AddPromptResult, { ok: true }>['reason'], t: Translate): string {
  if (reason === 'empty') return t('send.empty')
  if (reason === 'context-too-large') return t('send.tooLarge')
  if (reason === 'insert-unavailable') return t('send.composerUnavailable')
  return t('send.addRejected')
}

function sendFailureText(reason: SendFailure, t: Translate): string {
  if (reason === 'empty') return t('send.empty')
  if (reason === 'context-too-large') return t('send.tooLarge')
  if (reason === 'session-unavailable') return t('send.sessionUnavailable')
  if (reason === 'capture-failed') return t('send.captureFailed')
  if (reason === 'upload-failed') return t('send.uploadFailed')
  return t('send.sendFailed')
}

export function AnnotatorTab(props: AnnotatorTabProps): React.ReactElement {
  const { sessionId, useTabInfo, useWorkspaces, inputActions, t, sessions, fileUpload } = props
  const { tab } = useTabInfo()

  const initialRawRef = React.useRef<string | undefined>(undefined)
  if (initialRawRef.current === undefined) {
    const raw = tab.navigation?.params?.url
    initialRawRef.current = typeof raw === 'string' ? raw : ''
  }
  const initialRaw = initialRawRef.current
  const initialCheck = initialRaw === '' ? undefined : normalizeHttpUrl(initialRaw)

  const [address, setAddress] = React.useState(initialRaw)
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
  const [mode, setMode] = React.useState<PickMode | null>(null)
  const [retryToken, setRetryToken] = React.useState(0)
  const [batch, setBatch] = React.useState<SelectionBatch>(() => emptyBatch())
  const [screenshotIncluded, setScreenshotIncluded] = React.useState(false)
  const [status, setStatus] = React.useState<SelectionStatus | null>(null)
  const [working, setWorking] = React.useState(false)

  const hostRef = React.useRef<HTMLDivElement | null>(null)
  const webviewRef = React.useRef<WebviewElement | null>(null)
  const pendingUrlRef = React.useRef(initialCheck?.ok ? initialCheck.url : '')
  const agentReadyRef = React.useRef(false)
  const modeRef = React.useRef<PickMode | null>(null)
  const batchRef = React.useRef(batch)
  const currentUrlRef = React.useRef('')
  const tabActionsRef = React.useRef(tab.actions)
  const tRef = React.useRef(t)
  const mountedRef = React.useRef(true)

  tabActionsRef.current = tab.actions
  tRef.current = t
  modeRef.current = mode
  batchRef.current = batch
  currentUrlRef.current = currentUrl

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const hasWorkspaces = typeof useWorkspaces === 'function'
  const selectedAccount = hasWorkspaces
    ? (useWorkspaces((snapshot) => storageAccountFor(snapshot, sessionId)) as string | undefined)
    : undefined
  const [storageAccount, setStorageAccount] = React.useState<string | undefined>(selectedAccount)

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

  const applyMode = React.useCallback((nextMode: PickMode | null): void => {
    modeRef.current = nextMode
    setMode(nextMode)
    const view = webviewRef.current
    if (view !== null && agentReadyRef.current) {
      void runAgentCommand(view, nextMode === null ? AGENT_DISARM : AGENT_ARM(nextMode))
    }
  }, [])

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

    let cancelled = false
    let view: WebviewElement | null = null
    let localAgentReady = false
    let session: GuestLeaseSession | null = null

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

    const updateAgentReady = (value: boolean): void => {
      localAgentReady = value
      agentReadyRef.current = value
      if (!cancelled) setAgentReady(value)
    }

    const onOpen = (rawUrl: string): void => {
      const checked = normalizeHttpUrl(rawUrl)
      if (!checked.ok) return
      try {
        tabActionsRef.current?.openTab?.('browser-annotator', {
          params: { url: checked.url },
          revealIfOpened: false,
        })
      } catch {
        // The tab moved on; the popup request can be dropped.
      }
    }

    session = new GuestLeaseSession(bridge, storageAccount, onOpen)

    const ensureAgent = async (): Promise<boolean> => {
      if (view === null || cancelled) return false
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (cancelled || view === null) return false
        try {
          const version = await view.executeJavaScript(AGENT_PROBE, false)
          if (version === PROTOCOL_VERSION) {
            updateAgentReady(true)
            return true
          }
        } catch {
          // The document may still be loading.
        }
        if (cancelled || view === null) return false
        try {
          const version = await view.executeJavaScript(AGENT_INJECT, false)
          if (version === PROTOCOL_VERSION) {
            updateAgentReady(true)
            return true
          }
        } catch {
          // Injection can race a navigation; dom-ready tries again.
        }
        if (attempt < AGENT_RETRY_DELAYS_MS.length) {
          await delay(AGENT_RETRY_DELAYS_MS[attempt] ?? 240)
        }
      }
      updateAgentReady(false)
      return false
    }

    const syncNavigation = (urlHint?: string): void => {
      if (view === null || cancelled) return
      try {
        const nextUrl = typeof urlHint === 'string' && urlHint !== '' ? urlHint : view.getURL()
        if (typeof nextUrl === 'string' && nextUrl !== '' && !nextUrl.startsWith('about:')) {
          currentUrlRef.current = nextUrl
          setCurrentUrl(nextUrl)
          setAddress(nextUrl)
        }
        setPageTitle(view.getTitle() || '')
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
        if (!cancelled) setLoadError(tRef.current('browser.loadFailed'))
      }
    }

    const pushMarks = (): void => {
      if (view === null || cancelled) return
      const marks = marksForUrl(batchRef.current, currentUrlRef.current)
      void runAgentCommand(view, AGENT_SET_MARKS(marks))
    }

    const injectAndFlush = async (): Promise<void> => {
      const ok = await ensureAgent()
      if (!ok || cancelled || view === null) return
      if (pendingUrlRef.current !== '') await flushPending()
      if (modeRef.current !== null) await runAgentCommand(view, AGENT_ARM(modeRef.current))
      pushMarks()
    }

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

        view.addEventListener('dom-ready', () => {
          if (cancelled) return
          void injectAndFlush()
          syncNavigation()
        })
        view.addEventListener('did-start-loading', () => {
          if (cancelled) return
          setLoading(true)
          setStatus(null)
          if (modeRef.current !== null) {
            modeRef.current = null
            setMode(null)
          }
          updateAgentReady(false)
        })
        view.addEventListener('did-stop-loading', () => {
          if (cancelled) return
          setLoading(false)
          syncNavigation()
        })
        view.addEventListener('did-navigate', (event) => {
          if (cancelled) return
          setLoadError('')
          syncNavigation((event as WebviewNavigationEvent).url)
          updateAgentReady(false)
          void ensureAgent().then((ok) => {
            if (!ok || cancelled) return
            pushMarks()
            if (pendingUrlRef.current !== '') void flushPending()
          })
        })
        view.addEventListener('did-navigate-in-page', (event) => {
          if (cancelled) return
          syncNavigation((event as WebviewNavigationEvent).url)
          if (localAgentReady) pushMarks()
          else void injectAndFlush()
        })
        view.addEventListener('page-title-updated', (event) => {
          if (cancelled) return
          const title = (event as WebviewTitleEvent).title
          setPageTitle(typeof title === 'string' ? title : '')
        })
        view.addEventListener('did-fail-load', (event) => {
          if (cancelled) return
          const failure = event as WebviewFailEvent
          if (failure.isMainFrame === true && failure.errorCode !== -3) {
            setLoadError(tRef.current('browser.loadFailed'))
            setLoading(false)
          }
        })
        const lost = (): void => {
          if (cancelled) return
          setGuest('failed')
          setGuestError(tRef.current('browser.guestFailed'))
          setLoading(false)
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
        updateAgentReady(false)
      })

    return () => {
      cancelled = true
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
    }
  }, [storageAccount, retryToken, tab.id, applyMode])

  React.useEffect(() => {
    if (tab.visible !== false || modeRef.current === null) return
    modeRef.current = null
    setMode(null)
    const view = webviewRef.current
    if (view !== null && agentReadyRef.current) void runAgentCommand(view, AGENT_DISARM)
  }, [tab.visible])

  React.useEffect(() => {
    if (mode === null || tab.visible === false) return undefined
    let stopped = false
    let running = false
    const timer = window.setInterval(() => {
      if (stopped || running) return
      const view = webviewRef.current
      if (view === null || !agentReadyRef.current) return
      running = true
      void view
        .executeJavaScript(AGENT_DRAIN, false)
        .then((raw) => {
          if (stopped) return
          const parsed = parseAgentDrain(raw)
          if (parsed.dropped > 0) {
            setStatus({ text: tRef.current('pick.malformed'), tone: 'error' })
          }
          for (const event of parsed.events) {
            if (event.type === 'pick') {
              const result = addSelection(batchRef.current, event.selection, {
                id: createSelectionId(),
                capturedAt: new Date().toISOString(),
              })
              batchRef.current = result.batch
              setBatch(result.batch)
              if (!result.added) {
                setStatus({ text: tRef.current('selections.limit'), tone: 'error' })
              } else if (parsed.dropped === 0) {
                setStatus(null)
              }
            } else if (event.type === 'cancel') {
              modeRef.current = null
              setMode(null)
            } else if (event.type === 'error') {
              setStatus({ text: tRef.current('pick.agentError'), tone: 'error' })
            }
          }
        })
        .catch(() => {
          // The page may be navigating; the next poll tries again.
        })
        .finally(() => {
          running = false
        })
    }, PICK_POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [mode, tab.visible])

  React.useEffect(() => {
    if (!agentReady || guest !== 'ready') return
    const view = webviewRef.current
    if (view === null) return
    void runAgentCommand(view, AGENT_SET_MARKS(marksForUrl(batch, currentUrl)))
  }, [batch, currentUrl, agentReady, guest])

  const navigate = (raw: string): void => {
    const checked = normalizeHttpUrl(raw)
    if (!checked.ok) {
      setLoadError(tRef.current('browser.invalid'))
      return
    }
    setLoadError('')
    setAddress(checked.url)
    const view = webviewRef.current
    if (view === null || guest !== 'ready' || !agentReadyRef.current) {
      pendingUrlRef.current = checked.url
      return
    }
    pendingUrlRef.current = ''
    void view.loadURL(checked.url).catch(() => {
      if (mountedRef.current) setLoadError(tRef.current('browser.loadFailed'))
    })
  }

  const retry = (): void => {
    const checked = normalizeHttpUrl(address)
    if (checked.ok) pendingUrlRef.current = checked.url
    setGuestError('')
    setLoadError('')
    setRetryToken((value) => value + 1)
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

  const reload = (): void => {
    try {
      webviewRef.current?.reload()
    } catch {
      // Guest gone.
    }
  }

  const toggleMode = (nextMode: PickMode): void => {
    if (mode === nextMode) {
      applyMode(null)
      return
    }
    if (!agentReady || currentUrl === '' || !normalizeHttpUrl(currentUrl).ok) return
    applyMode(nextMode)
  }

  const clearPicks = (): void => {
    applyMode(null)
  }

  const updateSelectionComment = (id: string, comment: string): void => {
    setBatch((current) => {
      const next = changeComment(current, id, comment)
      batchRef.current = next
      return next
    })
  }

  const removeItem = (id: string): void => {
    setBatch((current) => {
      const next = removeSelection(current, id)
      batchRef.current = next
      return next
    })
    setStatus(null)
  }

  const clearAll = (): void => {
    const next = clearBatch(batchRef.current)
    batchRef.current = next
    setBatch(next)
    setScreenshotIncluded(false)
    setStatus(null)
  }

  const finishSuccess = (messageKey: 'send.added' | 'send.sent'): void => {
    const next = clearBatch(batchRef.current)
    batchRef.current = next
    setBatch(next)
    setScreenshotIncluded(false)
    setStatus({ text: tRef.current(messageKey), tone: 'success' })
  }

  const handleAddToPrompt = (): void => {
    if (working) return
    const result = addToPrompt(batchRef.current.items, inputActions)
    if (result.ok) {
      finishSuccess('send.added')
    } else {
      setStatus({ text: addFailureText(result.reason, tRef.current), tone: 'error' })
    }
  }

  const handleSendNow = async (): Promise<void> => {
    if (working) return
    if (batchRef.current.items.length === 0) {
      setStatus({ text: tRef.current('send.empty'), tone: 'error' })
      return
    }
    setWorking(true)
    setStatus(null)
    try {
      const view = webviewRef.current
      const pageUrl = currentUrlRef.current
      if (modeRef.current !== null) {
        modeRef.current = null
        setMode(null)
      }
      if (view !== null && agentReadyRef.current) {
        await runAgentCommand(view, AGENT_DISARM)
        await runAgentCommand(view, AGENT_SET_MARKS(marksForUrl(batchRef.current, currentUrlRef.current)))
        await delay(70)
      }
      const result = await sendToSession({
        items: batchRef.current.items,
        currentPageUrl: pageUrl,
        sessionId,
        session: sessions.binding(sessionId)?.session,
        fileUpload,
        includeScreenshot: screenshotIncluded,
        captureScreenshot: screenshotIncluded
          ? async (): Promise<Blob | undefined> => {
              if (view === null) return undefined
              try {
                const image = await view.capturePage()
                const dataUrl =
                  image !== null && image !== undefined && typeof image.toDataURL === 'function'
                    ? image.toDataURL()
                    : ''
                if (typeof dataUrl !== 'string' || dataUrl === '') return undefined
                return blobFromPngDataUrl(dataUrl)
              } catch {
                return undefined
              }
            }
          : undefined,
        signal: tab.signal,
      })
      if (result.ok) {
        finishSuccess('send.sent')
      } else {
        setStatus({ text: sendFailureText(result.reason, tRef.current), tone: 'error' })
      }
    } catch {
      setStatus({ text: tRef.current('send.sendFailed'), tone: 'error' })
    } finally {
      setWorking(false)
    }
  }

  const canPick = guest === 'ready' && agentReady && currentUrl !== '' && normalizeHttpUrl(currentUrl).ok
  const hasOtherPages = batch.items.some((item) => item.page.url !== currentUrl)
  const barDisabled = guest === 'unsupported'
  const showEmptyState = guest === 'ready' && currentUrl === '' && !loading

  let stateTitle: string | null = null
  if (guest === 'unsupported') stateTitle = guestError || t('browser.unsupported')
  else if (guest === 'failed') stateTitle = guestError || t('browser.guestFailed')
  else if (guest === 'acquiring') stateTitle = t('browser.preparing')
  else if (showEmptyState) stateTitle = t('browser.empty')

  return (
    <div className="dsh-browser-annotator-root">
      <style>{STYLES}</style>
      <BrowserBar
        address={address}
        loading={loading}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        disabled={barDisabled}
        t={t}
        onAddressChange={setAddress}
        onSubmit={() => navigate(address)}
        onBack={goBack}
        onForward={goForward}
        onReload={reload}
      />
      {loadError !== '' ? (
        <div className="dsh-browser-annotator-notice dsh-browser-annotator-notice--error" role="alert">
          {loadError}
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
        {loading && guest === 'ready' ? (
          <div className="dsh-browser-annotator-loading" role="status">
            {t('browser.loading')}
          </div>
        ) : null}
      </div>
      <SelectionToolbar
        mode={mode}
        canPick={canPick}
        t={t}
        onToggle={toggleMode}
        onClear={clearPicks}
      />
      <SelectionPanel
        batch={batch}
        screenshotIncluded={screenshotIncluded}
        hasOtherPages={hasOtherPages}
        status={status}
        busy={working}
        t={t}
        onComment={updateSelectionComment}
        onRemove={removeItem}
        onClear={clearAll}
        onScreenshotChange={setScreenshotIncluded}
        onAddToPrompt={inputActions === undefined ? undefined : handleAddToPrompt}
        onSendNow={handleSendNow}
      />
    </div>
  )
}
