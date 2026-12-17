import { LIMITS, type PendingSelection } from '../shared/contract'
import {
  formatFeedbackContext,
  formatSelectionContext,
  type FeedbackRecordingInfo,
} from '../shared/format'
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
  | 'recording-upload-failed'
  | 'send-failed'

export type SendResult = { ok: true } | { ok: false; reason: SendFailure }

export interface SendToSessionOptions {
  items: readonly PendingSelection[]
  currentPageUrl: string
  pageTitle?: string
  instruction?: string
  visualAnnotationCount?: number
  sessionId: string
  session?: SessionFace
  fileUpload?: FileUploadService
  includeScreenshot: boolean
  explicitScreenshot?: boolean
  captureScreenshot?: () => Promise<Blob | null | undefined>
  recording?: {
    blob: Blob
    name?: string
    durationMs: number
    mimeType: string
  }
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
  const {
    items,
    currentPageUrl,
    pageTitle,
    instruction: rawInstruction,
    visualAnnotationCount: rawVisualCount,
    sessionId,
    session,
    fileUpload,
    includeScreenshot,
    explicitScreenshot,
    captureScreenshot,
    recording,
    signal,
  } = options
  const instruction = (rawInstruction ?? '').trim()
  const visualAnnotationCount = rawVisualCount ?? 0
  const screenshotRequested = explicitScreenshot === true
  const recordingSummary: FeedbackRecordingInfo | undefined =
    recording === undefined
      ? undefined
      : {
          durationMs: recording.durationMs,
          bytes: recording.blob.size,
          mimeType: recording.mimeType,
        }
  if (
    !Number.isInteger(visualAnnotationCount) ||
    visualAnnotationCount < 0 ||
    visualAnnotationCount > LIMITS.maxVisualMarks
  ) {
    return { ok: false, reason: 'context-too-large' }
  }
  if (instruction.length > LIMITS.maxFeedbackPromptLength) return { ok: false, reason: 'context-too-large' }
  if (
    items.length === 0 &&
    visualAnnotationCount === 0 &&
    instruction === '' &&
    !screenshotRequested &&
    recording === undefined
  ) {
    return { ok: false, reason: 'empty' }
  }
  const feedback =
    instruction !== '' || visualAnnotationCount > 0 || screenshotRequested || recording !== undefined
  let text: string
  if (items.length === 0 && visualAnnotationCount === 0 && !screenshotRequested && recording === undefined) {
    text = instruction
  } else {
    const formatted = feedback
      ? formatFeedbackContext({
          items,
          instruction,
          visualAnnotationCount,
          currentPageUrl,
          pageTitle: pageTitle ?? '',
          screenshotIncluded: includeScreenshot,
          ...(recordingSummary === undefined ? {} : { recording: recordingSummary }),
        })
      : formatSelectionContext(items, { screenshotIncluded: includeScreenshot, currentPageUrl })
    if (!formatted.ok) return { ok: false, reason: 'context-too-large' }
    text = formatted.text
  }
  if (session === undefined) return { ok: false, reason: 'session-unavailable' }
  if ((visualAnnotationCount > 0 || screenshotRequested) && !includeScreenshot) {
    return { ok: false, reason: 'capture-failed' }
  }

  const content: PromptContentPart[] = []
  const attachScreenshot =
    includeScreenshot && (items.length > 0 || visualAnnotationCount > 0 || screenshotRequested)
  if (attachScreenshot) {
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
    content.push({ type: 'file', receiptId: uploaded.value.receiptId })
  }

  if (recording !== undefined) {
    if (
      fileUpload === undefined ||
      typeof fileUpload.upload !== 'function' ||
      typeof recording.mimeType !== 'string' ||
      recording.mimeType === '' ||
      !Number.isFinite(recording.durationMs) ||
      recording.durationMs < 0 ||
      recording.blob.size === 0
    ) {
      return { ok: false, reason: 'recording-upload-failed' }
    }
    const name = recording.name ?? 'browser-recording.webm'
    let uploaded: Awaited<ReturnType<NonNullable<FileUploadService['upload']>>>
    try {
      uploaded =
        signal === undefined
          ? await fileUpload.upload(sessionId, recording.blob, name)
          : await fileUpload.upload(sessionId, recording.blob, name, signal)
    } catch {
      return { ok: false, reason: 'recording-upload-failed' }
    }
    if (!uploaded.ok || typeof uploaded.value?.receiptId !== 'string' || uploaded.value.receiptId === '') {
      return { ok: false, reason: 'recording-upload-failed' }
    }
    content.push({ type: 'file', receiptId: uploaded.value.receiptId })
  }

  const textPart: PromptContentPart = { type: 'text', text }
  content.push(textPart)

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
