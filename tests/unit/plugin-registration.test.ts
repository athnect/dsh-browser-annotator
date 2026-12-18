import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { COPY } from '../../src/client/copy'

interface LoaderEntry {
  id: string
  factory(require: (id: string) => unknown): ClientPlugin
}

interface ClientPlugin {
  inject: string[]
  apply(ctx: unknown): void
}

const clientSource = readFileSync('lib/client.js', 'utf8')
const reactProxy = new Proxy({}, { get: () => () => null })

function loadClient(sandbox: Record<string, unknown>): ClientPlugin {
  let loaded: LoaderEntry | undefined
  sandbox.window = {
    __ModuleLoader__: {
      load(entry: LoaderEntry) {
        loaded = entry
      },
    },
  }
  runInNewContext(clientSource, sandbox)
  expect(loaded?.id).toBe('dsh-browser-annotator')
  return loaded!.factory((id) => {
    if (id === 'react') return reactProxy
    throw new Error(`unexpected client require: ${id}`)
  })
}

function fakeContext() {
  const calls = {
    locale: [] as Array<{ ns: string; localeOrDicts: unknown; dict: unknown }>,
    tabs: [] as Array<Record<string, any>>,
    slotInjections: [] as string[],
    slots: [] as Array<Record<string, any>>,
    injections: [] as string[][],
    effects: [] as string[],
  }
  const sessions = { marker: 'sessions' }
  const fileUpload = { marker: 'fileUpload' }
  const conversation = { marker: 'conversation' }
  const slots = {
    inject(name: string, callback: () => unknown) {
      calls.slotInjections.push(name)
      return callback()
    },
    register(options: Record<string, any>, component: unknown) {
      calls.slots.push({ options, component })
      return () => {}
    },
  }
  const sidebarRightTabs = {
    register(definition: Record<string, any>) {
      calls.tabs.push(definition)
      return () => {}
    },
  }
  const tabsSnapshot = [{ sessionId: 'session-1', tabId: 'tab-1' }]
  const sidebarRight = {
    mounted: { getSnapshot: () => 'session-1' },
    isExpanded: () => true,
    toggleExpanded: () => {},
    focus: () => {},
    openTab: () => {},
    openTabs: { getSnapshot: () => tabsSnapshot },
  }
  const effect = (callback: () => unknown, label: string) => {
    calls.effects.push(label)
    return callback()
  }
  const locale = {
    bind: (ns: string) => (key: string, params?: Record<string, unknown>) => {
      let template: string = (COPY as Record<string, string>)[key] ?? key
      if (params !== undefined) {
        template = template.replace(/\{(\w+)\}/g, (match: string, name: string) =>
          name in params ? String(params[name]) : match,
        )
      }
      return template
    },
    register: (ns: string, localeOrDicts: unknown, dict: unknown) => {
      calls.locale.push({ ns, localeOrDicts, dict })
      return () => {}
    },
  }
  const deps = {
    locale,
    effect,
    slots,
    sidebarRightTabs,
    sidebarRight,
    sessions,
    fileUpload,
    conversation,
    inject(names: string[], callback: (ctx: unknown) => void) {
      calls.injections.push(names)
      callback(deps)
    },
  }
  return { ctx: deps as unknown as Record<string, any>, calls, sessions, fileUpload, conversation }
}

