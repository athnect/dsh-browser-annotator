import * as React from 'react'
import { LIMITS } from '../shared/contract'
import { formatRecordingDuration } from '../shared/format'
import type { Translate } from './dsh-types'

export type FeedbackTool = 'pointer' | 'pen' | 'rect' | 'text' | 'interact'

export interface FeedbackStatus {
  text: string
  tone?: 'info' | 'error' | 'success'
}

export interface FeedbackToggleProps {
  open: boolean
  canAnnotate: boolean
  toggleHint?: string
  working: boolean
  t: Translate
  onToggle(): void
}

export interface FeedbackOverlayProps {
  open: boolean
  tool: FeedbackTool
  prompt: string
  status: FeedbackStatus | null
  working: boolean
  agentPickActive: boolean
  hasAnnotations: boolean
  screenshotReady: boolean
  recording: boolean
  recordingMs: number
  recordingReady: boolean
  mediaBusy: boolean
  t: Translate
  onTool(tool: FeedbackTool): void
  onPromptChange(value: string): void
  onCommitPrompt(): void
  onScreenshot(): void
  onToggleRecording(): void
  onClear(): void
  onSend(): void
  onClose(): void
}

interface IconProps {
  size?: number
}

function Svg({ size = 18, children }: IconProps & { children: React.ReactNode }): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

function IconPointer({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="M4.4 3.1 15.8 8.7l-4.8 1.4-1.6 4.9z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function IconPen({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="m13.6 3.7 2.7 2.7-8.8 8.8-3.5.9.9-3.5z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m12.3 5 2.7 2.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  )
}

function IconRect({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <rect x="3.8" y="4.3" width="12.4" height="11.4" rx="2" stroke="currentColor" strokeWidth="1.6" />
    </Svg>
  )
}

function IconText({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="M4.5 5.2h11M10 5.2v9.8M7.6 15h4.8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </Svg>
  )
}

function IconTrash({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="M4.8 6.2h10.4M8 6.2V4.4h4v1.8M6.4 6.2l.6 9.2h6l.6-9.2M8.4 8.7v4.2M11.6 8.7v4.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function IconClose({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path d="m5.2 5.2 9.6 9.6M14.8 5.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </Svg>
  )
}

