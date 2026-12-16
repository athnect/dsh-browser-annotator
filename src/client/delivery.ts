import type { PendingSelection } from '../shared/contract'
import { formatSelectionContext } from '../shared/format'
import { redactSecrets } from '../shared/redact'
import { redactUrlForContext } from '../shared/url'
import { COPY } from './copy'
import type { FileUploadService, InputActions, PromptContentPart, SessionFace } from './dsh-types'

export interface QuoteSummary {
  label: 'Page selection'
  body: string
  title: string
  detail: string
}

export type AddPromptResult =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'context-too-large' | 'insert-unavailable' | 'insert-rejected' }

export type SendFailure =
  | 'empty'
  | 'context-too-large'
  | 'session-unavailable'
  | 'capture-failed'
  | 'upload-failed'
  | 'send-failed'

export type SendResult = { ok: true } | { ok: false; reason: SendFailure }

export interface SendToSessionOptions {
  items: readonly PendingSelection[]
  currentPageUrl: string
  sessionId: string
  session?: SessionFace
  fileUpload?: FileUploadService
  includeScreenshot: boolean
  captureScreenshot?: () => Promise<Blob | null | undefined>
  signal?: AbortSignal
}

function bodyLabel(count: number): string {
  return count === 1
    ? COPY['send.quoteBodyOne']
    : COPY['send.quoteBodyMany'].replace('{count}', String(count))
}

function hostOf(url: string): string {
  try {
    return new URL(redactUrlForContext(url)).host
  } catch {
    return ''
  }
}

export function buildQuoteSummary(items: readonly PendingSelection[]): QuoteSummary {
  const first = items[0]
  return {
    label: COPY['send.selectionLabel'],
    body: bodyLabel(items.length),
    title:
      first === undefined
        ? COPY['send.untitledPage']
        : redactSecrets(first.page.title.trim()) || COPY['send.untitledPage'],
    detail: first === undefined ? '' : hostOf(first.page.url),
  }
}

export function addToPrompt(
  items: readonly PendingSelection[],
  inputActions: InputActions | undefined,
): AddPromptResult {
  if (items.length === 0) return { ok: false, reason: 'empty' }
  if (inputActions === undefined) return { ok: false, reason: 'insert-unavailable' }
  const formatted = formatSelectionContext(items)
  if (!formatted.ok) return { ok: false, reason: 'context-too-large' }
  try {
    return inputActions.insertQuote(formatted.text, buildQuoteSummary(items))
      ? { ok: true }
      : { ok: false, reason: 'insert-rejected' }
  } catch {
    return { ok: false, reason: 'insert-rejected' }
  }
}

export function blobFromPngDataUrl(dataUrl: string): Blob {
  const prefix = 'data:image/png;base64,'
  if (!dataUrl.startsWith(prefix)) throw new Error('Expected a PNG data URL')
  const base64 = dataUrl.slice(prefix.length)
  if (base64 === '') throw new Error('Empty PNG data URL')
  let binary: string
  try {
    binary = atob(base64)
  } catch {
    throw new Error('Malformed PNG data URL')
  }
  if (binary.length === 0) throw new Error('Empty PNG bytes')
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], { type: 'image/png' })
}

export async function sendToSession(options: SendToSessionOptions): Promise<SendResult> {
  const { items, currentPageUrl, sessionId, session, fileUpload, includeScreenshot, captureScreenshot, signal } = options
  if (items.length === 0) return { ok: false, reason: 'empty' }
  const formatted = formatSelectionContext(items, { screenshotIncluded: includeScreenshot, currentPageUrl })
  if (!formatted.ok) return { ok: false, reason: 'context-too-large' }
  if (session === undefined) return { ok: false, reason: 'session-unavailable' }

  let filePart: PromptContentPart | undefined
  if (includeScreenshot) {
    if (captureScreenshot === undefined) return { ok: false, reason: 'capture-failed' }
    let blob: Blob | null | undefined
    try {
      blob = await captureScreenshot()
    } catch {
      return { ok: false, reason: 'capture-failed' }
    }
    if (blob === undefined || blob === null) return { ok: false, reason: 'capture-failed' }
    if (fileUpload === undefined) return { ok: false, reason: 'upload-failed' }

    let uploaded: Awaited<ReturnType<FileUploadService['uploadImage']>>
    try {
      uploaded =
        signal === undefined
          ? await fileUpload.uploadImage(sessionId, blob, 'image/png', 'browser-annotator.png')
          : await fileUpload.uploadImage(sessionId, blob, 'image/png', 'browser-annotator.png', signal)
    } catch {
      return { ok: false, reason: 'upload-failed' }
    }
    if (!uploaded.ok || typeof uploaded.value?.receiptId !== 'string' || uploaded.value.receiptId === '') {
      return { ok: false, reason: 'upload-failed' }
    }
    filePart = { type: 'file', receiptId: uploaded.value.receiptId }
  }

  const textPart: PromptContentPart = { type: 'text', text: formatted.text }
  const content: PromptContentPart[] = filePart === undefined ? [textPart] : [filePart, textPart]

  let result: { ok: boolean }
  try {
    result =
      signal === undefined
        ? await session.prompt(content, 'queue')
        : await session.prompt(content, 'queue', signal)
  } catch {
    return { ok: false, reason: 'send-failed' }
  }
  return result?.ok === true ? { ok: true } : { ok: false, reason: 'send-failed' }
}
