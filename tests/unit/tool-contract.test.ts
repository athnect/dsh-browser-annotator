import { describe, expect, it } from 'vitest'
import { LIMITS } from '../../src/shared/contract'
import {
  BROWSER_ERROR_CODES,
  BROWSER_TOOL_NAMES,
  BRIDGE_COMMAND_NAMES,
  COMMAND_FOR_TOOL,
  PRESS_KEYS,
  TOOL_FOR_COMMAND,
  parseAgentRunCommand,
  parseAgentRunResult,
  parseBridgeCommandArgs,
  parseBrowserError,
  parseCommandResult,
} from '../../src/shared/tools'

const rect = { x: 10, y: 20, width: 100, height: 40 }
const page = {
  url: 'https://shop.example/page',
  title: 'Shop page',
  viewport: { width: 1280, height: 800, dpr: 1 },
  scroll: { x: 0, y: 0 },
}
const pageState = { ...page, loading: false }
const snapshotElement = {
  ref: 'e1',
  tag: 'button',
  role: 'button',
  name: 'Save',
  text: 'Save',
  rect,
  disabled: false,
}
const selection = {
  scope: 'element',
  rect,
  documentRect: rect,
  page: {
    url: 'https://shop.example/page',
    title: 'Shop page',
    viewport: { width: 1280, height: 800, dpr: 1 },
  },
  element: {
    tag: 'button',
    locators: [{ kind: 'testid', value: 'save', unique: true }],
    name: 'Save',
  },
  label: 'button "Save"',
}
const pendingSelection = {
  ...selection,
  id: 'sel-1',
  order: 1,
  capturedAt: '2026-12-16T00:00:00.000Z',
  comment: '',
}
const annotationSummary = {
  id: 'sel-1',
  order: 1,
  scope: 'element',
  label: 'button "Save"',
  pageTitle: 'Shop page',
  pageUrl: 'https://shop.example/page',
  comment: '',
  capturedAt: '2026-12-16T00:00:00.000Z',
  locatorCount: 1,
}

describe('tool and command catalog', () => {
  it('maps every tool to exactly one bridge command', () => {
    expect(BROWSER_TOOL_NAMES).toHaveLength(8)
    expect(BRIDGE_COMMAND_NAMES).toHaveLength(8)
    for (const tool of BROWSER_TOOL_NAMES) {
      const command = COMMAND_FOR_TOOL[tool]
      expect(TOOL_FOR_COMMAND[command]).toBe(tool)
    }
    expect(BROWSER_TOOL_NAMES).toContain('browser_press_key')
    expect(PRESS_KEYS).toContain('PageDown')
    expect(BROWSER_ERROR_CODES).toContain('invalid-command')
    expect(BROWSER_ERROR_CODES).toContain('browser-hidden')
  })
})

