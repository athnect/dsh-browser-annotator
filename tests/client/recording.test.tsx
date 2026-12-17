// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanupBrowserHarness, createBrowserHarness, startReady, type BrowserHarness } from './browser-harness'
import type { ScreenRecordingClip, ScreenRecordingSession } from '../../src/client/screen-recorder'

const { startScreenRecording } = vi.hoisted(() => ({ startScreenRecording: vi.fn() }))

vi.mock('../../src/client/screen-recorder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/client/screen-recorder')>()
  return { ...actual, startScreenRecording }
})

const ANNOTATE = 'Annotate page'
const RECORD = 'Record screen'
const STOP_RECORDING = 'Stop recording'
const SEND_FEEDBACK = 'Send feedback'
const CLOSE_OVERLAY = 'Close annotations'
const CLEAR_ANNOTATIONS = 'Clear annotations and attachments'
const INTERACT = 'Interact with page'
const DRAW = 'Draw'

function toggleButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: new RegExp(`^(${ANNOTATE}|Close annotation mode)$`),
  }) as HTMLButtonElement
}

async function startReadyTab(harness: BrowserHarness): Promise<void> {
  await startReady(harness, 'https://shop.example/checkout')
  await waitFor(() => {
    if (toggleButton().disabled) throw new Error('waiting for annotation control')
  })
}

async function openFeedback(harness: BrowserHarness): Promise<void> {
  fireEvent.click(toggleButton())
  await waitFor(() => {
    if (document.querySelector('[data-feedback-open]')?.getAttribute('data-feedback-open') !== 'true') {
      throw new Error('waiting for feedback overlay')
    }
    if (harness.views[0]?.armed !== 'element') throw new Error('waiting for pointer mode')
  })
}

function fakeClip(durationMs = 4200): ScreenRecordingClip {
  const blob = new Blob(['webm-bytes'], { type: 'video/webm' })
  return {
    blob,
    mimeType: 'video/webm',
    durationMs,
    bytes: blob.size,
    width: 800,
    height: 600,
    frameCount: 17,
  }
}

function fakeRecordingSession(clip: ScreenRecordingClip | null = fakeClip()): ScreenRecordingSession & {
  stop: ReturnType<typeof vi.fn>
  cancel: ReturnType<typeof vi.fn>
} {
  const stop = vi.fn(async () => clip)
  const cancel = vi.fn()
  return { stop, cancel }
}

function recordingIndicator(): HTMLElement {
  return screen.getByRole('group', { name: 'Screen recording in progress' })
}

beforeEach(() => {
  startScreenRecording.mockReset()
})

afterEach(() => {
  cleanupBrowserHarness()
})