describe('client plugin registration', () => {
  it('shadows the built-in Browser body/title and registers the legacy notice', () => {
    const fake = fakeContext()
    const sandbox: Record<string, unknown> = {
      dshDesktop: {
        protocolVersion: 1,
        browser: {
          acquire: async () => ({ lease: 'lease', partition: 'partition' }),
          release: async () => {},
          onOpenRequested: () => () => {},
        },
      },
    }
    const plugin = loadClient(sandbox)
    plugin.apply(fake.ctx)

    expect(fake.calls.locale).toHaveLength(1)
    expect(fake.calls.locale[0]).toMatchObject({
      ns: 'dsh-browser-annotator',
      localeOrDicts: 'en',
    })
    expect((fake.calls.locale[0].dict as Record<string, string>)['tab.title']).toBe('Annotator')
    expect((fake.calls.locale[0].dict as Record<string, string>)['browser.title']).toBe('Browser')
    expect((fake.calls.locale[0].dict as Record<string, string>)['legacy.title']).toBe('Annotator (legacy)')

    expect(fake.calls.injections).toEqual([
      ['sidebarRight', 'sidebarRightTabs', 'sessions', 'fileUpload', 'conversation'],
    ])
    expect(fake.calls.tabs).toHaveLength(1)
    const tab = fake.calls.tabs[0]
    expect(tab).toMatchObject({
      id: 'dsh-browser-annotator',
      kind: 'browser-annotator',
      multiple: true,
      keepMounted: true,
    })
    expect(tab.title()).toBe('Annotator (legacy)')
    expect(tab.guide).toBeUndefined()

    expect(fake.calls.slotInjections).toEqual([
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
      'shell.overlay',
      'sidebar.right.pane.tab',
    ])
    expect(fake.calls.slots).toHaveLength(4)
    const body = fake.calls.slots.find(
      (entry) => entry.options.name === 'sidebar.right.pane.tab' && entry.options.key === '@deepseek-ai/dsh-client-ui-sidebar-browser',
    )!
    expect(body.options).toMatchObject({
      name: 'sidebar.right.pane.tab',
      key: '@deepseek-ai/dsh-client-ui-sidebar-browser',
      priority: -1,
      locale: 'dsh-browser-annotator',
    })
    expect(typeof body.component).toBe('function')
    const injected = body.options.inject()
    expect(injected.t('browser.title')).toBe('Browser')
    expect(injected.sessions).toBe(fake.sessions)
    expect(injected.fileUpload).toBe(fake.fileUpload)
    expect(injected.conversation).toBe(fake.conversation)
    expect(injected.isTabOpen('session-1', 'tab-1')).toBe(true)
    expect(injected.isTabOpen('session-1', 'tab-2')).toBe(false)

    const title = fake.calls.slots.find(
      (entry) => entry.options.name === 'sidebar.right.pane.tab.title',
    )!
    expect(title.options).toMatchObject({
      name: 'sidebar.right.pane.tab.title',
      key: '@deepseek-ai/dsh-client-ui-sidebar-browser',
      priority: -1,
    })
    expect(typeof title.component).toBe('function')

    const legacy = fake.calls.slots.find(
      (entry) => entry.options.name === 'sidebar.right.pane.tab' && entry.options.key === 'dsh-browser-annotator',
    )!
    expect(legacy.options).toMatchObject({
      name: 'sidebar.right.pane.tab',
      key: 'dsh-browser-annotator',
      priority: -1,
      locale: 'dsh-browser-annotator',
    })
    expect(typeof legacy.component).toBe('function')
    expect(legacy.options.inject().t('legacy.title')).toBe('Annotator (legacy)')

    const preview = fake.calls.slots.find((entry) => entry.options.name === 'shell.overlay')!
    expect(preview.options).toMatchObject({
      name: 'shell.overlay',
      id: 'browser-recording-preview',
    })
    expect(typeof preview.component).toBe('function')
  })

  it('continues registering the Browser takeover if the legacy tab type already exists', () => {
    const fake = fakeContext()
    fake.ctx.sidebarRightTabs.register = () => {
      throw new Error('duplicate tab type')
    }
    const sandbox: Record<string, unknown> = {
      dshDesktop: {
        protocolVersion: 1,
        browser: {
          acquire: async () => ({ lease: 'lease', partition: 'partition' }),
          release: async () => {},
          onOpenRequested: () => () => {},
        },
      },
    }
    const plugin = loadClient(sandbox)
    expect(() => plugin.apply(fake.ctx)).not.toThrow()
    expect(fake.calls.slots).toHaveLength(4)
    expect(fake.calls.slotInjections).toContain('sidebar.right.pane.tab.title')
  })

  it('registers nothing when the Desktop bridge is absent or incompatible', () => {
    for (const sandbox of [{}, { dshDesktop: { protocolVersion: 2, browser: {} } }]) {
      const fake = fakeContext()
      const plugin = loadClient(sandbox)
      plugin.apply(fake.ctx)
      expect(fake.calls.locale).toEqual([])
      expect(fake.calls.tabs).toEqual([])
      expect(fake.calls.slots).toEqual([])
      expect(fake.calls.injections).toEqual([])
      expect(fake.calls.effects).toEqual([])
    }
  })
})
