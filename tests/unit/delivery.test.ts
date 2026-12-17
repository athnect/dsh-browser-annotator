import { describe, expect, it, vi } from 'vitest'
import { LIMITS, type PendingSelection } from '../../src/shared/contract'
import type {
  FileUploadResult,
  FileUploadService,
  InputActions,
  SessionFace,
} from '../../src/client/dsh-types'
import { addToPrompt, blobFromPngDataUrl, buildQuoteSummary, sendToSession } from '../../src/client/delivery'

const pageUrl = 'https://shop.example/checkout?user=alice&token=secret'

function makeItem(index: number, overrides: Partial<PendingSelection> = {}): PendingSelection {
  return {
    id: `sel-${index}`,
    order: index,
    capturedAt: '2026-12-16T00:00:00.000Z',
    comment: `Comment ${index}`,
    scope: 'element',
    rect: { x: 10, y: 20, width: 100, height: 40 },
    documentRect: { x: 10, y: 20, width: 100, height: 40 },
    page: {
      url: pageUrl,
      title: 'Example Store - Checkout',
      viewport: { width: 1440, height: 900, dpr: 2 },
    },
    element: {
      tag: 'button',
      name: 'Place order',
      locators: [{ kind: 'testid', value: 'place-order', unique: true }],
    },
    label: 'button "Place order"',
    ...overrides,
  }
}

function oversizedItems(): PendingSelection[] {
  const longUrl = `https://shop.example/${'p'.repeat(1900)}`
  return Array.from({ length: 12 }, (_, index) =>
    makeItem(index + 1, {
      comment: 'C'.repeat(2000),
      page: {
        url: longUrl,
        title: 'Large page',
        viewport: { width: 1440, height: 900, dpr: 2 },
      },
      label: 'L'.repeat(400),
    }),
  )
}

function inputActions(returnValue = true) {
  const insertQuote = vi.fn((_text: string, _summary?: unknown) => returnValue)
  return { insertQuote, value: { insertQuote } as unknown as InputActions }
}

function session(result: { ok: boolean } = { ok: true }) {
  const prompt = vi.fn(async (..._args: unknown[]) => result)
  return { prompt, value: { prompt } as unknown as SessionFace }
}

function fileUpload(result: unknown = { ok: true, value: { receiptId: 'receipt-1' } }) {
  const uploadImage = vi.fn(async (..._args: unknown[]) => result)
  const upload = vi.fn(async (..._args: unknown[]): Promise<FileUploadResult> => ({
    ok: true,
    value: { receiptId: 'recording-receipt-1' },
  }))
  return { uploadImage, upload, value: { uploadImage, upload } as unknown as FileUploadService }
}

describe('buildQuoteSummary', () => {
  it('describes the batch with its page title, count, and host', () => {
    expect(buildQuoteSummary([makeItem(1), makeItem(2)])).toEqual({
      label: 'Page selection',
      body: '2 items',
      title: 'Example Store - Checkout',
      detail: 'shop.example',
    })
    expect(buildQuoteSummary([makeItem(1, { page: { ...makeItem(1).page, title: '' } })])).toEqual({
      label: 'Page selection',
      body: '1 item',
      title: 'Untitled page',
      detail: 'shop.example',
    })
  })

  it('redacts secret-looking page titles in the quote summary', () => {
    const summary = buildQuoteSummary([
      makeItem(1, { page: { ...makeItem(1).page, title: 'API key: sk-live-title-123456789' } }),
    ])
    expect(summary.title).toBe('API key: [redacted]')
    expect(JSON.stringify(summary)).not.toContain('sk-live-title-123456789')
  })
})

