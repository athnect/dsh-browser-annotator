import { describe, expect, it } from 'vitest'
import {
  BRIDGE_ROUTES,
  parseBridgeCancel,
  parseBridgeCommand,
  parseBridgeReply,
} from '../../src/shared/bridge'

const args = { includeText: true, maxElements: 40, maxTextLength: 1500 }
const command = {
  v: 1,
  type: 'command',
  id: 'cmd-1',
  sessionId: 'session-1',
  name: 'snapshot',
  args,
  timeoutMs: 15000,
}
const cancel = { v: 1, type: 'cancel', id: 'cmd-1', reason: 'cancelled' }
const reply = {
  v: 1,
  id: 'cmd-1',
  ok: true,
  result: {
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
  },
}

describe('bridge envelopes', () => {
  it('exposes the bridge routes', () => {
    expect(BRIDGE_ROUTES).toEqual({
      events: '/dsh-browser-annotator/bridge/events',
      reply: '/dsh-browser-annotator/bridge/reply',
      recording: '/dsh-browser-annotator/recording',
    })
  })

  it('round-trips valid command, cancel, and reply envelopes', () => {
    expect(parseBridgeCommand(command)).toEqual(command)
    expect(parseBridgeCancel(cancel)).toEqual(cancel)
    expect(parseBridgeReply(reply)).toEqual(reply)
    expect(parseBridgeCancel({ v: 1, type: 'cancel', id: 'cmd-1' })).toEqual({ v: 1, type: 'cancel', id: 'cmd-1' })
  })

  it('rejects malformed command envelopes', () => {
    expect(parseBridgeCommand({ ...command, v: 2 })).toBeNull()
    expect(parseBridgeCommand({ ...command, type: 'reply' })).toBeNull()
    expect(parseBridgeCommand({ ...command, id: '' })).toBeNull()
    expect(parseBridgeCommand({ ...command, id: 'x'.repeat(129) })).toBeNull()
    expect(parseBridgeCommand({ ...command, sessionId: 'x'.repeat(201) })).toBeNull()
    expect(parseBridgeCommand({ ...command, timeoutMs: 0 })).toBeNull()
    expect(parseBridgeCommand({ ...command, timeoutMs: Number.POSITIVE_INFINITY })).toBeNull()
    expect(parseBridgeCommand({ ...command, name: 'evaluate' })).toBeNull()
    expect(parseBridgeCommand({ ...command, extra: true })).toBeNull()
    expect(parseBridgeCommand({ ...command, args: { maxElements: 999 } })).toBeNull()
  })

  it('rejects malformed cancel envelopes', () => {
    expect(parseBridgeCancel({ ...cancel, v: 2 })).toBeNull()
    expect(parseBridgeCancel({ ...cancel, type: 'command' })).toBeNull()
    expect(parseBridgeCancel({ ...cancel, id: '' })).toBeNull()
    expect(parseBridgeCancel({ ...cancel, reason: 'x'.repeat(201) })).toBeNull()
    expect(parseBridgeCancel({ ...cancel, extra: true })).toBeNull()
  })

  it('rejects malformed replies', () => {
    expect(parseBridgeReply({ ...reply, v: 2 })).toBeNull()
    expect(parseBridgeReply({ ...reply, id: '' })).toBeNull()
    expect(parseBridgeReply({ ...reply, extra: true })).toBeNull()
    expect(parseBridgeReply({ v: 1, id: 'cmd-1', ok: true })).toBeNull()
    expect(parseBridgeReply({ v: 1, id: 'cmd-1', ok: false })).toBeNull()
    expect(parseBridgeReply({ v: 1, id: 'cmd-1', ok: false, error: { code: 'unknown', message: 'No' } })).toBeNull()
    expect(parseBridgeReply({ v: 1, id: 'cmd-1', ok: true, result: 1, error: { code: 'timeout', message: 'No' } })).toBeNull()
  })
})
