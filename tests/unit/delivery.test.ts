import { describe, expect, it, vi } from 'vitest'
import { LIMITS, type PendingSelection } from '../../src/shared/contract'
import type { ConversationService, DraftAttachment, InputActions } from '../../src/client/dsh-types'
import {
  addToPrompt,
  blobFromPngDataUrl,
  buildQuoteSummary,
  stageFeedbackInComposer,
  type StageFeedbackOptions,
} from '../../src/client/delivery'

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

function inputActions(options: { insertQuote?: boolean; addAttachments?: boolean } = {}) {
  const insertQuote = vi.fn((_text: string, _summary?: unknown) => options.insertQuote ?? true)
  const addAttachments = vi.fn((_ids: readonly string[]) => options.addAttachments ?? true)
  const removeAttachment = vi.fn((_id: string) => true)
  return {
    insertQuote,
    addAttachments,
    removeAttachment,
    value: { insertQuote, addAttachments, removeAttachment } as unknown as InputActions,
  }
}

function conversation() {
  const createDrafts = vi.fn((_sessionId: string, files: readonly File[], _uploadImages: boolean): readonly DraftAttachment[] =>
    files.map((_file, index) => ({ id: `draft-${index + 1}` })),
  )
  const releaseDraftAttachments = vi.fn()
  const releaseDraftAttachment = vi.fn()
  return {
    createDrafts,
    releaseDraftAttachments,
    releaseDraftAttachment,
    value: { createDrafts, releaseDraftAttachments, releaseDraftAttachment } as unknown as ConversationService,
  }
}

