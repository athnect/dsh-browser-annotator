// @vitest-environment jsdom
import * as React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  closeRecordingPreview,
  findRecordingAttachmentRef,
  getRecordingPreviewState,
  installRecordingPreviewClicks,
  RecordingPreviewLayer,
} from '../../src/client/recording-preview'
import type { RecordingAttachmentRef } from '../../src/shared/bridge'

const REF: RecordingAttachmentRef = {
  attachmentId: `sha256:${'a'.repeat(64)}`,
  name: 'browser-recording.webm',
  bytes: 123,
}

const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')

function makeCard(name = REF.name): HTMLElement {
  const row = document.createElement('div')
  row.setAttribute('data-message-attachments', 'true')
  const card = document.createElement('span')
  card.title = name
  card.textContent = name
  row.appendChild(card)
  document.body.appendChild(row)
  return card
}

function attachFiber(card: HTMLElement, ref: RecordingAttachmentRef = REF): void {
  ;(card as unknown as Record<string, unknown>)['__reactFiber$preview-test'] = {
    memoizedProps: { className: 'card' },
    return: {
      memoizedProps: {
        content: {
          attachments: [
            { type: 'file', file: ref },
            { type: 'file', file: { attachmentId: ref.attachmentId, name: 'notes.txt', bytes: 5 } },
          ],
        },
      },
      return: null,
    },
  }
}

function stubUrls(): void {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(() => 'blob:recording-preview'),
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  })
}

function restoreUrls(): void {
  if (createObjectURLDescriptor === undefined) {
    delete (URL as unknown as Record<string, unknown>).createObjectURL
  } else {
    Object.defineProperty(URL, 'createObjectURL', createObjectURLDescriptor)
  }
  if (revokeObjectURLDescriptor === undefined) {
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL
  } else {
    Object.defineProperty(URL, 'revokeObjectURL', revokeObjectURLDescriptor)
  }
}

describe('Recording preview', () => {
  beforeEach(() => {
    closeRecordingPreview()
    stubUrls()
  })

  afterEach(() => {
    closeRecordingPreview()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    restoreUrls()
  })

  it('finds the exact attachment reference behind a clicked file card', () => {
    const card = makeCard()
    attachFiber(card)
    expect(findRecordingAttachmentRef(card, REF.name)).toEqual(REF)
    expect(findRecordingAttachmentRef(card, 'other-recording.webm')).toBeNull()
    expect(findRecordingAttachmentRef(document.createElement('span'), REF.name)).toBeNull()
  })

  it('opens a video modal from a recording card, loads its bytes, and closes it', async () => {
    const deferred: { resolve: ((value: unknown) => void) | null } = { resolve: null }
    const fetchMock = vi.fn(
      (..._args: unknown[]) =>
        new Promise((resolve) => {
          deferred.resolve = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const dispose = installRecordingPreviewClicks()
    const card = makeCard()
    attachFiber(card)
    render(<RecordingPreviewLayer />)
    expect(getRecordingPreviewState()).toEqual({ status: 'closed' })

    fireEvent.click(card)
    expect(getRecordingPreviewState()).toEqual({ status: 'loading', name: REF.name })
    expect(await screen.findByRole('dialog', { name: `Recording preview: ${REF.name}` })).toBeTruthy()
    expect(screen.getByText('Loading recording...')).toBeTruthy()
    expect(document.querySelector('video')).toBeNull()
    deferred.resolve?.({
      ok: true,
      status: 200,
      blob: async () => new Blob(['webm-preview-bytes'], { type: 'video/webm' }),
    })

    const video = await waitFor(() => {
      const element = document.querySelector('video')
      if (element === null) throw new Error('waiting for the video')
      return element
    })
    expect(video.getAttribute('src')).toBe('blob:recording-preview')
    expect(video.controls).toBe(true)
    expect(video.autoplay).toBe(true)
    expect(video.getAttribute('playsinline')).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const requestUrl = String(fetchMock.mock.calls[0]?.[0])
    expect(requestUrl.startsWith('/dsh-browser-annotator/recording?')).toBe(true)
    const params = new URL(requestUrl, 'https://dsh.test').searchParams
    expect(params.get('attachmentId')).toBe(REF.attachmentId)
    expect(params.get('name')).toBe(REF.name)
    expect(params.get('bytes')).toBe(String(REF.bytes))
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Close recording preview' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording-preview')
    expect(getRecordingPreviewState()).toEqual({ status: 'closed' })
    dispose()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and on a backdrop click', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['webm-preview-bytes'], { type: 'video/webm' }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const dispose = installRecordingPreviewClicks()
    const card = makeCard()
    attachFiber(card)
    render(<RecordingPreviewLayer />)

    fireEvent.click(card)
    await screen.findByRole('dialog')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    fireEvent.click(card)
    await screen.findByRole('dialog')
    await waitFor(() => {
      expect(document.querySelector('video')).not.toBeNull()
    })
    const backdrop = document.querySelector('[data-recording-preview]') as HTMLElement
    fireEvent.click(backdrop)
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    dispose()
  })

  it('reports load and decode failures without leaving a video open', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({ ok: false, status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const dispose = installRecordingPreviewClicks()
    const card = makeCard()
    attachFiber(card)
    render(<RecordingPreviewLayer />)
    fireEvent.click(card)
    await screen.findByRole('dialog')
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('This recording could not be loaded.')
    })
    expect(document.querySelector('video')).toBeNull()

    closeRecordingPreview()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      blob: async () => new Blob(['webm-preview-bytes'], { type: 'video/webm' }),
    } as never)
    fireEvent.click(card)
    await waitFor(() => {
      expect(document.querySelector('video')).not.toBeNull()
    })
    fireEvent.error(document.querySelector('video')!)
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('This recording could not be loaded.')
    })
    expect(document.querySelector('video')).toBeNull()
    dispose()
  })

  it('ignores non-recording webm cards and never intercepts other files', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const dispose = installRecordingPreviewClicks()
    const card = makeCard('something-else.webm')
    attachFiber(card, { ...REF, name: 'something-else.webm' })
    const other = makeCard('report.pdf')
    attachFiber(other)
    render(<RecordingPreviewLayer />)
    fireEvent.click(card)
    fireEvent.click(other)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    dispose()
  })
})
