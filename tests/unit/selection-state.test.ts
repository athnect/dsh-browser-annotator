import { describe, expect, it } from 'vitest'
import type { RawSelection } from '../../src/shared/contract'
import { LIMITS } from '../../src/shared/contract'
import {
  addSelection,
  clearBatch,
  emptyBatch,
  marksForUrl,
  removeSelection,
  setComment,
} from '../../src/client/selection-state'

const pageA = 'https://shop.example/page-a'
const pageB = 'https://shop.example/page-b'

function raw(overrides: Partial<RawSelection> = {}): RawSelection {
  const rect = { x: 10, y: 20, width: 100, height: 40 }
  return {
    scope: 'element',
    rect,
    documentRect: { ...rect },
    page: {
      url: pageA,
      title: 'Page A',
      viewport: { width: 1280, height: 800, dpr: 2 },
    },
    element: { tag: 'button', locators: [{ kind: 'testid', value: 'save', unique: true }] },
    label: 'button "Save"',
    ...overrides,
  }
}

function meta(index: number): { id: string; capturedAt: string } {
  return { id: `sel-${index}`, capturedAt: '2026-12-16T00:00:00.000Z' }
}

function addAll(count: number) {
  let batch = emptyBatch()
  for (let index = 1; index <= count; index += 1) {
    const result = addSelection(batch, raw(), meta(index))
    expect(result.added).toBe(true)
    batch = result.batch
  }
  return batch
}

describe('selection batch', () => {
  it('starts empty with the next order at 1', () => {
    expect(emptyBatch()).toEqual({ items: [], nextOrder: 1 })
  })

  it('adds items with increasing order without mutating the old batch', () => {
    const empty = emptyBatch()
    const first = addSelection(empty, raw(), meta(1))
    expect(first.added).toBe(true)
    expect(first.batch.nextOrder).toBe(2)
    expect(first.batch.items).toHaveLength(1)
    expect(first.batch.items[0]).toMatchObject({
      id: 'sel-1',
      order: 1,
      capturedAt: '2026-12-16T00:00:00.000Z',
      comment: '',
      label: 'button "Save"',
    })
    expect(empty.items).toHaveLength(0)

    const second = addSelection(first.batch, raw(), meta(2))
    const third = addSelection(second.batch, raw(), meta(3))
    expect(third.batch.items.map((item) => item.order)).toEqual([1, 2, 3])
    expect(third.batch.nextOrder).toBe(4)
  })

  it('refuses the thirteenth item and leaves the batch unchanged', () => {
    const batch = addAll(LIMITS.maxItems)
    expect(batch.items).toHaveLength(12)
    const rejected = addSelection(batch, raw(), meta(13))
    expect(rejected).toEqual({ batch, added: false, reason: 'limit' })
    expect(rejected.batch).toBe(batch)
    expect(rejected.batch.items).toHaveLength(12)
  })

  it('removes an item and keeps the order counter moving forward', () => {
    let batch = addAll(3)
    batch = removeSelection(batch, 'sel-2')
    expect(batch.items.map((item) => item.id)).toEqual(['sel-1', 'sel-3'])
    const next = addSelection(batch, raw(), meta(4))
    expect(next.added).toBe(true)
    expect(next.batch.items.map((item) => item.order)).toEqual([1, 3, 4])
    expect(next.batch.nextOrder).toBe(5)
  })

  it('caps comments at 2,000 characters without mutating the old batch', () => {
    const batch = addAll(1)
    const long = 'x'.repeat(LIMITS.maxCommentLength + 100)
    const updated = setComment(batch, 'sel-1', long)
    expect(updated.items[0].comment).toHaveLength(LIMITS.maxCommentLength)
    expect(updated.items[0].comment).toBe(long.slice(0, LIMITS.maxCommentLength))
    expect(batch.items[0].comment).toBe('')
  })

  it('clears the batch and resets the order', () => {
    const batch = addAll(4)
    expect(clearBatch(batch)).toEqual({ items: [], nextOrder: 1 })
  })

  it('maps only matching full page URLs to marks in order', () => {
    let batch = emptyBatch()
    const pageBSelection = raw({
      page: { url: pageB, title: 'Page B', viewport: { width: 1280, height: 800, dpr: 2 } },
      documentRect: { x: 50, y: 60, width: 70, height: 80 },
    })
    batch = addSelection(batch, raw(), meta(1)).batch
    batch = addSelection(batch, pageBSelection, meta(2)).batch
    batch = addSelection(
      batch,
      raw({
        scope: 'region',
        element: undefined,
        region: { text: 'Region text' },
        label: 'Region 100x40',
        documentRect: { x: 200, y: 210, width: 300, height: 120 },
      }),
      meta(3),
    ).batch
    batch = addSelection(batch, raw({ page: { ...raw().page, url: `${pageA}?tab=1` } }), meta(4)).batch
    batch = setComment(batch, 'sel-1', 'Make it blue')

    expect(marksForUrl(batch, pageA)).toEqual([
      { order: 1, scope: 'element', rect: { x: 10, y: 20, width: 100, height: 40 }, comment: 'Make it blue' },
      { order: 3, scope: 'region', rect: { x: 200, y: 210, width: 300, height: 120 }, comment: '' },
    ])
    expect(marksForUrl(batch, pageB)).toEqual([
      { order: 2, scope: 'element', rect: { x: 50, y: 60, width: 70, height: 80 }, comment: '' },
    ])
    expect(marksForUrl(batch, `${pageB}/other`)).toEqual([])
  })
})
