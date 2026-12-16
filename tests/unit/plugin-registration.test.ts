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
    sessions,
    fileUpload,
    inject(names: string[], callback: (ctx: unknown) => void) {
      calls.injections.push(names)
      callback(deps)
    },
  }
  return { ctx: deps as unknown as Record<string, any>, calls, sessions, fileUpload }
}

describe('client plugin registration', () => {
  it('registers the English dictionary, guide tab, and body slot when the bridge is present', () => {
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
    expect((fake.calls.locale[0].dict as Record<string, string>)['guide.title']).toBe('Browser Annotator')

    expect(fake.calls.injections).toEqual([['sidebarRight', 'sidebarRightTabs', 'sessions', 'fileUpload']])
    expect(fake.calls.tabs).toHaveLength(1)
    const tab = fake.calls.tabs[0]
    expect(tab).toMatchObject({
      id: 'dsh-browser-annotator',
      kind: 'browser-annotator',
      multiple: true,
      keepMounted: true,
    })
    expect(tab.title()).toBe('Annotator')
    expect(tab.guide).toHaveLength(1)
    expect(tab.guide[0]).toMatchObject({ id: 'annotator', order: 40 })
    expect(tab.guide[0].title()).toBe('Browser Annotator')
    expect(tab.guide[0].description()).toBe('Pick elements or regions on a page and add them to the conversation.')
    expect(typeof tab.guide[0].icon).toBe('function')

    expect(fake.calls.slotInjections).toEqual(['sidebar.right.pane.tab'])
    expect(fake.calls.slots).toHaveLength(1)
    const registration = fake.calls.slots[0]
    expect(registration.options).toMatchObject({
      name: 'sidebar.right.pane.tab',
      key: 'dsh-browser-annotator',
      locale: 'dsh-browser-annotator',
    })
    expect(typeof registration.component).toBe('function')
    const injected = registration.options.inject()
    expect(injected.t('tab.title')).toBe('Annotator')
    expect(injected.sessions).toBe(fake.sessions)
    expect(injected.fileUpload).toBe(fake.fileUpload)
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