const base: Omit<StageFeedbackOptions, 'inputActions' | 'conversation'> = {
  items: [makeItem(1)],
  currentPageUrl: pageUrl,
  sessionId: 's-1',
  includeScreenshot: false,
  uploadImages: true,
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
    const rejected = inputActions({ insertQuote: false })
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

describe('stageFeedbackInComposer', () => {
  it('returns empty for an empty payload without touching the composer', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await stageFeedbackInComposer({
        ...base,
        items: [],
        inputActions: actions.value,
        conversation: drafts.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'empty' })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(drafts.createDrafts).not.toHaveBeenCalled()
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('returns context-too-large before capturing or staging', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await stageFeedbackInComposer({
        ...base,
        items: oversizedItems(),
        includeScreenshot: true,
        inputActions: actions.value,
        conversation: drafts.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'context-too-large' })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('rejects an invalid visual annotation count before capturing', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await stageFeedbackInComposer({
        ...base,
        items: [],
        visualAnnotationCount: LIMITS.maxVisualMarks + 1,
        includeScreenshot: true,
        inputActions: actions.value,
        conversation: drafts.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'context-too-large' })
    expect(captureScreenshot).not.toHaveBeenCalled()
  })

  it('returns composer-unavailable before capturing when the composer or drafts service is missing', async () => {
    const drafts = conversation()
    const captureScreenshot = vi.fn(async () => new Blob())
    expect(
      await stageFeedbackInComposer({
        ...base,
        includeScreenshot: true,
        conversation: drafts.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'composer-unavailable' })
    expect(captureScreenshot).not.toHaveBeenCalled()

    const actions = inputActions()
    expect(
      await stageFeedbackInComposer({
        ...base,
        includeScreenshot: true,
        inputActions: actions.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'composer-unavailable' })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('returns capture-failed without staging when screenshot capture fails', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const captureScreenshot = vi.fn(async (): Promise<Blob | undefined> => undefined)
    expect(
      await stageFeedbackInComposer({
        ...base,
        includeScreenshot: true,
        inputActions: actions.value,
        conversation: drafts.value,
        captureScreenshot,
      }),
    ).toEqual({ ok: false, reason: 'capture-failed' })
    expect(drafts.createDrafts).not.toHaveBeenCalled()
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('stages a screenshot File as a draft attachment and inserts the feedback quote', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const blob = new Blob(['png-bytes'], { type: 'image/png' })
    const captureScreenshot = vi.fn(async () => blob)
    const items = [makeItem(1), makeItem(2)]
    const result = await stageFeedbackInComposer({
      ...base,
      items,
      includeScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).toHaveBeenCalledTimes(1)
    expect(drafts.createDrafts).toHaveBeenCalledTimes(1)
    const [sessionId, files, uploadImages] = drafts.createDrafts.mock.calls[0] as [string, readonly File[], boolean]
    expect(sessionId).toBe('s-1')
    expect(uploadImages).toBe(true)
    expect(files).toHaveLength(1)
    expect(files[0]!.name).toBe('browser-annotator.png')
    expect(files[0]!.type).toBe('image/png')
    expect(files[0]!.size).toBe(blob.size)
    expect(actions.addAttachments).toHaveBeenCalledWith(['draft-1'])
    expect(actions.insertQuote).toHaveBeenCalledTimes(1)
    const [text, summary] = actions.insertQuote.mock.calls[0] as [string, unknown]
    expect(text).toContain('Browser selection context (v1).')
    expect(text).toContain('Screenshot: attached for the current page')
    expect(text).toContain('User comment: "Comment 1"')
    expect(summary).toEqual(buildQuoteSummary(items))
  })

  it('passes the uploadImages flag to draft creation', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      includeScreenshot: true,
      uploadImages: false,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: true })
    expect(drafts.createDrafts.mock.calls[0]?.[2]).toBe(false)
  })

  it('inserts only text when no screenshot is requested', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const captureScreenshot = vi.fn(async () => new Blob())
    const result = await stageFeedbackInComposer({
      ...base,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot,
    })
    expect(result).toEqual({ ok: true })
    expect(captureScreenshot).not.toHaveBeenCalled()
    expect(drafts.createDrafts).not.toHaveBeenCalled()
    expect(actions.addAttachments).not.toHaveBeenCalled()
    expect(actions.insertQuote).toHaveBeenCalledTimes(1)
    const [text] = actions.insertQuote.mock.calls[0] as [string]
    expect(text).toContain('Browser selection context (v1).')
    expect(text).not.toContain('Screenshot:')
  })

  it('stages an explicit screenshot without selections and passes no quote summary', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      includeScreenshot: true,
      explicitScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: true })
    expect(drafts.createDrafts).toHaveBeenCalledTimes(1)
    expect(actions.insertQuote).toHaveBeenCalledTimes(1)
    const [text, summary] = actions.insertQuote.mock.calls[0] as [string, unknown]
    expect(summary).toBeUndefined()
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Screenshot: attached for the current page')
    expect(text).toContain('Page: Example Store - Checkout')
    expect(text).not.toContain('User instruction:')
  })

  it('stages drawn annotations with the screenshot wording and page context', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      visualAnnotationCount: 2,
      includeScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    })
    expect(result).toEqual({ ok: true })
    const [text, summary] = actions.insertQuote.mock.calls[0] as [string, unknown]
    expect(summary).toBeUndefined()
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Visual annotations: 2 marks are drawn on the attached screenshot.')
    expect(text).toContain('Page: Example Store - Checkout')
  })

  it('refuses drawn annotations without a screenshot before staging', async () => {
    const actions = inputActions()
    const drafts = conversation()
    expect(
      await stageFeedbackInComposer({
        ...base,
        items: [],
        visualAnnotationCount: 1,
        includeScreenshot: false,
        inputActions: actions.value,
        conversation: drafts.value,
        captureScreenshot: vi.fn(async () => new Blob()),
      }),
    ).toEqual({ ok: false, reason: 'capture-failed' })
    expect(drafts.createDrafts).not.toHaveBeenCalled()
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('stages a recording as a browser-recording.webm draft File and describes it', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const blob = new Blob(['webm-bytes'], { type: 'video/webm' })
    const result = await stageFeedbackInComposer({
      ...base,
      items: [],
      pageTitle: 'Example Store - Checkout',
      includeScreenshot: false,
      recording: { blob, name: 'browser-recording.webm', durationMs: 4200, mimeType: 'video/webm' },
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: vi.fn(async () => new Blob()),
    })
    expect(result).toEqual({ ok: true })
    const files = drafts.createDrafts.mock.calls[0]?.[1] as readonly File[]
    expect(files).toHaveLength(1)
    expect(files[0]!.name).toBe('browser-recording.webm')
    expect(files[0]!.type).toBe('video/webm')
    expect(files[0]!.size).toBe(blob.size)
    expect(actions.addAttachments).toHaveBeenCalledWith(['draft-1'])
    const [text] = actions.insertQuote.mock.calls[0] as [string]
    expect(text).toContain('Browser feedback context (v1).')
    expect(text).toContain('Recording: screen recording of the current page attached (0:04, video/webm, 10 B).')
    expect(text).not.toContain('Screenshot: attached')
  })

  it('attaches a screenshot and a recording together in a stable order', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      items: [],
      includeScreenshot: true,
      explicitScreenshot: true,
      recording: {
        blob: new Blob(['webm-bytes'], { type: 'video/webm' }),
        durationMs: 2000,
        mimeType: 'video/webm',
      },
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: true })
    const files = drafts.createDrafts.mock.calls[0]?.[1] as readonly File[]
    expect(files.map((file) => file.name)).toEqual(['browser-annotator.png', 'browser-recording.webm'])
    expect(actions.addAttachments).toHaveBeenCalledWith(['draft-1', 'draft-2'])
    const [text] = actions.insertQuote.mock.calls[0] as [string]
    expect(text).toContain('Screenshot: attached for the current page')
    expect(text).toContain('Recording: screen recording of the current page attached (0:02, video/webm, 10 B).')
  })

  it('releases drafts without inserting text when the composer refuses attachments', async () => {
    const actions = inputActions({ addAttachments: false })
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      includeScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: false, reason: 'attachment-rejected' })
    expect(drafts.releaseDraftAttachments).toHaveBeenCalledTimes(1)
    expect(drafts.releaseDraftAttachments.mock.calls[0]?.[0]).toEqual([{ id: 'draft-1' }])
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('removes just-added attachments when the quote is rejected', async () => {
    const actions = inputActions({ insertQuote: false })
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      includeScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: false, reason: 'insert-rejected' })
    expect(actions.addAttachments).toHaveBeenCalledWith(['draft-1'])
    expect(actions.removeAttachment).toHaveBeenCalledWith('draft-1')
    expect(drafts.releaseDraftAttachments).toHaveBeenCalledTimes(1)
  })

  it('reports attachment-rejected when draft creation throws', async () => {
    const actions = inputActions()
    const drafts = conversation()
    drafts.createDrafts.mockImplementation(() => {
      throw new Error('busy')
    })
    const result = await stageFeedbackInComposer({
      ...base,
      includeScreenshot: true,
      inputActions: actions.value,
      conversation: drafts.value,
      captureScreenshot: async () => new Blob(['png'], { type: 'image/png' }),
    })
    expect(result).toEqual({ ok: false, reason: 'attachment-rejected' })
    expect(actions.insertQuote).not.toHaveBeenCalled()
  })

  it('never sends a message itself: staging only uses the composer actions', async () => {
    const actions = inputActions()
    const drafts = conversation()
    const result = await stageFeedbackInComposer({
      ...base,
      includeScreenshot: false,
      inputActions: actions.value,
      conversation: drafts.value,
    })
    expect(result).toEqual({ ok: true })
    expect(Object.keys(actions.value)).toEqual(['insertQuote', 'addAttachments', 'removeAttachment'])
    expect(actions.addAttachments).not.toHaveBeenCalled()
  })
})
