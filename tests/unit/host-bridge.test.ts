import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBrowserBridge } from '../../src/host/bridge'
import type { BridgeCancel, BridgeCommand } from '../../src/shared/bridge'
import type { SnapshotCommandArgs, SnapshotCommandResult } from '../../src/shared/tools'

const args: SnapshotCommandArgs = { includeText: true, maxElements: 40, maxTextLength: 1500 }
const result: SnapshotCommandResult = {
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

function makeSink(): {
  messages: Array<BridgeCommand | BridgeCancel>
  send: (message: BridgeCommand | BridgeCancel) => void
} {
  const messages: Array<BridgeCommand | BridgeCancel> = []
  return { messages, send: (message) => messages.push(message) }
}

function request(overrides: Partial<{ timeoutMs: number; signal: AbortSignal }> = {}) {
  return {
    sessionId: 'session-1',
    name: 'snapshot' as const,
    args,
    timeoutMs: overrides.timeoutMs ?? 1000,
    signal: overrides.signal ?? new AbortController().signal,
  }
}

describe('Host browser bridge', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('correlates a command with its valid reply', async () => {
    const bridge = createBrowserBridge()
    const sink = makeSink()
    bridge.connect(sink)
    const promise = bridge.command(request())
    expect(sink.messages).toHaveLength(1)
    const command = sink.messages[0] as BridgeCommand
    expect(command).toMatchObject({
      v: 1,
      type: 'command',
      sessionId: 'session-1',
      name: 'snapshot',
      args,
      timeoutMs: 1000,
    })
    expect(command.id.length).toBeGreaterThan(0)
    expect(bridge.reply({ v: 1, id: command.id, ok: true, result })).toEqual({ ok: true })
    await expect(promise).resolves.toEqual({ ok: true, result })
    expect(sink.messages).toHaveLength(1)
    expect(bridge.reply({ v: 1, id: command.id, ok: true, result })).toEqual({ ok: false, reason: 'unknown' })
    bridge.dispose()
  })

  it('resolves error replies and ignores invalid results or unknown ids', async () => {
    const bridge = createBrowserBridge()
    const sink = makeSink()
    bridge.connect(sink)
    const promise = bridge.command(request())
    const command = sink.messages[0] as BridgeCommand
    expect(bridge.reply({ v: 1, id: command.id, ok: true, result: { nope: true } })).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(bridge.reply({ v: 1, id: 'missing', ok: false, error: { code: 'timeout', message: 'No.' } })).toEqual({
      ok: false,
      reason: 'unknown',
    })
    expect(bridge.reply({ v: 1, id: command.id, ok: false, error: { code: 'not-found', message: 'Missing.' } })).toEqual({
      ok: true,
    })
    await expect(promise).resolves.toEqual({ ok: false, error: { code: 'not-found', message: 'Missing.' } })
    bridge.dispose()
  })

  it('times out a pending command and removes it', async () => {
    const bridge = createBrowserBridge()
    const sink = makeSink()
    bridge.connect(sink)
    const promise = bridge.command(request({ timeoutMs: 100 }))
    const command = sink.messages[0] as BridgeCommand
    await vi.advanceTimersByTimeAsync(100)
    await expect(promise).resolves.toMatchObject({ ok: false, error: { code: 'timeout' } })
    expect(bridge.reply({ v: 1, id: command.id, ok: true, result })).toEqual({ ok: false, reason: 'unknown' })
    expect(sink.messages.some((message) => message.type === 'cancel')).toBe(true)
    bridge.dispose()
  })

  it('cancels on abort and sends a cancel message', async () => {
    const bridge = createBrowserBridge()
    const sink = makeSink()
    bridge.connect(sink)
    const controller = new AbortController()
    const promise = bridge.command(request({ signal: controller.signal }))
    controller.abort()
    await expect(promise).resolves.toMatchObject({ ok: false, error: { code: 'cancelled' } })
    expect(sink.messages).toContainEqual(
      expect.objectContaining({ v: 1, type: 'cancel', id: (sink.messages[0] as BridgeCommand).id }),
    )
    bridge.dispose()
  })

  it('reports unavailable without clients and busy at the pending cap', async () => {
    const bridge = createBrowserBridge()
    await expect(bridge.command(request())).resolves.toMatchObject({
      ok: false,
      error: { code: 'browser-unavailable' },
    })
    const sink = makeSink()
    bridge.connect(sink)
    const pending: Array<ReturnType<typeof bridge.command>> = []
    for (let index = 0; index < 8; index += 1) pending.push(bridge.command(request({ timeoutMs: 5000 })))
    await expect(bridge.command(request({ timeoutMs: 5000 }))).resolves.toMatchObject({
      ok: false,
      error: { code: 'browser-busy' },
    })
    bridge.dispose()
    const outcomes = await Promise.all(pending)
    expect(outcomes.every((outcome) => !outcome.ok && outcome.error.code === 'cancelled')).toBe(true)
  })

  it('sends commands to every connected client and disposes cleanly', async () => {
    const bridge = createBrowserBridge()
    const first = makeSink()
    const second = makeSink()
    const disconnect = bridge.connect(first)
    bridge.connect(second)
    const promise = bridge.command(request())
    expect(first.messages).toHaveLength(1)
    expect(second.messages).toHaveLength(1)
    disconnect()
    expect(bridge.clientCount()).toBe(1)
    bridge.dispose()
    await expect(promise).resolves.toMatchObject({ ok: false, error: { code: 'cancelled' } })
    expect(bridge.clientCount()).toBe(0)
  })
})
