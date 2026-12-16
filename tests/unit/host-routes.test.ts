import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBrowserBridge } from '../../src/host/bridge'
import { registerBridgeRoutes } from '../../src/host/routes'
import type { WebRoute, WebServerLike } from '../../src/host/types'
import { BRIDGE_ROUTES, type BridgeCommand } from '../../src/shared/bridge'
import { LIMITS } from '../../src/shared/contract'
import type { SnapshotCommandResult } from '../../src/shared/tools'

class FakeResponse extends EventEmitter {
  statusCode = 0
  headers: Record<string, string> = {}
  chunks: string[] = []
  writableEnded = false

  writeHead(status: number, headers: Record<string, string> = {}): this {
    this.statusCode = status
    this.headers = headers
    return this
  }

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(String(chunk))
    return true
  }

  end(chunk?: string | Uint8Array): this {
    if (chunk !== undefined) this.chunks.push(String(chunk))
    this.writableEnded = true
    return this
  }

  body(): string {
    return this.chunks.join('')
  }
}

class FakeRequest extends EventEmitter {
  method: string
  headers: Record<string, string | undefined>

  constructor(method: string, headers: Record<string, string | undefined> = {}) {
    super()
    this.method = method
    this.headers = headers
  }
}

function postRequest(body: string, headers: Record<string, string | undefined> = {}) {
  const req = Readable.from([Buffer.from(body, 'utf8')]) as unknown as EventEmitter & {
    method: string
    headers: Record<string, string | undefined>
  }
  req.method = 'POST'
  req.headers = { 'content-type': 'application/json', ...headers }
  return req
}

