import { AnnotatorTab } from './AnnotatorTab'
import { COPY, NS } from './copy'
import { canUseDesktopBridge } from './guest-lease'
import { IconAnnotator } from './icons'
import type { DshClientContext, DshClientPlugin } from './dsh-types'

const TAB_ID = 'dsh-browser-annotator'
const TAB_KIND = 'browser-annotator'

const plugin: DshClientPlugin = {
  inject: ['slots', 'locale'],
  apply(ctx: DshClientContext): void {
    if (!canUseDesktopBridge(globalThis)) return
    const t = ctx.locale.bind(NS)
    ctx.effect(() => ctx.locale.register(NS, 'en', COPY), 'dsh-browser-annotator: dictionary')
    ctx.inject(['sidebarRight', 'sidebarRightTabs', 'sessions', 'fileUpload'], (deps) => {
      const definition = {
        id: TAB_ID,
        kind: TAB_KIND,
        multiple: true,
        keepMounted: true,
        title: () => t('tab.title'),
        guide: [
          {
            id: 'annotator',
            order: 40,
            title: () => t('guide.title'),
            description: () => t('guide.description'),
            icon: IconAnnotator,
          },
        ],
      }
      deps.effect(() => deps.sidebarRightTabs.register(definition), 'dsh-browser-annotator: tab type')
      deps.slots.inject('sidebar.right.pane.tab', () =>
        deps.slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
            locale: NS,
            inject: () => ({ t, sessions: deps.sessions, fileUpload: deps.fileUpload }),
          },
          AnnotatorTab,
        ),
      )
    })
  },
}

export default plugin
