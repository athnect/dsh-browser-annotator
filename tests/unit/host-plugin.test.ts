import { describe, expect, it } from 'vitest'
import { apply, inject, name } from '../../src/index'
import type { HostPluginContext, HostToolDefinition, WebRoute, WebServerLike } from '../../src/host/types'
import { BRIDGE_ROUTES } from '../../src/shared/bridge'

function fakeHostPlugin() {
  const tools = new Map<string, HostToolDefinition>()
  const cleanup: Array<() => void> = []
  const injected: Array<{ names: string[]; callback: (ctx: HostPluginContext) => void }> = []
  const routes = new Map<string, WebRoute>()
  const webCleanup: Array<() => void> = []
  const webServer: WebServerLike = {
    getOrigin: () => 'https://dsh.test',
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const ctx: HostPluginContext = {
    effect<T>(fn: () => T): T {
      const value = fn()
      if (typeof value === 'function') cleanup.push(value as () => void)
      return value
    },
    inject(names, callback) {
      injected.push({ names, callback })
    },
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    get: () => undefined,
  }
  const webCtx: HostPluginContext = {
    effect<T>(fn: () => T): T {
      const value = fn()
      if (typeof value === 'function') webCleanup.push(value as () => void)
      return value
    },
    inject: () => undefined,
    tools: ctx.tools,
    get: (service) => (service === 'webServer' ? webServer : undefined),
  }
  return { ctx, tools, cleanup, injected, routes, webCleanup, webCtx }
}

describe('Host plugin registration', () => {
  it('exports the plugin identity and tools injection', () => {
    expect(name).toBe('dsh-browser-annotator')
    expect(inject).toContain('tools')
  })

  it('registers eight tools and two routes, and disposes them on unload', () => {
    const fake = fakeHostPlugin()
    apply(fake.ctx)
    expect(fake.tools.size).toBe(8)
    expect(fake.injected.map((entry) => entry.names)).toEqual([['webServer']])
    fake.injected[0]!.callback(fake.webCtx)
    expect([...fake.routes.keys()].sort()).toEqual([BRIDGE_ROUTES.events, BRIDGE_ROUTES.reply].sort())
    for (const route of fake.routes.values()) expect(route).not.toHaveProperty('auth')

    for (const dispose of [...fake.cleanup, ...fake.webCleanup]) dispose()
    expect(fake.tools.size).toBe(0)
    expect(fake.routes.size).toBe(0)
  })

  it('does nothing when the web server service is unavailable', () => {
    const fake = fakeHostPlugin()
    apply(fake.ctx)
    const noWebCtx: HostPluginContext = { ...fake.webCtx, get: () => undefined }
    expect(() => fake.injected[0]!.callback(noWebCtx)).not.toThrow()
    expect(fake.routes.size).toBe(0)
  })
})