describe('parseBridgeCommandArgs', () => {
  it('normalizes snapshot defaults and bounds', () => {
    expect(parseBridgeCommandArgs('snapshot', {})).toEqual({ includeText: true, maxElements: 40, maxTextLength: 1500 })
    expect(parseBridgeCommandArgs('snapshot', { includeText: false, maxElements: 1, maxTextLength: 0 })).toEqual({
      includeText: false,
      maxElements: 1,
      maxTextLength: 0,
    })
    expect(parseBridgeCommandArgs('snapshot', { maxElements: 81 })).toBeNull()
    expect(parseBridgeCommandArgs('snapshot', { maxTextLength: 4001 })).toBeNull()
    expect(parseBridgeCommandArgs('snapshot', { maxElements: 2.5 })).toBeNull()
    expect(parseBridgeCommandArgs('snapshot', { extra: true })).toBeNull()
  })

  it('normalizes navigate and requires a URL for open', () => {
    expect(parseBridgeCommandArgs('navigate', {})).toBeNull()
    expect(parseBridgeCommandArgs('navigate', { url: 'https://shop.example/' })).toEqual({
      action: 'open',
      url: 'https://shop.example/',
    })
    expect(parseBridgeCommandArgs('navigate', { action: 'open', url: 'https://shop.example/' })).toEqual({
      action: 'open',
      url: 'https://shop.example/',
    })
    expect(parseBridgeCommandArgs('navigate', { action: 'open' })).toBeNull()
    expect(parseBridgeCommandArgs('navigate', { action: 'back' })).toEqual({ action: 'back', url: undefined })
    expect(parseBridgeCommandArgs('navigate', { action: 'forward' })).toEqual({ action: 'forward', url: undefined })
    expect(parseBridgeCommandArgs('navigate', { action: 'reload' })).toEqual({ action: 'reload', url: undefined })
    expect(parseBridgeCommandArgs('navigate', { action: 'refresh' })).toBeNull()
  })

  it('validates annotate targets, mode, and comments', () => {
    expect(parseBridgeCommandArgs('annotate', {})).toEqual({ target: undefined, mode: 'element', comment: '' })
    expect(parseBridgeCommandArgs('annotate', { target: { ref: 'e2' }, comment: 'Wider' })).toEqual({
      target: { ref: 'e2' },
      mode: 'element',
      comment: 'Wider',
    })
    expect(parseBridgeCommandArgs('annotate', { target: { rect } })).toEqual({
      target: { rect },
      mode: 'region',
      comment: '',
    })
    expect(parseBridgeCommandArgs('annotate', { mode: 'region' })).toEqual({
      target: undefined,
      mode: 'region',
      comment: '',
    })
    expect(parseBridgeCommandArgs('annotate', { target: { ref: 'e1', rect } })).toBeNull()
    expect(parseBridgeCommandArgs('annotate', { target: { ref: 'button' } })).toBeNull()
    expect(parseBridgeCommandArgs('annotate', { target: { rect: { ...rect, width: -1 } } })).toBeNull()
    expect(parseBridgeCommandArgs('annotate', { comment: 'x'.repeat(LIMITS.maxCommentLength + 1) })).toBeNull()
    expect(parseBridgeCommandArgs('annotate', { target: { rect }, mode: 'element' })).toBeNull()
  })

  it('validates annotations, click, type, press_key, and scroll', () => {
    expect(parseBridgeCommandArgs('annotations', {})).toEqual({ action: 'list', detail: 'summary' })
    expect(parseBridgeCommandArgs('annotations', { action: 'remove', id: 'sel-1' })).toEqual({
      action: 'remove',
      id: 'sel-1',
      detail: 'summary',
    })
    expect(parseBridgeCommandArgs('annotations', { action: 'remove' })).toBeNull()
    expect(parseBridgeCommandArgs('annotations', { action: 'clear' })).toEqual({ action: 'clear', detail: 'summary' })
    expect(parseBridgeCommandArgs('click', { ref: 'e1' })).toEqual({ ref: 'e1' })
    expect(parseBridgeCommandArgs('click', { ref: 'e0' })).toBeNull()
    expect(parseBridgeCommandArgs('click', { ref: 'e1', extra: true })).toBeNull()
    expect(parseBridgeCommandArgs('type', { ref: 'e1', text: 'Hello' })).toEqual({
      ref: 'e1',
      text: 'Hello',
      submit: false,
    })
    expect(parseBridgeCommandArgs('type', { ref: 'e1', text: 'x'.repeat(LIMITS.maxTypeTextLength + 1) })).toBeNull()
    expect(parseBridgeCommandArgs('press_key', { key: 'Enter' })).toEqual({ key: 'Enter' })
    expect(parseBridgeCommandArgs('press_key', { key: 'F1' })).toBeNull()
    expect(parseBridgeCommandArgs('scroll', { direction: 'down' })).toEqual({ direction: 'down', amount: 600 })
    expect(parseBridgeCommandArgs('scroll', { ref: 'e1' })).toEqual({ ref: 'e1' })
    expect(parseBridgeCommandArgs('scroll', {})).toBeNull()
    expect(parseBridgeCommandArgs('scroll', { direction: 'down', ref: 'e1' })).toBeNull()
    expect(parseBridgeCommandArgs('scroll', { direction: 'down', amount: 5001 })).toBeNull()
  })
})

