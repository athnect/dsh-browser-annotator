import { randomUUID } from 'node:crypto'
import { LIMITS } from '../shared/contract'
import type { BridgeCancel, BridgeCommand, BridgeCommandOutcome, BridgeReply } from '../shared/bridge'
import { parseBridgeReply } from '../shared/bridge'
import {
  BRIDGE_COMMAND_NAMES,
  parseBridgeCommandArgs,
  parseCommandResult,
  type BridgeCommandName,
  type BrowserError,
  type CommandArgs,
  type CommandResult,
} from '../shared/tools'

export interface BridgeSink {
  send(message: BridgeCommand | BridgeCancel): void
}

export interface BridgeCommandRequest {
  sessionId: string
  name: BridgeCommandName
  args: CommandArgs
  timeoutMs: number
  signal: AbortSignal
}

export type { BridgeCommandOutcome } from '../shared/bridge'

export interface BrowserBridge {
  connect(sink: BridgeSink): () => void
  clientCount(): number
  reply(raw: unknown): { ok: true } | { ok: false; reason: 'invalid' | 'unknown' }
  command(request: BridgeCommandRequest): Promise<BridgeCommandOutcome>
  dispose(): void
}

interface PendingCommand {
  id: string
  name: BridgeCommandName
  signal: AbortSignal
  resolve(outcome: BridgeCommandOutcome): void
  timer?: ReturnType<typeof setTimeout>
  onAbort?: () => void
}

function error(code: BrowserError['code'], message: string): BridgeCommandOutcome {
  return { ok: false, error: { code, message } }
}

function parseBridgeReplyEnvelope(raw: unknown): BridgeReply | null {
  return parseBridgeReply(raw)
}

export function createBrowserBridge(options: { maxPending?: number } = {}): BrowserBridge {
  const maxPending = options.maxPending ?? LIMITS.maxPendingBridgeCommands
  const sinks = new Set<BridgeSink>()
  const pending = new Map<string, PendingCommand>()
  let disposed = false

  function broadcast(message: BridgeCommand | BridgeCancel): void {
    for (const sink of Array.from(sinks)) {
      try {
        sink.send(message)
      } catch {
        sinks.delete(sink)
      }
    }
  }

  function settle(id: string, outcome: BridgeCommandOutcome, cancelReason?: string): void {
    const entry = pending.get(id)
    if (entry === undefined) return
    pending.delete(id)
    if (entry.timer !== undefined) clearTimeout(entry.timer)
    if (entry.onAbort !== undefined) entry.signal.removeEventListener('abort', entry.onAbort)
    if (cancelReason !== undefined) {
      broadcast({ v: 1, type: 'cancel', id, reason: cancelReason })
    }
    entry.resolve(outcome)
  }

  return {
    connect(sink) {
      if (disposed) return () => undefined
      sinks.add(sink)
      return () => {
        sinks.delete(sink)
      }
    },
    clientCount: () => sinks.size,
    reply(raw) {
      const message = parseBridgeReplyEnvelope(raw)
      if (message === null) return { ok: false, reason: 'invalid' }
      const entry = pending.get(message.id)
      if (entry === undefined) return { ok: false, reason: 'unknown' }
      if (!message.ok) {
        settle(entry.id, { ok: false, error: message.error })
        return { ok: true }
      }
      const result = parseCommandResult(entry.name, message.result)
      if (result === null) return { ok: false, reason: 'invalid' }
      settle(entry.id, { ok: true, result })
      return { ok: true }
    },
    command(request) {
      if (disposed) return Promise.resolve(error('browser-unavailable', 'The Browser bridge is stopping.'))
      if (!(BRIDGE_COMMAND_NAMES as readonly string[]).includes(request.name)) {
        return Promise.resolve(error('invalid-command', 'The browser command is invalid.'))
      }
      const args = parseBridgeCommandArgs(request.name, request.args)
      if (args === null) return Promise.resolve(error('invalid-command', 'The browser command is invalid.'))
      if (typeof request.sessionId !== 'string' || request.sessionId.length === 0) {
        return Promise.resolve(error('session-unavailable', 'No active agent session was provided.'))
      }
      if (!Number.isFinite(request.timeoutMs) || request.timeoutMs < 1) {
        return Promise.resolve(error('invalid-command', 'The browser command timeout is invalid.'))
      }
      if (sinks.size === 0) return Promise.resolve(error('browser-unavailable', 'No Browser client is connected in this DSH window.'))
      if (pending.size >= maxPending) return Promise.resolve(error('browser-busy', 'Another browser command is still running.'))
      if (request.signal.aborted) return Promise.resolve(error('cancelled', 'The browser command was cancelled.'))

      const id = `cmd-${randomUUID()}`
      const timeoutMs = Math.min(180_000, Math.max(1, Math.floor(request.timeoutMs)))
      return new Promise<BridgeCommandOutcome>((resolve) => {
        const entry: PendingCommand = { id, name: request.name, signal: request.signal, resolve }
        pending.set(id, entry)
        entry.onAbort = () => settle(id, error('cancelled', 'The browser command was cancelled.'), 'cancelled')
        request.signal.addEventListener('abort', entry.onAbort, { once: true })
        entry.timer = setTimeout(() => {
          settle(
            id,
            error(
              'timeout',
              'The Browser did not respond before the tool timed out. Open the target session and Browser tab, then retry.',
            ),
            'timeout',
          )
        }, timeoutMs)
        ;(entry.timer as { unref?: () => void }).unref?.()
        broadcast({ v: 1, type: 'command', id, sessionId: request.sessionId, name: request.name, args, timeoutMs })
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const id of Array.from(pending.keys())) {
        settle(id, error('cancelled', 'The Browser bridge is stopping.'), 'cancelled')
      }
      sinks.clear()
    },
  }
}
