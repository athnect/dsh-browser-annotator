import * as React from 'react'
import {
  isRecordingAttachmentRef,
  RECORDING_FILE_NAME_PATTERN,
  type RecordingAttachmentRef,
} from '../shared/bridge'
import { fetchRecordingPreview } from './bridge'
import { COPY } from './copy'
import { RECORDING_PREVIEW_STYLES } from './styles'

type RecordingPreviewState =
  | { status: 'closed' }
  | { status: 'loading'; name: string }
  | { status: 'ready'; name: string; url: string }
  | { status: 'error'; name: string }

interface ReactFiberLike {
  memoizedProps?: { content?: { attachments?: unknown } } | null
  return?: ReactFiberLike | null
}

const listeners = new Set<() => void>()
let currentState: RecordingPreviewState = { status: 'closed' }
let requestGeneration = 0
let abortController: AbortController | null = null
let objectUrl: string | null = null

function publish(next: RecordingPreviewState): void {
  currentState = next
  for (const listener of [...listeners]) listener()
}

function revokeObjectUrl(): void {
  if (objectUrl === null) return
  try {
    URL.revokeObjectURL(objectUrl)
  } catch {
    // The URL may already be gone in a test environment.
  }
  objectUrl = null
}

/** Subscribe to the one browser recording preview modal state. */
export function subscribeRecordingPreview(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Current recording preview state, stable between store updates. */
export function getRecordingPreviewState(): RecordingPreviewState {
  return currentState
}

/** Close the modal, abort an in-flight load, and release its Blob URL. */
export function closeRecordingPreview(): void {
  requestGeneration += 1
  abortController?.abort()
  abortController = null
  revokeObjectUrl()
  if (currentState.status !== 'closed') publish({ status: 'closed' })
}

/** Open the recording modal and load its bytes through the authenticated preview route. */
export function openRecordingPreview(ref: RecordingAttachmentRef): void {
  if (!isRecordingAttachmentRef(ref)) return
  requestGeneration += 1
  const generation = requestGeneration
  abortController?.abort()
  revokeObjectUrl()
  const controller = new AbortController()
  abortController = controller
  publish({ status: 'loading', name: ref.name })
  void fetchRecordingPreview(ref, controller.signal).then(
    (blob) => {
      if (generation !== requestGeneration) return
      abortController = null
      try {
        objectUrl = URL.createObjectURL(blob)
      } catch {
        publish({ status: 'error', name: ref.name })
        return
      }
      publish({ status: 'ready', name: ref.name, url: objectUrl })
    },
    () => {
      if (generation !== requestGeneration) return
      abortController = null
      publish({ status: 'error', name: ref.name })
    },
  )
}

/** Mark a rendered video that failed to decode as an error. */
export function markRecordingPreviewError(): void {
  if (currentState.status !== 'ready') return
  revokeObjectUrl()
  publish({ status: 'error', name: currentState.name })
}

/**
 * Recover the exact FileAttachmentRef behind a clicked chat file card.
 * DSH's user-content renderer keeps the attachment list on the owning React
 * component; walking that fiber keeps same-named recordings unambiguous.
 */
export function findRecordingAttachmentRef(
  card: Element,
  name: string,
): RecordingAttachmentRef | null {
  const fiberKey = Object.keys(card).find((key) => key.startsWith('__reactFiber$'))
  if (fiberKey === undefined) return null
  let fiber = (card as unknown as Record<string, unknown>)[fiberKey] as ReactFiberLike | null | undefined
  for (let depth = 0; depth < 30 && fiber !== undefined && fiber !== null; depth += 1) {
    const attachments = fiber.memoizedProps?.content?.attachments
    if (Array.isArray(attachments)) {
      for (const attachment of attachments) {
        if (typeof attachment !== 'object' || attachment === null) continue
        const candidate = attachment as { type?: unknown; file?: unknown }
        if (candidate.type !== 'file') continue
        if (isRecordingAttachmentRef(candidate.file) && candidate.file.name === name) return candidate.file
      }
    }
    fiber = fiber.return
  }
  return null
}

function cardFromClick(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const card = target.closest('[data-message-attachments] [title$=".webm"]')
  if (!(card instanceof HTMLElement)) return null
  const name = card.getAttribute('title') ?? ''
  return RECORDING_FILE_NAME_PATTERN.test(name) ? card : null
}

function handleDocumentClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0) return
  const card = cardFromClick(event.target)
  if (card === null) return
  const name = card.getAttribute('title') ?? ''
  const ref = findRecordingAttachmentRef(card, name)
  if (ref === null) return
  event.preventDefault()
  event.stopPropagation()
  openRecordingPreview(ref)
}

