import { LIMITS } from './contract'
import {
  BRIDGE_COMMAND_NAMES,
  parseBridgeCommandArgs,
  parseBrowserError,
  type BridgeCommandName,
  type BrowserError,
  type CommandArgs,
  type CommandResult,
} from './tools'

export const BRIDGE_ROUTES = {
  events: '/dsh-browser-annotator/bridge/events',
  reply: '/dsh-browser-annotator/bridge/reply',
  recording: '/dsh-browser-annotator/recording',
} as const

export const RECORDING_FILE_NAME_PATTERN = /^browser-recording(?:-[a-z0-9_-]{1,64})?\.webm$/
export const MAX_RECORDING_PREVIEW_BYTES = 64 * 1024 * 1024

/** Durable reference to a recording attachment uploaded by this plugin. */
export interface RecordingAttachmentRef {
  attachmentId: string
  name: string
  bytes: number
}

/** Validate the narrow recording attachment reference used by the preview route. */
export function isRecordingAttachmentRef(value: unknown): value is RecordingAttachmentRef {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.attachmentId === 'string' &&
    /^sha256:[0-9a-f]{64}$/.test(record.attachmentId) &&
    typeof record.name === 'string' &&
    RECORDING_FILE_NAME_PATTERN.test(record.name) &&
    typeof record.bytes === 'number' &&
    Number.isSafeInteger(record.bytes) &&
    record.bytes > 0 &&
    record.bytes <= MAX_RECORDING_PREVIEW_BYTES
  )
}

export interface BridgeCommand {
  v: 1
  type: 'command'
  id: string
  sessionId: string
  name: BridgeCommandName
  args: CommandArgs
  timeoutMs: number
}

export interface BridgeCancel {
  v: 1
  type: 'cancel'
  id: string
  reason?: string
}

export type BridgeReply =
  | { v: 1; id: string; ok: true; result: CommandResult }
  | { v: 1; id: string; ok: false; error: BrowserError }

export type BridgeReplyOutcome =
  | { ok: true; result: CommandResult }
  | { ok: false; error: BrowserError }

export type BridgeCommandOutcome =
  | { ok: true; result: CommandResult }
  | { ok: false; error: BrowserError }

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasKeys(value: unknown, required: readonly string[], optional: readonly string[] = []): value is UnknownRecord {
  if (!isRecord(value)) return false
  const allowed = new Set([...required, ...optional])
  return Object.keys(value).every((key) => allowed.has(key)) && required.every((key) => key in value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

export function parseBridgeCommand(raw: unknown): BridgeCommand | null {
  if (!hasKeys(raw, ['v', 'type', 'id', 'sessionId', 'name', 'args', 'timeoutMs'])) return null
  if (raw.v !== 1 || raw.type !== 'command') return null
  if (!isId(raw.id) || typeof raw.sessionId !== 'string' || raw.sessionId.length === 0 || raw.sessionId.length > 200) {
    return null
  }
  if (typeof raw.name !== 'string' || !(BRIDGE_COMMAND_NAMES as readonly string[]).includes(raw.name)) return null
  const name = raw.name as BridgeCommandName
  if (typeof raw.timeoutMs !== 'number' || !Number.isInteger(raw.timeoutMs) || raw.timeoutMs < 1 || raw.timeoutMs > 180000) {
    return null
  }
  const args = parseBridgeCommandArgs(name, raw.args)
  if (args === null) return null
  return { v: 1, type: 'command', id: raw.id, sessionId: raw.sessionId, name, args, timeoutMs: raw.timeoutMs }
}

export function parseBridgeCancel(raw: unknown): BridgeCancel | null {
  if (!hasKeys(raw, ['v', 'type', 'id'], ['reason'])) return null
  if (raw.v !== 1 || raw.type !== 'cancel' || !isId(raw.id)) return null
  if (raw.reason !== undefined && (typeof raw.reason !== 'string' || raw.reason.length > 200)) return null
  return raw.reason === undefined
    ? { v: 1, type: 'cancel', id: raw.id }
    : { v: 1, type: 'cancel', id: raw.id, reason: raw.reason }
}

export function parseBridgeReply(raw: unknown): BridgeReply | null {
  if (!isRecord(raw) || raw.v !== 1 || !isId(raw.id)) return null
  if (raw.ok === true) {
    if (!hasKeys(raw, ['v', 'id', 'ok', 'result'])) return null
    if (!isRecord(raw.result)) return null
    return { v: 1, id: raw.id, ok: true, result: raw.result as unknown as CommandResult }
  }
  if (raw.ok === false) {
    if (!hasKeys(raw, ['v', 'id', 'ok', 'error'])) return null
    const error = parseBrowserError(raw.error)
    if (error === null || error.message.length > LIMITS.maxErrorLength) return null
    return { v: 1, id: raw.id, ok: false, error }
  }
  return null
}