describe('parseAgentRunCommand and parseAgentRunResult', () => {
  it('accepts every agent action and rejects unknown actions or keys', () => {
    const commands = [
      { action: 'snapshot' },
      { action: 'annotate_ref', ref: 'e1' },
      { action: 'annotate_region', rect },
      { action: 'prepare_click', ref: 'e1' },
      { action: 'click_fallback', ref: 'e1' },
      { action: 'prepare_type', ref: 'e1' },
      { action: 'type_fallback', ref: 'e1', text: 'Hi' },
      { action: 'press_fallback', key: 'Enter' },
      { action: 'scroll', direction: 'down' },
    ]
    for (const command of commands) {
      expect(parseAgentRunCommand(command)).not.toBeNull()
    }
    expect(parseAgentRunCommand({ action: 'snapshot', extra: true })).toBeNull()
    expect(parseAgentRunCommand({ action: 'evaluate', code: '1' })).toBeNull()
    expect(parseAgentRunCommand({ action: 'press_fallback', key: 'F1' })).toBeNull()
  })

  it('validates snapshot and selection results against limits', () => {
    expect(
      parseAgentRunResult(
        { action: 'snapshot', includeText: true, maxElements: 40, maxTextLength: 1500 },
        { ok: true, action: 'snapshot', page, text: 'Hello', elements: [snapshotElement], elementsTruncated: false },
      ),
    ).not.toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'annotate_ref', ref: 'e1' },
        { ok: true, action: 'annotate_ref', selection },
      ),
    ).not.toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'snapshot', includeText: true, maxElements: 40, maxTextLength: 1500 },
        { ok: true, action: 'snapshot', page, elements: [{ ...snapshotElement, ref: 'button' }] },
      ),
    ).toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'snapshot', includeText: true, maxElements: 40, maxTextLength: 1500 },
        {
          ok: true,
          action: 'snapshot',
          page,
          text: 'x'.repeat(LIMITS.maxSnapshotTextLength + 1),
          elements: [],
          elementsTruncated: false,
        },
      ),
    ).toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'snapshot', includeText: true, maxElements: 80, maxTextLength: 1500 },
        {
          ok: true,
          action: 'snapshot',
          page,
          elements: Array.from({ length: LIMITS.maxSnapshotElements + 1 }, (_, index) => ({
            ...snapshotElement,
            ref: `e${index + 1}`,
          })),
          elementsTruncated: false,
        },
      ),
    ).toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'annotate_region', rect },
        { ok: true, action: 'annotate_region', selection: { ...selection, scope: 'region', element: undefined, region: { text: 'x' } } },
      ),
    ).not.toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'prepare_click', ref: 'e1' },
        { ok: true, action: 'prepare_click', target: { ref: 'e1', label: 'button "Save"' }, center: { x: 10, y: 20 } },
      ),
    ).not.toBeNull()
    expect(
      parseAgentRunResult(
        { action: 'prepare_click', ref: 'e1' },
        { ok: true, action: 'prepare_click', target: { ref: 'e1', label: 'button "Save"' }, center: { x: Number.NaN, y: 20 } },
      ),
    ).toBeNull()
    expect(parseAgentRunResult({ action: 'snapshot', includeText: true, maxElements: 40, maxTextLength: 1500 }, { ok: false, error: { code: 'invalid-command', message: 'No' } })).not.toBeNull()
  })
})

describe('parseCommandResult and parseBrowserError', () => {
  it('accepts each command result shape and rejects extras', () => {
    const results = {
      navigate: { page: pageState, ready: true, loading: false },
      snapshot: {
        page: pageState,
        text: 'Hello',
        elements: [snapshotElement],
        elementsTruncated: false,
        annotations: [annotationSummary],
      },
      annotate: { selection: pendingSelection, pendingCount: 1 },
      annotations: { count: 1, items: [annotationSummary] },
      click: { target: { ref: 'e1', label: 'button "Save"' }, via: 'native', page: pageState },
      type: { target: { ref: 'e1', label: 'input "Title"' }, insertedLength: 3, submitted: false, page: pageState },
      press_key: { key: 'Enter', via: 'native', page: pageState },
      scroll: { scroll: { x: 0, y: 600 }, page: pageState },
    } as const
    for (const name of BRIDGE_COMMAND_NAMES) {
      expect(parseCommandResult(name, results[name])).not.toBeNull()
      expect(parseCommandResult(name, { ...results[name], extra: true })).toBeNull()
    }
    expect(parseCommandResult('annotations', { count: 1, items: [pendingSelection] })).not.toBeNull()
    expect(parseCommandResult('annotations', { count: 1, items: [], truncated: true })).toBeNull()
    expect(parseCommandResult('snapshot', { ...results.snapshot, annotations: new Array(13).fill(annotationSummary) })).toBeNull()
    expect(parseCommandResult('navigate', { ...results.navigate, page: { ...pageState, url: 'javascript:alert(1)' } })).toBeNull()
  })

  it('validates browser errors', () => {
    expect(parseBrowserError({ code: 'timeout', message: 'Timed out.' })).toEqual({ code: 'timeout', message: 'Timed out.' })
    expect(parseBrowserError({ code: 'unknown', message: 'No.' })).toBeNull()
    expect(parseBrowserError({ code: 'timeout', message: 'x'.repeat(LIMITS.maxErrorLength + 1) })).toBeNull()
    expect(parseBrowserError({ code: 'timeout' })).toBeNull()
  })
})
