import * as React from 'react'
import agentSource from 'virtual:page-agent-source'
import { AGENT_GLOBAL, PROTOCOL_VERSION, type PickMode } from '../shared/contract'
import { normalizeHttpUrl } from '../shared/url'
import { BrowserBar } from './BrowserBar'
import { STYLES } from './styles'
import { GuestLeaseSession, desktopBridge, storageAccountFor } from './guest-lease'
import type { AnnotatorTabProps, WebviewElement } from './dsh-types'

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
const AGENT_RETRY_DELAYS_MS = [120, 240]
const AGENT_PROBE = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.version==='number'?api.version:0})()`
const AGENT_ARM = (mode: PickMode): string =>
  `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];return api&&typeof api.arm==='function'?api.arm(${JSON.stringify(mode)}):false})()`
const AGENT_DISARM = `(function(){var api=window[${JSON.stringify(AGENT_GLOBAL)}];if(api&&typeof api.disarm==='function')api.disarm();return true})()`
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

export function AnnotatorTab(props: AnnotatorTabProps): React.ReactElement {
  const { sessionId, useTabInfo, useWorkspaces, t } = props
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

  const hostRef = React.useRef<HTMLDivElement | null>(null)
  const webviewRef = React.useRef<WebviewElement | null>(null)
  const pendingUrlRef = React.useRef(initialCheck?.ok ? initialCheck.url : '')
  const agentReadyRef = React.useRef(false)
  const modeRef = React.useRef<PickMode | null>(null)
  const tabActionsRef = React.useRef(tab.actions)
  const tRef = React.useRef(t)
  const mountedRef = React.useRef(true)

  tabActionsRef.current = tab.actions
  tRef.current = t
  modeRef.current = mode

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

    const injectAndFlush = async (): Promise<void> => {
      const ok = await ensureAgent()
      if (!ok || cancelled || view === null) return
      if (pendingUrlRef.current !== '') await flushPending()
      if (modeRef.current !== null) await runAgentCommand(view, AGENT_ARM(modeRef.current))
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
            if (ok && !cancelled && pendingUrlRef.current !== '') void flushPending()
          })
        })
        view.addEventListener('did-navigate-in-page', (event) => {
          if (cancelled) return
          syncNavigation((event as WebviewNavigationEvent).url)
          if (!localAgentReady) void injectAndFlush()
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
    if (!agentReady) return
    applyMode(nextMode)
  }

  const clearPicks = (): void => {
    applyMode(null)
  }

  const canPick = guest === 'ready' && agentReady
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
      <div className="dsh-browser-annotator-toolbar" role="toolbar" aria-label={t('pick.hint')}>
        <button
          type="button"
          className="dsh-browser-annotator-button"
          data-active={mode === 'element'}
          aria-pressed={mode === 'element'}
          disabled={!canPick}
          onClick={() => toggleMode('element')}
        >
          {t('pick.element')}
        </button>
        <button
          type="button"
          className="dsh-browser-annotator-button"
          data-active={mode === 'region'}
          aria-pressed={mode === 'region'}
          disabled={!canPick}
          onClick={() => toggleMode('region')}
        >
          {t('pick.region')}
        </button>
        <button
          type="button"
          className="dsh-browser-annotator-button dsh-browser-annotator-button--ghost"
          disabled={mode === null}
          onClick={clearPicks}
        >
          {t('pick.clear')}
        </button>
        <span className="dsh-browser-annotator-toolbar__hint">
          {mode === 'element'
            ? t('pick.armedElement')
            : mode === 'region'
              ? t('pick.armedRegion')
              : canPick
                ? t('pick.hint')
                : t('browser.agentUnavailable')}
        </span>
      </div>
      <section className="dsh-browser-annotator-panel" aria-label={t('selections.title')}>
        <div className="dsh-browser-annotator-panel__header">
          <h2 className="dsh-browser-annotator-panel__title">{t('selections.title')}</h2>
        </div>
        <div className="dsh-browser-annotator-panel__empty">{t('selections.empty')}</div>
      </section>
    </div>
  )
}