describe('addToPrompt', () => {
  it('refuses an empty batch', () => {
    const actions = inputActions()
    expect(addToPrompt([], actions.value)).toEqual({ ok: false, reason: 'empty' })
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('refuses a context that exceeds the limit', () => {
    const actions = inputActions()
    expect(addToPrompt(oversizedItems(), actions.value)).toEqual({ ok: false, reason: 'context-too-large' })
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('reports a missing composer or a rejected insertion', () => {
    expect(addToPrompt([makeItem(1)], undefined)).toEqual({ ok: false, reason: 'insert-unavailable' })
    const rejected = inputActions(false)
    expect(addToPrompt([makeItem(1)], rejected.value)).toEqual({ ok: false, reason: 'insert-rejected' })
    expect(rejected.insertQuote).toHaveBeenCalledTimes(1)
  })

  it('inserts the formatted context and a compact summary once', () => {
    const actions = inputActions()
    expect(addToPrompt([makeItem(1), makeItem(2)], actions.value)).toEqual({ ok: true })
    expect(actions.insertQuote).toHaveBeenCalledTimes(1)
    const [text, summary] = actions.insertQuote.mock.calls[0] as [string, unknown]
    expect(text).toContain('Browser selection context (v1).')
    expect(text).toContain('Comment 1')
    expect(text).toContain('Comment 2')
    expect(text).not.toContain('Screenshot:')
    expect(summary).toEqual({
      label: 'Page selection',
      body: '2 items',
      title: 'Example Store - Checkout',
      detail: 'shop.example',
    })
  })
})

describe('blobFromPngDataUrl', () => {
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  it('decodes a PNG data URL into a typed blob', async () => {
    const blob = blobFromPngDataUrl(`data:image/png;base64,${pngBase64}`)
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(8)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })

  it('rejects other media types and malformed data URLs', () => {
    expect(() => blobFromPngDataUrl(`data:image/jpeg;base64,${pngBase64}`)).toThrow()
    expect(() => blobFromPngDataUrl('not a data url')).toThrow()
    expect(() => blobFromPngDataUrl('data:image/png;base64,')).toThrow()
  })
})

describe('sendToSession', () => {
  const base = {
    items: [makeItem(1)],
    currentPageUrl: pageUrl,
    sessionId: 's-1',
    includeScreenshot: false,
  }

  it('returns empty for an empty batch and does not touch the session', async () => {
    const fakeSession = session()
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await sendToSession({
        ...base,
        items: [],
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'empty' })
    expect(fakeSession.prompt).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
  })

  it('returns context-too-large before uploading or prompting', async () => {
    const fakeSession = session()
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await sendToSession({
        ...base,
        items: oversizedItems(),
        includeScreenshot: true,
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'context-too-large' })
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('returns capture-failed without uploading or prompting', async () => {
    const fakeSession = session()
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async (): Promise<Blob | undefined> => undefined)
    expect(
      await sendToSession({
        ...base,
        includeScreenshot: true,
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'capture-failed' })
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('returns upload-failed without prompting', async () => {
    const fakeSession = session()
    const upload = fileUpload({ ok: false })
    const captureScreenshot = vi.fn(async () => new Blob(['x'], { type: 'image/png' }))
    expect(
      await sendToSession({
        ...base,
        includeScreenshot: true,
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'upload-failed' })
    expect(upload.uploadImage).toHaveBeenCalledTimes(1)
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('returns session-unavailable without capturing or uploading', async () => {
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await sendToSession({
        ...base,
        includeScreenshot: true,
        session: undefined,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'session-unavailable' })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
  })

  it('returns send-failed when the session rejects the prompt', async () => {
    const fakeSession = session({ ok: false })
    const upload = fileUpload()
    const blob = new Blob(['x'], { type: 'image/png' })
    const captureScreenshot = vi.fn(async () => blob)
    expect(
      await sendToSession({
        ...base,
        includeScreenshot: true,
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'send-failed' })
    expect(upload.uploadImage).toHaveBeenCalledTimes(1)
    expect(fakeSession.prompt).toHaveBeenCalledTimes(1)
  })

  it('uploads one PNG and sends file content before the context text', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const blob = new Blob(['png-bytes'], { type: 'image/png' })
    const captureScreenshot = vi.fn(async () => blob)
    const result = await sendToSession({
      ...base,
      items: [makeItem(1), makeItem(2)],
      includeScreenshot: true,
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(upload.uploadImage).toHaveBeenCalledTimes(1)
    expect(upload.uploadImage).toHaveBeenCalledWith(
      's-1',
      blob,
      'image/png',
      'browser-annotator.png',
    )
    expect(fakeSession.prompt).toHaveBeenCalledTimes(1)
    const [content, mode] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; text?: string; receiptId?: string }>,
      string,
    ]
    expect(mode).toBe('queue')
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    expect(content[1].type).toBe('text')
    expect(content[1].text).toContain('Browser selection context (v1).')
    expect(content[1].text).toContain('Screenshot: attached for the current page')
  })

  it('sends only text when the screenshot is not requested', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    const result = await sendToSession({
      ...base,
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(fakeSession.prompt).toHaveBeenCalledTimes(1)
    const [content, mode] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; text?: string }>,
      string,
    ]
    expect(mode).toBe('queue')
    expect(content).toHaveLength(1)
    expect(content[0].type).toBe('text')
    expect(content[0].text).toContain('Browser selection context (v1).')
    expect(content[0].text).not.toContain('Screenshot:')
  })

  it('sends a prompt-only instruction without capturing a screenshot', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    const result = await sendToSession({
      ...base,
      items: [],
      instruction: 'Make the heading shorter.',
      includeScreenshot: false,
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(fakeSession.prompt).toHaveBeenCalledTimes(1)
    expect(fakeSession.prompt.mock.calls[0]?.[0]).toEqual([
      { type: 'text', text: 'Make the heading shorter.' },
    ])
  })

  it('sends drawn annotations, the instruction, and a screenshot together', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const blob = new Blob(['png-bytes'], { type: 'image/png' })
    const captureScreenshot = vi.fn(async () => blob)
    const result = await sendToSession({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      instruction: 'Match this spacing.',
      visualAnnotationCount: 2,
      includeScreenshot: true,
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).toHaveBeenCalledTimes(1)
    expect(upload.uploadImage).toHaveBeenCalledTimes(1)
    const [content] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; text?: string; receiptId?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    expect(content[1]?.text).toContain('Browser feedback context (v1).')
    expect(content[1]?.text).toContain('User instruction:\nMatch this spacing.')
    expect(content[1]?.text).toContain('Visual annotations: 2 marks are drawn on the attached screenshot.')
    expect(content[1]?.text).toContain('Page: Example Store - Checkout')
  })

  it('refuses drawn annotations without a screenshot before uploading or prompting', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await sendToSession({
        ...base,
        items: [],
        instruction: 'Keep it.',
        visualAnnotationCount: 1,
        includeScreenshot: false,
        session: fakeSession.value,
        fileUpload: upload.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'capture-failed' })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('rejects an oversized instruction or invalid visual count before prompting', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    expect(
      await sendToSession({
        ...base,
        items: [],
        instruction: 'x'.repeat(LIMITS.maxFeedbackPromptLength + 1),
        includeScreenshot: false,
        session: fakeSession.value,
        fileUpload: upload.value,
      }),
    ).toEqual({ ok: false, reason: 'context-too-large' })
    expect(
      await sendToSession({
        ...base,
        items: [],
        instruction: 'Short',
        visualAnnotationCount: LIMITS.maxVisualMarks + 1,
        includeScreenshot: true,
        session: fakeSession.value,
        fileUpload: upload.value,
      }),
    ).toEqual({ ok: false, reason: 'context-too-large' })
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('uploads a screen recording as a file and describes it in the feedback context', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob())
    const blob = new Blob(['webm-bytes'], { type: 'video/webm' })
    const result = await sendToSession({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      instruction: 'Watch this interaction.',
      includeScreenshot: false,
      recording: {
        blob,
        name: 'browser-recording.webm',
        durationMs: 4200,
        mimeType: 'video/webm',
      },
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(upload.uploadImage).not.toHaveBeenCalled()
    expect(upload.upload).toHaveBeenCalledTimes(1)
    expect(upload.upload.mock.calls[0]?.[0]).toBe('s-1')
    expect(upload.upload.mock.calls[0]?.[1]).toBe(blob)
    expect(upload.upload.mock.calls[0]?.[2]).toBe('browser-recording.webm')
    const [content] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'recording-receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('User instruction:\nWatch this interaction.')
    expect(text).toContain('Recording: screen recording of the current page attached (0:04, video/webm, 10 B).')
    expect(text).toContain('Page: Example Store - Checkout')
    expect(text).not.toContain('Screenshot: attached')
  })

  it('sends an explicit screenshot without annotations or a prompt', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob(['png'], { type: 'image/png' }))
    const result = await sendToSession({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      instruction: '',
      includeScreenshot: true,
      explicitScreenshot: true,
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).toHaveBeenCalledTimes(1)
    expect(upload.uploadImage).toHaveBeenCalledTimes(1)
    const [content] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    const text = content[1]?.text ?? ''
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Screenshot: attached for the current page (https://shop.example/checkout?user=redacted&token=redacted).')
    expect(text).toContain('Page: Example Store - Checkout')
    expect(text).not.toContain('User instruction:')
  })

  it('attaches a screenshot and a recording together in a stable order', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    const captureScreenshot = vi.fn(async () => new Blob(['png'], { type: 'image/png' }))
    const result = await sendToSession({
      ...base,
      items: [],
      instruction: 'Watch and check this.',
      includeScreenshot: true,
      explicitScreenshot: true,
      recording: {
        blob: new Blob(['webm-bytes'], { type: 'video/webm' }),
        durationMs: 2000,
        mimeType: 'video/webm',
      },
      session: fakeSession.value,
      fileUpload: upload.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    const [content] = fakeSession.prompt.mock.calls[0] as [
      Array<{ type: string; receiptId?: string; text?: string }>,
    ]
    expect(content).toHaveLength(3)
    expect(content[0]).toEqual({ type: 'file', receiptId: 'receipt-1' })
    expect(content[1]).toEqual({ type: 'file', receiptId: 'recording-receipt-1' })
    expect(content[2]?.type).toBe('text')
    expect(content[2]?.text).toContain('Screenshot: attached for the current page')
    expect(content[2]?.text).toContain('Recording: screen recording of the current page attached (0:02, video/webm, 10 B).')
  })

  it('keeps media on a recording upload failure and does not prompt', async () => {
    const fakeSession = session({ ok: true })
    const upload = fileUpload()
    upload.upload.mockResolvedValueOnce({ ok: false })
    const result = await sendToSession({
      ...base,
      items: [],
      instruction: 'Watch this.',
      includeScreenshot: false,
      recording: {
        blob: new Blob(['webm-bytes'], { type: 'video/webm' }),
        durationMs: 1000,
        mimeType: 'video/webm',
      },
      session: fakeSession.value,
      fileUpload: upload.value,
    })
    expect(result).toEqual({ ok: false, reason: 'recording-upload-failed' })
    expect(upload.upload).toHaveBeenCalledTimes(1)
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })

  it('reports recording upload failure when generic file upload is unavailable', async () => {
    const fakeSession = session({ ok: true })
    const onlyImages = { uploadImage: vi.fn(async () => ({ ok: true, value: { receiptId: 'receipt-1' } })) }
    const result = await sendToSession({
      ...base,
      items: [],
      instruction: 'Watch this.',
      includeScreenshot: false,
      recording: {
        blob: new Blob(['webm-bytes'], { type: 'video/webm' }),
        durationMs: 1000,
        mimeType: 'video/webm',
      },
      session: fakeSession.value,
      fileUpload: onlyImages as unknown as FileUploadService,
    })
    expect(result).toEqual({ ok: false, reason: 'recording-upload-failed' })
    expect(fakeSession.prompt).not.toHaveBeenCalled()
  })
})
