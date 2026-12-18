import { BrowserAnnotatorBody } from './BrowserAnnotatorBody'
import { BrowserTitle } from './BrowserTitle'
import { LegacyAnnotatorNotice } from './LegacyAnnotatorNotice'
import { installRecordingPreviewClicks, RecordingPreviewLayer } from './recording-preview'
import { createBridgeRouter, createTabRegistry, startBridgeConnection } from './bridge'
import { COPY, NS } from './copy'
import { canUseDesktopBridge } from './guest-lease'
import type { DshClientContext, DshClientPlugin } from './dsh-types'

const BROWSER_ID = '@deepseek-ai/dsh-client-ui-sidebar-browser'
const LEGACY_TAB_ID = 'dsh-browser-annotator'
const LEGACY_TAB_KIND = 'browser-annotator'

const plugin: DshClientPlugin = {
  inject: ['slots', 'locale'],
  apply(ctx: DshClientContext): void {
    if (!canUseDesktopBridge(globalThis)) return
    const t = ctx.locale.bind(NS)
    ctx.effect(() => ctx.locale.register(NS, 'en', COPY), 'dsh-browser-annotator: dictionary')
    ctx.inject(['sidebarRight', 'sidebarRightTabs', 'sessions', 'fileUpload', 'conversation'], (deps) => {
      const isTabOpen = (sessionId: string, tabId: string): boolean =>
        deps.sidebarRight.openTabs
          .getSnapshot()
          .some((tab) => tab.sessionId === sessionId && tab.tabId === tabId)
      const registry = createTabRegistry()
      const router = createBridgeRouter({
        sidebarRight: deps.sidebarRight,
        registry,
        reply: async () => undefined,
      })
      deps.effect(() => startBridgeConnection({ router }), 'dsh-browser-annotator: bridge connection')
      const bridge = {
        registerTab: (executor: Parameters<typeof registry.register>[0]) => registry.register(executor),
        markTabActive: (sessionId: string, tabId: string) => registry.markActive(sessionId, tabId),
      }

      deps.slots.inject('sidebar.right.pane.tab', () =>
        deps.slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: BROWSER_ID,
            priority: -1,
            locale: NS,
            inject: () => ({
              t,
              sessions: deps.sessions,
              fileUpload: deps.fileUpload,
              conversation: deps.conversation,
              isTabOpen,
              bridge,
            }),
          },
          BrowserAnnotatorBody,
        ),
      )
      deps.slots.inject('sidebar.right.pane.tab.title', () =>
        deps.slots.register(
          {
            name: 'sidebar.right.pane.tab.title',
            key: BROWSER_ID,
            priority: -1,
            locale: NS,
          },
          BrowserTitle,
        ),
      )
      deps.slots.inject('shell.overlay', () =>
        deps.slots.register(
          { name: 'shell.overlay', id: 'browser-recording-preview' },
          RecordingPreviewLayer,
        ),
      )
      deps.effect(() => installRecordingPreviewClicks(), 'dsh-browser-annotator: recording preview clicks')
      deps.slots.inject('sidebar.right.pane.tab', () =>
        deps.slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: LEGACY_TAB_ID,
            priority: -1,
            locale: NS,
            inject: () => ({ t }),
          },
          LegacyAnnotatorNotice,
        ),
      )
      try {
        deps.effect(
          () =>
            deps.sidebarRightTabs.register({
              id: LEGACY_TAB_ID,
              kind: LEGACY_TAB_KIND,
              multiple: true,
              keepMounted: true,
              title: () => t('legacy.title'),
            }),
          'dsh-browser-annotator: legacy tab type',
        )
      } catch {
        // A hot update can briefly leave the old tab type registered; the notice still wins.
      }
    })
  },
}

export default plugin
