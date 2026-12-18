import { describe, expect, it } from 'vitest'
import { LIMITS } from '../../src/shared/contract'
import { parseAgentDrain } from '../../src/shared/validate'

const rect = { x: 10, y: 20, width: 100, height: 40 }

function selection(overrides: Record<string, unknown> = {}) {
  return {
    scope: 'element',
    rect,
    documentRect: rect,
    page: {
      url: 'https://shop.example/checkout',
      title: 'Checkout',
      viewport: { width: 1280, height: 800, dpr: 2 },
    },
    element: {
      tag: 'button',
      locators: [{ kind: 'testid', value: 'place-order', unique: true }],
      name: 'Place order',
    },
    label: 'button "Place order"',
    ...overrides,
  }
}

function pick(selectionOverrides: Record<string, unknown> = {}) {
  return { v: 1, type: 'pick', selection: selection(selectionOverrides) }
}

describe('parseAgentDrain', () => {
  it('accepts valid pick, visual, ready, cancel, and error events', () => {
    const events = [
      { v: 1, type: 'ready' },
      { v: 1, type: 'cancel' },
      { v: 1, type: 'error', message: 'Could not inspect this page.' },
      { v: 1, type: 'visual', count: 2 },
      pick(),
    ]
    expect(parseAgentDrain(JSON.stringify(events))).toEqual({ events, dropped: 0 })
  })

  it('accepts bounded comment events for a selection order', () => {
    const events = [
      { v: 1, type: 'comment', order: 2, comment: 'Make it blue' },
      { v: 1, type: 'comment', order: 0, comment: '' },
    ]
    expect(parseAgentDrain(JSON.stringify(events))).toEqual({ events, dropped: 0 })
  })

  it('rejects malformed comment events', () => {
    const bad = [
      { v: 1, type: 'comment', order: 2, comment: 'x', extra: true },
      { v: 1, type: 'comment', order: -1, comment: 'x' },
      { v: 1, type: 'comment', order: 1.5, comment: 'x' },
      { v: 1, type: 'comment', order: 2, comment: 'x'.repeat(LIMITS.maxCommentLength + 1) },
      { v: 1, type: 'comment', order: 2 },
    ]
    expect(parseAgentDrain(JSON.stringify(bad))).toEqual({ events: [], dropped: 5 })
  })

  it('rejects invalid visual counts', () => {
    const bad = [
      { v: 1, type: 'visual', count: -1 },
      { v: 1, type: 'visual', count: 1.5 },
      { v: 1, type: 'visual', count: LIMITS.maxVisualMarks + 1 },
      { v: 1, type: 'visual', count: '2' },
      { v: 1, type: 'visual' },
    ]
    expect(parseAgentDrain(JSON.stringify(bad))).toEqual({ events: [], dropped: 5 })
  })

  it('accepts a valid region event without element metadata', () => {
    const event = {
      v: 1,
      type: 'pick',
      selection: {
        ...selection(),
        scope: 'region',
        element: undefined,
        region: { text: 'Order summary' },
        label: 'Region 100x40',
      },
    }
    expect(parseAgentDrain(JSON.stringify([event]))).toEqual({ events: [event], dropped: 0 })
  })

  it('drops invalid JSON and non-array output', () => {
    expect(parseAgentDrain('not json')).toEqual({ events: [], dropped: 1 })
    expect(parseAgentDrain(JSON.stringify({ v: 1, type: 'cancel' }))).toEqual({ events: [], dropped: 1 })
  })

  it('drops wrong versions, unknown keys, and wrong event shapes', () => {
    const wrongVersion = { ...pick(), v: 2 }
    const unknownRoot = { ...pick(), extra: true }
    const unknownSelection = pick({ extra: true })
    const unknownType = { v: 1, type: 'selection', selection: selection() }
    const result = parseAgentDrain(JSON.stringify([wrongVersion, unknownRoot, unknownSelection, unknownType]))
    expect(result).toEqual({ events: [], dropped: 4 })
  })

  it('drops non-finite numbers, including numbers that overflow from JSON exponents', () => {
    const raw = JSON.stringify([pick()]).replace('"x":10', '"x":1e999')
    expect(parseAgentDrain(raw)).toEqual({ events: [], dropped: 1 })
  })

  it('drops non-string output and oversized raw payloads', () => {
    expect(parseAgentDrain([pick()])).toEqual({ events: [], dropped: 1 })
    expect(parseAgentDrain('x'.repeat(LIMITS.maxDrainLength + 1))).toEqual({ events: [], dropped: 1 })
  })

  it('caps parsed arrays to the queue limit before iterating', () => {
    const valid = pick()
    const result = parseAgentDrain(
      JSON.stringify(Array.from({ length: LIMITS.maxQueuedEvents + 3 }, () => valid)),
    )
    expect(result.events).toHaveLength(LIMITS.maxQueuedEvents)
    expect(result.dropped).toBe(3)
  })

  it('drops oversized strings', () => {
    const oversizedLabel = pick({ label: 'x'.repeat(LIMITS.maxLabelLength + 1) })
    const oversizedElementText = pick({
      element: {
        ...selection().element,
        text: 'x'.repeat(LIMITS.maxTextLength + 1),
      },
    })
    const oversizedUrl = pick({
      page: {
        ...selection().page,
        url: `https://shop.example/${'x'.repeat(LIMITS.maxUrlLength)}`,
      },
    })
    expect(parseAgentDrain(JSON.stringify([oversizedLabel, oversizedElementText, oversizedUrl]))).toEqual({
      events: [],
      dropped: 3,
    })
  })

  it('requires the metadata that matches the selection scope', () => {
    const elementWithoutElement = pick({ element: undefined })
    const regionWithoutRegion = pick({ scope: 'region', element: undefined })
    const elementWithRegion = pick({ region: { text: 'extra' } })
    expect(
      parseAgentDrain(JSON.stringify([elementWithoutElement, regionWithoutRegion, elementWithRegion])),
    ).toEqual({ events: [], dropped: 3 })
  })

  it('requires at least one locator for an element selection', () => {
    const emptyLocators = pick({
      element: { ...selection().element, locators: [] },
    })
    expect(parseAgentDrain(JSON.stringify([emptyLocators]))).toEqual({ events: [], dropped: 1 })
  })

  it('keeps valid events and counts dropped neighbors', () => {
    const valid = pick()
    const invalid = { ...pick(), v: 2 }
    expect(parseAgentDrain(JSON.stringify([invalid, valid]))).toEqual({ events: [valid], dropped: 1 })
  })
})
