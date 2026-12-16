import * as React from 'react'
import agentSource from 'virtual:page-agent-source'
import { AGENT_API_VERSION, AGENT_GLOBAL, LIMITS } from '../shared/contract'
import { redactSecrets } from '../shared/redact'
import { parseBrowserAddress } from './address'
import { BrowserBar } from './BrowserBar'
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
import type { BrowserTabProps, WebviewElement } from './dsh-types'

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

const WORKSPACE_FALLBACK_MS = 4000
const AGENT_RETRY_DELAYS_MS = [150, 300]
const AGENT_EXECUTE_TIMEOUT_MS = 2000
const AGENT_PROBE = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.version==='number'?api.version:0})()`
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

async function executeWithTimeout(view: WebviewElement, code: string): Promise<ExecuteOutcome> {
  let timer: number | undefined
  const call = Promise.resolve()
    .then(() => view.executeJavaScript(code, false))
    .then(
      (value): ExecuteOutcome => ({ kind: 'ok', value }),
      (): ExecuteOutcome => ({ kind: 'error' }),
    )
  const timeout = new Promise<ExecuteOutcome>((resolve) => {
    timer = window.setTimeout(() => resolve({ kind: 'timeout' }), AGENT_EXECUTE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([call, timeout])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

export function BrowserAnnotatorBody(props: BrowserTabProps): React.ReactElement {
  const { sessionId, useTabInfo, useWorkspaces, t } = props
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

  tabActionsRef.current = tab.actions
  tRef.current = t
  currentUrlRef.current = currentUrl
  isTabOpenRef.current = props.isTabOpen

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
          setAgentFailed(false)
          setAgentFailureReason(null)
        }
      }
    }

    const markAgentFailed = (reason: AgentFailureReason): void => {
      localAgentReady = false
      localAgentFailed = true
      agentReadyRef.current = false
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
        if (!cancelled) setLoadError(tRef.current('browser.loadFailed'))
      }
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
    }

    const retryInjection = (): void => {
      if (cancelled || view === null) return
      epoch += 1
      attemptInFlight = null
      localAgentFailed = false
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
          resetAgent()
        })
        view.addEventListener('dom-ready', () => {
          if (cancelled) return
          syncNavigation()
          void injectAndFlush()
        })
        view.addEventListener('did-start-loading', () => {
          if (cancelled) return
          setLoading(true)
        })
        view.addEventListener('did-stop-loading', () => {
          if (cancelled) return
          setLoading(false)
          syncNavigation()
          if (!localAgentReady && !localAgentFailed && attemptInFlight === null) void injectAndFlush()
        })
        view.addEventListener('did-navigate', (event) => {
          if (cancelled) return
          const navigation = event as WebviewNavigationEvent
          if (navigation.isMainFrame === false) return
          setLoadError('')
          syncNavigation(navigation.url)
          resetAgent()
        })
        view.addEventListener('did-navigate-in-page', (event) => {
          if (cancelled) return
          const navigation = event as WebviewNavigationEvent
          if (navigation.isMainFrame === false) return
          syncNavigation(navigation.url)
          if (!localAgentReady && !localAgentFailed) void injectAndFlush()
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
            setLoadError(tRef.current('browser.loadFailed'))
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
          setGuest('failed')
          setGuestError(tRef.current('browser.guestFailed'))
          setLoading(false)
          epoch += 1
          attemptInFlight = null
          localAgentFailed = false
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
      setLoadError(tRef.current('browser.invalid'))
      return false
    }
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
      if (mountedRef.current) setLoadError(tRef.current('browser.loadFailed'))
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
    >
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
      <div className="dsh-browser-annotator-annotation-row">
        <span className="dsh-browser-annotator-annotation-row__status" role="status">
          {agentStatusText}
        </span>
      </div>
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
      </div>
    </div>
  )
}
