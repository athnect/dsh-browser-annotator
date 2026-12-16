import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  BRIDGE_ROUTES,
  isRecordingAttachmentRef,
  type RecordingAttachmentRef,
} from '../shared/bridge'
import { isAllowedOrigin } from './routes'
import type { WebRoute, WebServerLike } from './types'

const LOCAL_URL_BASE = ['http', '://dsh.local'].join('')

/** Narrow read seam over the Host attachment store needed for recording previews. */
export interface RecordingAttachmentReader {
  readFileStream(ref: RecordingAttachmentRef, signal?: AbortSignal): AsyncIterable<Uint8Array>
}

function writeJson(
  res: ServerResponse,
  status: number,
  error: string,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify({ error }))
}

function recordingRefFromUrl(rawUrl: string | undefined): RecordingAttachmentRef | null {
  if (rawUrl === undefined) return null
  let url: URL
  try {
    url = new URL(rawUrl, LOCAL_URL_BASE)
  } catch {
    return null
  }
  const rawBytes = url.searchParams.get('bytes') ?? ''
  if (!/^[0-9]{1,9}$/.test(rawBytes)) return null
  const candidate = {
    attachmentId: url.searchParams.get('attachmentId') ?? '',
    name: url.searchParams.get('name') ?? '',
    bytes: Number(rawBytes),
  }
  return isRecordingAttachmentRef(candidate) ? candidate : null
}

function recordingHandler(
  reader: RecordingAttachmentReader,
  getOrigin: () => string,
): WebRoute['handler'] {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET') {
      writeJson(res, 405, 'Method not allowed.', { allow: 'GET' })
      return
    }
    if (!isAllowedOrigin(req.headers.origin, getOrigin())) {
      writeJson(res, 403, 'Forbidden origin.')
      return
    }
    const ref = recordingRefFromUrl(req.url)
    if (ref === null) {
      writeJson(res, 400, 'Invalid recording reference.')
      return
    }

    const controller = new AbortController()
    const onClose = (): void => {
      if (!res.writableEnded) controller.abort()
    }
    req.on('close', onClose)
    let started = false
    try {
      const iterator = reader.readFileStream(ref, controller.signal)[Symbol.asyncIterator]()
      const first = await iterator.next()
      if (first.done) {
        if (!res.destroyed) writeJson(res, 404, 'Recording not found.')
        return
      }
      started = true
      res.writeHead(200, {
        'content-type': 'video/webm',
        'content-length': String(ref.bytes),
        'content-disposition': `inline; filename="${ref.name}"`,
        'cache-control': 'private, max-age=60',
        'x-content-type-options': 'nosniff',
      })
      res.write(first.value)
      for (;;) {
        const next = await iterator.next()
        if (next.done || res.writableEnded) break
        res.write(next.value)
      }
      if (!res.writableEnded) res.end()
    } catch {
      if (!started && !res.destroyed) writeJson(res, 404, 'Recording not found.')
      else if (!res.destroyed) res.destroy()
    } finally {
      req.off('close', onClose)
    }
  }
}

/**
 * Register the authenticated same-origin route used by the chat preview modal.
 * The route only accepts a tightly shaped recording reference and delegates
 * integrity verification to DSH's attachment store.
 */
export function registerRecordingRoute(
  webServer: WebServerLike,
  reader: RecordingAttachmentReader,
): () => void {
  return webServer.register({
    kind: 'exact',
    path: BRIDGE_ROUTES.recording,
    handler: recordingHandler(reader, () => webServer.getOrigin()),
  })
}

export const recordingRouteInternals = {
  recordingRefFromUrl,
}