/** Listen for clicks on recording file cards in chat. Returns its disposer. */
export function installRecordingPreviewClicks(): () => void {
  if (typeof document === 'undefined') return () => undefined
  document.addEventListener('click', handleDocumentClick)
  return () => {
    document.removeEventListener('click', handleDocumentClick)
  }
}

/** Frame-wide video preview modal, registered in the `shell.overlay` slot. */
export function RecordingPreviewLayer(): React.ReactElement {
  const preview = React.useSyncExternalStore(
    subscribeRecordingPreview,
    getRecordingPreviewState,
    getRecordingPreviewState,
  )
  const closeRef = React.useRef<HTMLButtonElement | null>(null)
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const probingDurationRef = React.useRef(false)

  React.useEffect(() => {
    if (preview.status === 'closed') return undefined
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeRecordingPreview()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [preview.status])

  React.useEffect(() => {
    probingDurationRef.current = false
  }, [preview.status])

  React.useEffect(
    () => () => {
      closeRecordingPreview()
    },
    [],
  )

  const dialogLabel =
    preview.status === 'closed'
      ? ''
      : COPY['recordingPreview.label'].replace('{name}', preview.name)

  const handleLoadedMetadata = (): void => {
    const video = videoRef.current
    if (video === null || Number.isFinite(video.duration)) return
    // MediaRecorder WebM has no duration metadata. Jumping to the end once
    // makes the browser demux the full file and compute a finite duration.
    probingDurationRef.current = true
    video.currentTime = 10_000_000
  }

  const handleSeeked = (): void => {
    if (!probingDurationRef.current) return
    probingDurationRef.current = false
    const video = videoRef.current
    if (video === null) return
    video.currentTime = 0
    void video.play().catch(() => undefined)
  }

  return (
    <>
      <style>{RECORDING_PREVIEW_STYLES}</style>
      {preview.status === 'closed' ? null : (
        <div
          className="dsh-browser-annotator-recording-preview"
          data-recording-preview=""
          onClick={(event) => {
            if (event.target === event.currentTarget) closeRecordingPreview()
          }}
        >
          <section
            className="dsh-browser-annotator-recording-preview__panel"
            role="dialog"
            aria-modal="true"
            aria-label={dialogLabel}
          >
            <header className="dsh-browser-annotator-recording-preview__header">
              <div className="dsh-browser-annotator-recording-preview__heading">
                <span className="dsh-browser-annotator-recording-preview__eyebrow">
                  {COPY['recordingPreview.title']}
                </span>
                <strong className="dsh-browser-annotator-recording-preview__name">{preview.name}</strong>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="dsh-browser-annotator-recording-preview__close"
                aria-label={COPY['recordingPreview.close']}
                title={COPY['recordingPreview.close']}
                onClick={closeRecordingPreview}
              >
                {'\u00d7'}
              </button>
            </header>
            <div className="dsh-browser-annotator-recording-preview__body">
              {preview.status === 'loading' ? (
                <p className="dsh-browser-annotator-recording-preview__message" role="status">
                  {COPY['recordingPreview.loading']}
                </p>
              ) : null}
              {preview.status === 'error' ? (
                <p
                  className="dsh-browser-annotator-recording-preview__message dsh-browser-annotator-recording-preview__message--error"
                  role="alert"
                >
                  {COPY['recordingPreview.error']}
                </p>
              ) : null}
              {preview.status === 'ready' ? (
                <video
                  ref={videoRef}
                  className="dsh-browser-annotator-recording-preview__video"
                  src={preview.url}
                  controls
                  autoPlay
                  playsInline
                  preload="metadata"
                  aria-label={preview.name}
                  onLoadedMetadata={handleLoadedMetadata}
                  onSeeked={handleSeeked}
                  onError={markRecordingPreviewError}
                />
              ) : null}
            </div>
          </section>
        </div>
      )}
    </>
  )
}