function IconCheck({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="m4.4 10.4 3.5 3.5 7.7-8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function IconCamera({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <path
        d="M3.3 7.1h2.5l1.2-1.8h6l1.2 1.8h2.5v8.2H3.3z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="11.2" r="2.5" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  )
}

function IconVideo({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <rect x="3.2" y="6" width="9.6" height="8" rx="1.8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="m12.8 9.2 4-2.2v6l-4-2.2z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function IconStop({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" />
    </Svg>
  )
}

function IconInteract({ size }: IconProps): React.ReactElement {
  return (
    <Svg size={size}>
      <circle cx="10" cy="10" r="5.8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8.1 7.3 13.3 9.8l-2.5.7-.7 2.5z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

const TOOLS: Array<{ id: FeedbackTool; label: string; icon: (props: IconProps) => React.ReactElement }> = [
  { id: 'pointer', label: 'feedback.pointer', icon: IconPointer },
  { id: 'pen', label: 'feedback.pen', icon: IconPen },
  { id: 'rect', label: 'feedback.rect', icon: IconRect },
  { id: 'text', label: 'feedback.text', icon: IconText },
  { id: 'interact', label: 'feedback.interact', icon: IconInteract },
]

export function FeedbackToggle({
  open,
  canAnnotate,
  toggleHint,
  working,
  t,
  onToggle,
}: FeedbackToggleProps): React.ReactElement {
  const toggleLabel = open ? t('feedback.close') : t('feedback.annotate')
  return (
    <button
      type="button"
      className="dsh-browser-annotator-feedback-toggle"
      data-active={open}
      aria-label={toggleLabel}
      aria-pressed={open}
      title={open || canAnnotate ? toggleLabel : (toggleHint ?? toggleLabel)}
      disabled={working || (!open && !canAnnotate)}
      onClick={onToggle}
    >
      <IconPointer size={18} />
    </button>
  )
}

export function FeedbackOverlay({
  open,
  tool,
  prompt,
  status,
  working,
  agentPickActive,
  hasAnnotations,
  screenshotReady,
  recording,
  recordingMs,
  recordingReady,
  mediaBusy,
  t,
  onTool,
  onPromptChange,
  onCommitPrompt,
  onScreenshot,
  onToggleRecording,
  onClear,
  onSend,
  onClose,
}: FeedbackOverlayProps): React.ReactElement {
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null)
  const locked = working || agentPickActive
  const recordLabel = recording ? t('feedback.stopRecording') : t('feedback.record')
  const statusClass =
    status?.tone === 'error'
      ? 'dsh-browser-annotator-feedback-status dsh-browser-annotator-feedback-status--error'
      : status?.tone === 'success'
        ? 'dsh-browser-annotator-feedback-status dsh-browser-annotator-feedback-status--success'
        : 'dsh-browser-annotator-feedback-status'

  React.useEffect(() => {
    if (!open || agentPickActive || working) return
    inputRef.current?.focus({ preventScroll: true })
  }, [open, agentPickActive, working])

  React.useLayoutEffect(() => {
    if (!open) return
    const input = inputRef.current
    if (input === null) return
    input.style.height = 'auto'
    if (input.scrollHeight === 0) {
      input.style.height = ''
      return
    }
    const height = Math.min(input.scrollHeight, 160)
    input.style.height = `${height}px`
    input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden'
  }, [open, prompt, locked])

  const commitPrompt = (): void => {
    onCommitPrompt()
    inputRef.current?.blur()
  }

  return (
    <>
      {open ? (
        <div
          className="dsh-browser-annotator-feedback"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || working) return
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }}
        >
          <div className="dsh-browser-annotator-feedback-prompt" role="group" aria-label={t('feedback.promptLabel')}>
            <textarea
              ref={inputRef}
              className="dsh-browser-annotator-feedback-prompt__input"
              rows={1}
              wrap="soft"
              value={prompt}
              maxLength={LIMITS.maxFeedbackPromptLength}
              aria-label={t('feedback.promptLabel')}
              placeholder={t('feedback.promptPlaceholder')}
              autoComplete="off"
              disabled={locked}
              onChange={(event) => onPromptChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  if (!locked && prompt.trim() !== '') commitPrompt()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  if (!working) onClose()
                }
              }}
            />
            <button
              type="button"
              className="dsh-browser-annotator-feedback-prompt__save"
              aria-label={t('feedback.savePrompt')}
              title={t('feedback.savePrompt')}
              disabled={locked || prompt.trim() === ''}
              onClick={commitPrompt}
            >
              <IconCheck size={17} />
            </button>
          </div>
          {recording ? (
            <div
              className="dsh-browser-annotator-feedback-recording"
              role="group"
              aria-label={t('feedback.recording')}
            >
              <span className="dsh-browser-annotator-feedback-recording__dot" aria-hidden="true" />
              <span className="dsh-browser-annotator-feedback-recording__label">
                {t('feedback.recordingStatus', { time: formatRecordingDuration(recordingMs) })}
              </span>
              <button
                type="button"
                className="dsh-browser-annotator-feedback-recording__stop"
                aria-label={t('feedback.stop')}
                title={t('feedback.stopRecording')}
                disabled={mediaBusy}
                onClick={onToggleRecording}
              >
                {t('feedback.stop')}
              </button>
            </div>
          ) : status !== null ? (
            <div className={statusClass} role="status" aria-live="polite">
              {status.text}
            </div>
          ) : null}
          <div className="dsh-browser-annotator-feedback-toolbar" role="toolbar" aria-label={t('feedback.tools')}>
            {TOOLS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="dsh-browser-annotator-feedback-tool"
                data-active={tool === id}
                aria-label={t(label)}
                aria-pressed={tool === id}
                title={t(label)}
                disabled={locked}
                onClick={() => onTool(id)}
              >
                <Icon size={18} />
              </button>
            ))}
            <span className="dsh-browser-annotator-feedback-divider" aria-hidden="true" />
            <button
              type="button"
              className="dsh-browser-annotator-feedback-tool"
              data-active={screenshotReady}
              aria-label={t('feedback.screenshot')}
              aria-pressed={screenshotReady}
              title={t('feedback.screenshotHint')}
              disabled={locked || mediaBusy || recording}
              onClick={onScreenshot}
            >
              <IconCamera size={18} />
            </button>
            <button
              type="button"
              className="dsh-browser-annotator-feedback-tool dsh-browser-annotator-feedback-record"
              data-active={recording}
              data-ready={recordingReady}
              aria-label={recordLabel}
              aria-pressed={recording}
              title={recording ? recordLabel : t('feedback.recordHint')}
              disabled={locked || mediaBusy}
              onClick={onToggleRecording}
            >
              {recording ? <IconStop size={18} /> : <IconVideo size={18} />}
            </button>
            <span className="dsh-browser-annotator-feedback-divider" aria-hidden="true" />
            <button
              type="button"
              className="dsh-browser-annotator-feedback-tool"
              aria-label={t('feedback.trash')}
              title={t('feedback.trash')}
              disabled={locked || !hasAnnotations}
              onClick={onClear}
            >
              <IconTrash size={18} />
            </button>
            <button
              type="button"
              className="dsh-browser-annotator-feedback-send"
              aria-label="Send feedback"
              disabled={working || mediaBusy}
              onClick={onSend}
            >
              {working ? t('feedback.sending') : t('feedback.send')}
            </button>
            <button
              type="button"
              className="dsh-browser-annotator-feedback-tool"
              aria-label={t('feedback.closeShort')}
              title={t('feedback.closeShort')}
              disabled={working}
              onClick={onClose}
            >
              <IconClose size={18} />
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
