import { LIMITS, type PendingSelection } from '../shared/contract'
import {
  formatFeedbackContext,
  formatSelectionContext,
  type FeedbackRecordingInfo,
} from '../shared/format'
import { redactSecrets } from '../shared/redact'
import { redactUrlForContext } from '../shared/url'
import { COPY } from './copy'
import type { ConversationService, DraftAttachment, InputActions } from './dsh-types'

export interface QuoteSummary {
  label: 'Page selection'
  body: string
  title: string
  detail: string
}

export type AddPromptResult =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'context-too-large' | 'insert-unavailable' | 'insert-rejected' }

export type StageFailure =
  | 'empty'
  | 'context-too-large'
  | 'capture-failed'
  | 'composer-unavailable'
  | 'attachment-rejected'
  | 'insert-rejected'

export type StageFeedbackResult = { ok: true } | { ok: false; reason: StageFailure }

export interface StageFeedbackOptions {
  items: readonly PendingSelection[]
  currentPageUrl: string
  pageTitle?: string
  visualAnnotationCount?: number
  sessionId: string
  inputActions?: InputActions
  conversation?: ConversationService
  uploadImages: boolean
  includeScreenshot: boolean
  explicitScreenshot?: boolean
  captureScreenshot?: () => Promise<Blob | null | undefined>
  recording?: {
    blob: Blob
    name?: string
    durationMs: number
    mimeType: string
  }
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

/**
 * Stage feedback in the session's chat composer instead of sending it.
 *
 * The context text becomes one composer quote (compact summary, full text
 * travels on send). Screenshot and recording become real composer draft
 * attachments. A refusal at any step removes/releases what this call added;
 * nothing is sent to the session until the user presses Send in the chat box.
 */
export async function stageFeedbackInComposer(options: StageFeedbackOptions): Promise<StageFeedbackResult> {
  const {
    items,
    currentPageUrl,
    pageTitle,
    visualAnnotationCount: rawVisualCount,
    sessionId,
    inputActions,
    conversation,
    uploadImages,
    includeScreenshot,
    explicitScreenshot,
    captureScreenshot,
    recording,
  } = options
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
  if (
    items.length === 0 &&
    visualAnnotationCount === 0 &&
    !screenshotRequested &&
    recording === undefined
  ) {
    return { ok: false, reason: 'empty' }
  }

  const feedback = visualAnnotationCount > 0 || screenshotRequested || recording !== undefined
  let formatted
  if (feedback) {
    formatted = formatFeedbackContext({
      items,
      instruction: '',
      visualAnnotationCount,
      currentPageUrl,
      pageTitle: pageTitle ?? '',
      screenshotIncluded: includeScreenshot,
      ...(recordingSummary === undefined ? {} : { recording: recordingSummary }),
    })
  } else {
    formatted = formatSelectionContext(items, { screenshotIncluded: includeScreenshot, currentPageUrl })
  }
  if (!formatted.ok) return { ok: false, reason: 'context-too-large' }
  const text = formatted.text

  if ((visualAnnotationCount > 0 || screenshotRequested) && !includeScreenshot) {
    return { ok: false, reason: 'capture-failed' }
  }
  if (inputActions === undefined) return { ok: false, reason: 'composer-unavailable' }

  const needsScreenshot =
    includeScreenshot && (items.length > 0 || visualAnnotationCount > 0 || screenshotRequested)
  if (needsScreenshot && captureScreenshot === undefined) return { ok: false, reason: 'capture-failed' }
  if ((needsScreenshot || recording !== undefined) && conversation === undefined) {
    return { ok: false, reason: 'composer-unavailable' }
  }

  let screenshotBlob: Blob | null | undefined
  if (needsScreenshot) {
    try {
      screenshotBlob = await captureScreenshot!()
    } catch {
      return { ok: false, reason: 'capture-failed' }
    }
    if (screenshotBlob === undefined || screenshotBlob === null) {
      return { ok: false, reason: 'capture-failed' }
    }
  }

  const files: File[] = []
  if (screenshotBlob !== undefined && screenshotBlob !== null) {
    files.push(new File([screenshotBlob], 'browser-annotator.png', { type: 'image/png' }))
  }
  if (recording !== undefined) {
    if (
      typeof recording.mimeType !== 'string' ||
      recording.mimeType === '' ||
      !Number.isFinite(recording.durationMs) ||
      recording.durationMs < 0 ||
      recording.blob.size === 0
    ) {
      return { ok: false, reason: 'attachment-rejected' }
    }
    const name = recording.name ?? 'browser-recording.webm'
    files.push(new File([recording.blob], name, { type: recording.mimeType }))
  }

  let drafts: readonly DraftAttachment[] = []
  if (files.length > 0) {
    try {
      drafts = conversation!.createDrafts(sessionId, files, uploadImages)
    } catch {
      return { ok: false, reason: 'attachment-rejected' }
    }
    if (
      !Array.isArray(drafts) ||
      drafts.length !== files.length ||
      drafts.some(
        (draft) =>
          draft === null ||
          typeof draft !== 'object' ||
          typeof draft.id !== 'string' ||
          draft.id === '',
      )
    ) {
      try {
        if (Array.isArray(drafts)) conversation!.releaseDraftAttachments(drafts)
      } catch {
        // Best-effort cleanup of a malformed drafting result.
      }
      return { ok: false, reason: 'attachment-rejected' }
    }
  }

  const ids = drafts.map((draft) => draft.id)
  if (ids.length > 0) {
    let added = false
    try {
      added = inputActions.addAttachments(ids)
    } catch {
      added = false
    }
    if (!added) {
      try {
        conversation!.releaseDraftAttachments(drafts)
      } catch {
        // The composer state is unchanged; nothing else to roll back.
      }
      return { ok: false, reason: 'attachment-rejected' }
    }
  }

  let inserted = false
  try {
    inserted = inputActions.insertQuote(text, items.length > 0 ? buildQuoteSummary(items) : undefined)
  } catch {
    inserted = false
  }
  if (!inserted) {
    for (const id of ids) {
      try {
        inputActions.removeAttachment(id)
      } catch {
        // Best-effort rollback of an attachment this call just appended.
      }
    }
    if (drafts.length > 0) {
      try {
        conversation!.releaseDraftAttachments(drafts)
      } catch {
        // Best-effort rollback of drafts this call just created.
      }
    }
    return { ok: false, reason: 'insert-rejected' }
  }

  return { ok: true }
}
