import type { IncomingMessage, ServerResponse } from 'node:http'
import { LIMITS } from '../shared/contract'
import { BRIDGE_ROUTES } from '../shared/bridge'
import type { BrowserBridge } from './bridge'
import type { WebRoute, WebServerLike } from './types'

const DESKTOP_ORIGIN = 'dsh-app://app'
const HEARTBEAT_MS = 15_000

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

export function isAllowedOrigin(originHeader: string | string[] | undefined, serverOrigin: string): boolean {
  if (originHeader === undefined) return true
  const raw = Array.isArray(originHeader) ? originHeader[0] : originHeader
  if (raw === undefined || raw.trim() === '') return true
  const origin = raw.trim()
  if (origin === DESKTOP_ORIGIN) return true
  const parsed = normalizeOrigin(origin)
  const host = normalizeOrigin(serverOrigin)
  return parsed !== null && host !== null && parsed === host
}

function writeJson(res: ServerResponse, status: number, error: string, extraHeaders: Record<string, string> = {}): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify({ error }))
}

function forbidden(req: IncomingMessage, res: ServerResponse, serverOrigin: string): boolean {
  if (isAllowedOrigin(req.headers.origin, serverOrigin)) return false
  writeJson(res, 403, 'Forbidden origin.')
  return true
}

function methodNotAllowed(res: ServerResponse, allow: string): void {
  writeJson(res, 405, 'Method not allowed.', { allow })
}

async function readJsonBody(
  req: IncomingMessage,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 }> {
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      total += buffer.length
      if (total > LIMITS.maxBridgeBodyBytes) return { ok: false, status: 413 }
      chunks.push(buffer)
    }
  } catch {
    return { ok: false, status: 400 }
  }
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
  } catch {
    return { ok: false, status: 400 }
  }
}

function eventsHandler(bridge: BrowserBridge, getOrigin: () => string): WebRoute['handler'] {
  return (req, res) => {
    if (req.method !== 'GET') {
      methodNotAllowed(res, 'GET')
      return
    }
    if (forbidden(req, res, getOrigin())) return
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 3000\n\n')
    let closed = false
    let disconnect: (() => void) | undefined
    let heartbeat: ReturnType<typeof setInterval> | undefined
    const cleanup = (): void => {
      if (closed) return
      closed = true
      if (heartbeat !== undefined) clearInterval(heartbeat)
      disconnect?.()
      try {
        if (!res.writableEnded) res.end()
      } catch {
        // The response may already be gone.
      }
    }
    heartbeat = setInterval(() => {
      if (closed) return
      try {
        res.write(': heartbeat\n\n')
      } catch {
        cleanup()
      }
    }, HEARTBEAT_MS)
    ;(heartbeat as { unref?: () => void }).unref?.()
    try {
      disconnect = bridge.connect({
        send(message) {
          if (closed) return
          try {
            res.write(`event: ${message.type}\ndata: ${JSON.stringify(message)}\n\n`)
          } catch {
            cleanup()
          }
        },
      })
    } catch {
      cleanup()
      return
    }
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
  }
}

function replyHandler(bridge: BrowserBridge, getOrigin: () => string): WebRoute['handler'] {
  return async (req, res) => {
    if (req.method !== 'POST') {
      methodNotAllowed(res, 'POST')
      return
    }
    if (forbidden(req, res, getOrigin())) return
    const body = await readJsonBody(req)
    if (!body.ok) {
      writeJson(res, body.status, body.status === 413 ? 'Reply body is too large.' : 'Reply body is not valid JSON.')
      return
    }
    const outcome = bridge.reply(body.value)
    if (outcome.ok) {
      res.writeHead(204, { 'cache-control': 'no-store' })
      res.end()
      return
    }
    if (outcome.reason === 'unknown') writeJson(res, 404, 'Unknown Browser command.')
    else writeJson(res, 400, 'Invalid Browser reply.')
  }
}

export function registerBridgeRoutes(webServer: WebServerLike, bridge: BrowserBridge): () => void {
  const events = eventsHandler(bridge, () => webServer.getOrigin())
  const reply = replyHandler(bridge, () => webServer.getOrigin())
  const disposers = [
    webServer.register({ kind: 'exact', path: BRIDGE_ROUTES.events, handler: events }),
    webServer.register({ kind: 'exact', path: BRIDGE_ROUTES.reply, handler: reply }),
  ]
  return () => {
    for (const dispose of disposers) dispose()
  }
}