function setup() {
  const routes = new Map<string, WebRoute>()
  const webServer: WebServerLike = {
    getOrigin: () => 'https://dsh.test',
    register: (route) => {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const bridge = createBrowserBridge()
  const dispose = registerBridgeRoutes(webServer, bridge)
  const events = routes.get(BRIDGE_ROUTES.events)!
  const reply = routes.get(BRIDGE_ROUTES.reply)!
  return { routes, bridge, dispose, events, reply }
}

const snapshotResult: SnapshotCommandResult = {
  page: {
    url: 'https://shop.example/page',
    title: 'Shop page',
    viewport: { width: 1280, height: 800, dpr: 1 },
    scroll: { x: 0, y: 0 },
    loading: false,
  },
  elements: [],
  elementsTruncated: false,
  annotations: [],
}

function commandIdFrom(body: string): string {
  const dataLine = body
    .split('\n\n')
    .find((block) => block.includes('event: command'))
    ?.split('\n')
    .find((line) => line.startsWith('data: '))
  expect(dataLine).toBeDefined()
  return (JSON.parse(dataLine!.slice('data: '.length)) as BridgeCommand).id
}

describe('Host bridge routes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('registers exact routes without disabling auth', () => {
    const { routes, dispose } = setup()
    expect([...routes.keys()].sort()).toEqual([BRIDGE_ROUTES.events, BRIDGE_ROUTES.reply].sort())
    for (const route of routes.values()) {
      expect(route.kind).toBe('exact')
      expect(route).not.toHaveProperty('auth')
    }
    dispose()
    expect(routes.size).toBe(0)
  })

  it('accepts missing, host, and desktop-forwarded origins and rejects cross-origin requests', async () => {
    const { events, bridge } = setup()
    for (const origin of [undefined, 'https://dsh.test', 'dsh-app://app']) {
      const req = new FakeRequest('GET', origin === undefined ? {} : { origin })
      const res = new FakeResponse()
      await events.handler(req as never, res as never)
      expect(res.statusCode).toBe(200)
      req.emit('close')
      expect(bridge.clientCount()).toBe(0)
    }
    const evil = new FakeRequest('GET', { origin: 'https://evil.example' })
    const evilRes = new FakeResponse()
    await events.handler(evil as never, evilRes as never)
    expect(evilRes.statusCode).toBe(403)
    expect(evilRes.headers['access-control-allow-origin']).toBeUndefined()
    expect(bridge.clientCount()).toBe(0)
  })

  it('rejects wrong methods', async () => {
    const { events, reply } = setup()
    const eventsRes = new FakeResponse()
    await events.handler(new FakeRequest('POST') as never, eventsRes as never)
    expect(eventsRes.statusCode).toBe(405)
    const replyRes = new FakeResponse()
    await reply.handler(new FakeRequest('GET') as never, replyRes as never)
    expect(replyRes.statusCode).toBe(405)
  })

  it('streams commands, heartbeats, and unregisters on close', async () => {
    const { events, bridge } = setup()
    const req = new FakeRequest('GET')
    const res = new FakeResponse()
    await events.handler(req as never, res as never)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/event-stream')
    expect(res.headers['cache-control']).toContain('no-store')
    expect(res.headers['x-accel-buffering']).toBe('no')
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.body()).toContain('retry: 3000')
    expect(bridge.clientCount()).toBe(1)

    vi.advanceTimersByTime(15_000)
    expect(res.body()).toContain(': heartbeat')

    const pending = bridge.command({
      sessionId: 'session-1',
      name: 'snapshot',
      args: { includeText: true, maxElements: 40, maxTextLength: 1500 },
      timeoutMs: 5000,
      signal: new AbortController().signal,
    })
    expect(res.body()).toContain('event: command')
    const id = commandIdFrom(res.body())
    req.emit('close')
    expect(bridge.clientCount()).toBe(0)
    bridge.dispose()
    await expect(pending).resolves.toMatchObject({ ok: false, error: { code: 'cancelled' } })
  })

  it('accepts valid replies and rejects unknown, malformed, and oversized bodies', async () => {
    const { events, reply, bridge } = setup()
    const req = new FakeRequest('GET')
    const res = new FakeResponse()
    await events.handler(req as never, res as never)
    const pending = bridge.command({
      sessionId: 'session-1',
      name: 'snapshot',
      args: { includeText: true, maxElements: 40, maxTextLength: 1500 },
      timeoutMs: 5000,
      signal: new AbortController().signal,
    })
    const id = commandIdFrom(res.body())
    const valid = new FakeResponse()
    await reply.handler(postRequest(JSON.stringify({ v: 1, id, ok: true, result: snapshotResult })) as never, valid as never)
    expect(valid.statusCode).toBe(204)
    expect(valid.headers['access-control-allow-origin']).toBeUndefined()
    await expect(pending).resolves.toEqual({ ok: true, result: snapshotResult })
    req.emit('close')

    const unknown = new FakeResponse()
    await reply.handler(
      postRequest(JSON.stringify({ v: 1, id: 'missing', ok: false, error: { code: 'timeout', message: 'No.' } })) as never,
      unknown as never,
    )
    expect(unknown.statusCode).toBe(404)

    const malformed = new FakeResponse()
    await reply.handler(postRequest('{bad json') as never, malformed as never)
    expect(malformed.statusCode).toBe(400)

    const invalid = new FakeResponse()
    await reply.handler(postRequest(JSON.stringify({ v: 1, id, ok: true })) as never, invalid as never)
    expect(invalid.statusCode).toBe(400)

    const oversized = new FakeResponse()
    await reply.handler(postRequest('x'.repeat(LIMITS.maxBridgeBodyBytes + 1)) as never, oversized as never)
    expect(oversized.statusCode).toBe(413)
  })

  it('rejects cross-origin replies', async () => {
    const { reply } = setup()
    const res = new FakeResponse()
    await reply.handler(
      postRequest(JSON.stringify({ v: 1, id: 'missing', ok: true, result: snapshotResult }), {
        origin: 'https://evil.example',
      }) as never,
      res as never,
    )
    expect(res.statusCode).toBe(403)
  })
})
