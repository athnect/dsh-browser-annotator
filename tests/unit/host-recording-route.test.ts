import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  recordingRouteInternals,
  registerRecordingRoute,
  type RecordingAttachmentReader,
} from '../../src/host/recording-route'
import type { WebRoute, WebServerLike } from '../../src/host/types'
import { BRIDGE_ROUTES, type RecordingAttachmentRef } from '../../src/shared/bridge'

const REF: RecordingAttachmentRef = {
  attachmentId: `sha256:${'a'.repeat(64)}`,
  name: 'browser-recording.webm',
  bytes: 12,
}

function recordingUrl(ref: RecordingAttachmentRef = REF): string {
  const query = new URLSearchParams({
    attachmentId: ref.attachmentId,
    name: ref.name,
    bytes: String(ref.bytes),
  })
  return `${BRIDGE_ROUTES.recording}?${query.toString()}`
}

class FakeRequest extends EventEmitter {
  method: string
  headers: Record<string, string | undefined>
  url: string

  constructor(method = 'GET', url = recordingUrl(), headers: Record<string, string | undefined> = {}) {
    super()
    this.method = method
    this.url = url
    this.headers = headers
  }
}

class FakeResponse extends EventEmitter {
  statusCode = 0
  headers: Record<string, string> = {}
  chunks: Uint8Array[] = []
  writableEnded = false
  destroyed = false

  writeHead(status: number, headers: Record<string, string> = {}): this {
    this.statusCode = status
    this.headers = headers
    return this
  }

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
    return true
  }

  end(chunk?: string | Uint8Array): this {
    if (chunk !== undefined) this.write(chunk)
    this.writableEnded = true
    return this
  }

  destroy(): this {
    this.destroyed = true
    this.writableEnded = true
    return this
  }

  body(): Buffer {
    return Buffer.concat(this.chunks.map((chunk) => Buffer.from(chunk)))
  }

  json(): unknown {
    return JSON.parse(this.body().toString('utf8')) as unknown
  }
}

function setup(reader?: RecordingAttachmentReader) {
  const routes = new Map<string, WebRoute>()
  const webServer: WebServerLike = {
    getOrigin: () => 'https://dsh.test',
    register: (route) => {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const readFileStream = vi.fn(reader?.readFileStream ?? (async function* () {
    yield new Uint8Array([1, 2, 3, 4])
  }))
  const dispose = registerRecordingRoute(webServer, { readFileStream })
  return { routes, readFileStream, dispose, webServer }
}

describe('Host recording preview route', () => {
  it('registers one exact route without disabling auth and disposes it', () => {
    const { routes, dispose } = setup()
    expect([...routes.keys()]).toEqual([BRIDGE_ROUTES.recording])
    const route = routes.get(BRIDGE_ROUTES.recording)!
    expect(route.kind).toBe('exact')
    expect(route).not.toHaveProperty('auth')
    dispose()
    expect(routes.size).toBe(0)
  })

  it('streams a recording with inline media headers and the exact reference', async () => {
    const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6, 7, 8, 9, 10, 11, 12])]
    const { routes, readFileStream } = setup({
      readFileStream: async function* () {
        yield chunks[0]!
        yield chunks[1]!
      },
    })
    const res = new FakeResponse()
    await routes.get(BRIDGE_ROUTES.recording)!.handler(new FakeRequest() as never, res as never)
    expect(res.statusCode).toBe(200)
    expect(res.headers).toMatchObject({
      'content-type': 'video/webm',
      'content-length': '12',
      'content-disposition': 'inline; filename="browser-recording.webm"',
      'cache-control': 'private, max-age=60',
      'x-content-type-options': 'nosniff',
    })
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(res.body()).toEqual(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))
    expect(readFileStream).toHaveBeenCalledTimes(1)
    expect(readFileStream.mock.calls[0]?.[0]).toEqual(REF)
    expect(readFileStream.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal)
    expect(res.writableEnded).toBe(true)
  })

  it('accepts missing, host, and desktop origins and rejects cross-origin requests', async () => {
    for (const origin of [undefined, 'https://dsh.test', 'dsh-app://app']) {
      const { routes } = setup()
      const res = new FakeResponse()
      await routes.get(BRIDGE_ROUTES.recording)!.handler(
        new FakeRequest('GET', recordingUrl(), origin === undefined ? {} : { origin }) as never,
        res as never,
      )
      expect(res.statusCode).toBe(200)
    }
    const { routes, readFileStream } = setup()
    const res = new FakeResponse()
    await routes.get(BRIDGE_ROUTES.recording)!.handler(
      new FakeRequest('GET', recordingUrl(), { origin: 'https://evil.example' }) as never,
      res as never,
    )
    expect(res.statusCode).toBe(403)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(readFileStream).not.toHaveBeenCalled()
  })

  it('rejects wrong methods and non-recording or malformed references', async () => {
    const { routes, readFileStream } = setup()
    const handler = routes.get(BRIDGE_ROUTES.recording)!.handler
    const wrongMethod = new FakeResponse()
    await handler(new FakeRequest('POST') as never, wrongMethod as never)
    expect(wrongMethod.statusCode).toBe(405)
    expect(wrongMethod.headers.allow).toBe('GET')

    const invalidQueries = [
      `${BRIDGE_ROUTES.recording}?attachmentId=sha256:${'a'.repeat(64)}&name=secrets.txt&bytes=12`,
      `${BRIDGE_ROUTES.recording}?attachmentId=not-a-hash&name=browser-recording.webm&bytes=12`,
      `${BRIDGE_ROUTES.recording}?attachmentId=sha256:${'a'.repeat(64)}&name=browser-recording.webm&bytes=0`,
      `${BRIDGE_ROUTES.recording}?attachmentId=sha256:${'a'.repeat(64)}&name=browser-recording.webm&bytes=1e3`,
      `${BRIDGE_ROUTES.recording}?attachmentId=sha256:${'a'.repeat(64)}&name=browser-recording.webm&bytes=999999999999999`,
      `${BRIDGE_ROUTES.recording}?attachmentId=sha256:${'a'.repeat(64)}&name=../browser-recording.webm&bytes=12`,
      BRIDGE_ROUTES.recording,
    ]
    for (const url of invalidQueries) {
      const res = new FakeResponse()
      await handler(new FakeRequest('GET', url) as never, res as never)
      expect(res.statusCode).toBe(400)
    }
    expect(readFileStream).not.toHaveBeenCalled()
    expect(recordingRouteInternals.recordingRefFromUrl(undefined)).toBeNull()
    expect(recordingRouteInternals.recordingRefFromUrl(recordingUrl())).toEqual(REF)
  })

  it('returns 404 when the attachment is missing or unreadable', async () => {
    const { routes } = setup({
      readFileStream: async function* () {
        throw new Error('missing')
      },
    })
    const res = new FakeResponse()
    await routes.get(BRIDGE_ROUTES.recording)!.handler(new FakeRequest() as never, res as never)
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual({ error: 'Recording not found.' })
  })
})