describe('Screenshot and screen recording options', () => {
  it('switches between page interaction and annotation while a recording continues', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    expect(view.armed).toBe('element')

    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })
    expect(view.armed).toBeNull()
    expect(screen.getByRole('button', { name: INTERACT }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: DRAW }))
    await waitFor(() => {
      expect(view.armed).toBe('pen')
    })
    expect(screen.getByRole('button', { name: DRAW }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: INTERACT }).getAttribute('aria-pressed')).toBe('false')
    expect(recordingIndicator()).toBeTruthy()
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: INTERACT }))
    await waitFor(() => {
      expect(view.armed).toBeNull()
    })
    expect(screen.getByRole('button', { name: INTERACT }).getAttribute('aria-pressed')).toBe('true')
    expect(recordingIndicator()).toBeTruthy()
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: STOP_RECORDING }))
    await waitFor(() => {
      expect(session.stop).toHaveBeenCalledTimes(1)
      screen.getByText('Screen recording attached (0:04). Send when ready.')
    })
    expect(view.armed).toBeNull()
    expect(screen.getByRole('button', { name: INTERACT }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps recording through a full navigation and re-arms annotation on the new page', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    const view = harness.views[0]!
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })
    expect(view.armed).toBeNull()

    act(() => {
      view.emitPageNavigation('https://shop.example/cart')
    })
    await waitFor(
      () => {
        if (document.querySelector('[data-browser-agent]')?.getAttribute('data-browser-agent') !== 'ready') {
          throw new Error('waiting for navigation injection')
        }
      },
      { timeout: 4000 },
    )
    expect(document.querySelector('[data-feedback-open]')?.getAttribute('data-feedback-open')).toBe('true')
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('true')
    expect(recordingIndicator()).toBeTruthy()
    expect(view.armed).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: DRAW }))
    await waitFor(() => {
      expect(view.armed).toBe('pen')
    })
    expect(recordingIndicator()).toBeTruthy()
    expect(session.cancel).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: STOP_RECORDING }))
    await waitFor(() => {
      expect(session.stop).toHaveBeenCalledTimes(1)
      screen.getByText('Screen recording attached (0:04). Send when ready.')
    })
    expect(document.querySelector('[data-feedback-open]')?.getAttribute('data-feedback-open')).toBe('true')
  })

  it('records the page viewport, attaches the clip, and sends it with its duration', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    await openFeedback(harness)
    const record = screen.getByRole('button', { name: RECORD }) as HTMLButtonElement
    expect(record.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(record)
    await waitFor(() => {
      expect(startScreenRecording).toHaveBeenCalledWith(harness.views[0])
    })
    await waitFor(() => {
      recordingIndicator()
    })
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording') === 'true').toBe(true)
    expect(screen.getByRole('button', { name: STOP_RECORDING }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Recording 0:00')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: STOP_RECORDING }))
    await waitFor(() => {
      expect(session.stop).toHaveBeenCalledTimes(1)
      screen.getByText('Screen recording attached (0:04). Send when ready.')
    })
    expect(screen.getByRole('button', { name: RECORD })).toBeTruthy()
    expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready') === 'true').toBe(true)
    expect(harness.sessionPrompt).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: SEND_FEEDBACK }))
    await waitFor(() => {
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(harness.fileUpload.upload).toHaveBeenCalledTimes(1)
    const uploadArgs = harness.fileUpload.upload.mock.calls[0] as [string, Blob, string]
    expect(uploadArgs[0]).toBe('session-1')
    expect(uploadArgs[1]).toBeInstanceOf(Blob)
    expect(uploadArgs[1].type).toBe('video/webm')
    expect(uploadArgs[2]).toBe('browser-recording.webm')
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
    expect(harness.views[0]!.capturePage).not.toHaveBeenCalled()

    const [content] = harness.sessionPrompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'recording-receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Recording: screen recording of the current page attached (0:04, video/webm, 10 B).')
    expect(text).toContain('Page: Shop page')
    expect(text).not.toContain('Screenshot: attached')
    await waitFor(() => {
      screen.getByText('Sent to the session.')
      expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready') === 'true').toBe(false)
    })
    expect((screen.getByRole('button', { name: CLEAR_ANNOTATIONS }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('stops the active recording and includes it when Send is pressed', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession(fakeClip(7300))
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })

    fireEvent.click(screen.getByRole('button', { name: SEND_FEEDBACK }))
    await waitFor(() => {
      expect(session.stop).toHaveBeenCalledTimes(1)
      expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
    })
    expect(harness.fileUpload.upload).toHaveBeenCalledTimes(1)
    expect(harness.fileUpload.uploadImage).not.toHaveBeenCalled()
    const text = (harness.sessionPrompt.mock.calls[0] as [Array<{ text?: string }>])[0][1]?.text ?? ''
    expect(text).toContain('Recording: screen recording of the current page attached (0:07, video/webm, 10 B).')
    await waitFor(() => {
      screen.getByText('Sent to the session.')
      expect(document.querySelector('[data-recording]')?.getAttribute('data-recording') === 'true').toBe(false)
      expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready') === 'true').toBe(false)
    })
  })

  it('cancels an in-progress recording when the overlay closes', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })
    fireEvent.click(screen.getByRole('button', { name: CLOSE_OVERLAY }))
    await waitFor(() => {
      expect(session.cancel).toHaveBeenCalledTimes(1)
    })
    expect(session.stop).not.toHaveBeenCalled()
    expect(document.querySelector('[data-feedback-open]')?.getAttribute('data-feedback-open')).toBe('false')
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('false')
    expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready')).toBe('false')
  })

  it('reports a recording start failure without staging a clip', async () => {
    const harness = createBrowserHarness()
    startScreenRecording.mockRejectedValue(new Error('no recorder'))
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      screen.getByText('Screen recording could not start.')
    })
    expect(document.querySelector('[data-recording]')?.getAttribute('data-recording')).toBe('false')
    expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready')).toBe('false')
    expect(screen.getByRole('button', { name: RECORD }).getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps the recording for retry when the session rejects the message', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })
    fireEvent.click(screen.getByRole('button', { name: STOP_RECORDING }))
    await waitFor(() => {
      expect(session.stop).toHaveBeenCalledTimes(1)
    })
    harness.sessionPrompt.mockResolvedValueOnce({ ok: false })
    fireEvent.click(screen.getByRole('button', { name: SEND_FEEDBACK }))
    await waitFor(() => {
      screen.getByText('The message could not be sent.')
    })
    expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready')).toBe('true')
    expect(harness.fileUpload.upload).toHaveBeenCalledTimes(1)
    expect(harness.sessionPrompt).toHaveBeenCalledTimes(1)
  })

  it('clears a staged recording when the page navigates', async () => {
    const harness = createBrowserHarness()
    const session = fakeRecordingSession()
    startScreenRecording.mockResolvedValue(session)
    await startReadyTab(harness)
    await openFeedback(harness)
    fireEvent.click(screen.getByRole('button', { name: RECORD }))
    await waitFor(() => {
      recordingIndicator()
    })
    fireEvent.click(screen.getByRole('button', { name: STOP_RECORDING }))
    await waitFor(() => {
      expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready')).toBe('true')
    })
    act(() => {
      harness.views[0]!.emitPageNavigation('https://shop.example/cart')
    })
    await waitFor(
      () => {
        if (toggleButton().disabled) throw new Error('waiting for navigation injection')
        expect(document.querySelector('[data-recording-ready]')?.getAttribute('data-recording-ready')).toBe('false')
      },
      { timeout: 4000 },
    )
    expect(document.querySelector('[data-feedback-open]')?.getAttribute('data-feedback-open')).toBe('false')
  })
})
