import { LIMITS, type RawSelection, type Rect } from '../shared/contract'
import type {
  AgentRunCommand,
  AgentRunOutcome,
  BrowserErrorCode,
  ScrollPoint,
  SnapshotElement,
  SnapshotPage,
  TargetSummary,
} from '../shared/tools'
import { isElementHidden } from './locator'
import { describeElement, describeRegion, labelForElement, snapshotElementSummary, snapshotPageText } from './snapshot'
import type { Overlay } from './overlay'
import type { PageInfo } from '../shared/contract'

const CANDIDATE_SELECTOR = [
  'a[href]',
  'button',
  'input:not([type="hidden"]):not([type="password"]):not([type="file"])',
  'select',
  'textarea',
  'summary',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'nav',
  'main',
  'header',
  'footer',
  'form',
  'table',
  'img[alt]',
  '[contenteditable]:not([contenteditable="false"])',
  '[role]',
  '[aria-label]',
  '[data-testid]',
  '[data-test]',
  '[data-qa]',
].join(',')

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'number',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
])

export interface ToolSurfaceDeps {
  overlay: Overlay
  pageInfo(): PageInfo
  toViewportRect(rect: DOMRect): Rect
  toDocumentRect(rect: Rect): Rect
}

export interface ToolSurface {
  run(command: AgentRunCommand): AgentRunOutcome
  clearRefs(): void
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function scrollPoint(): ScrollPoint {
  return { x: finiteOr(window.scrollX, 0), y: finiteOr(window.scrollY, 0) }
}

function fail(code: BrowserErrorCode, message: string): AgentRunOutcome {
  return { ok: false, error: { code, message } }
}

function isDisabled(element: Element): boolean {
  const control = element as Element & { disabled?: unknown }
  return control.disabled === true || (element.getAttribute('aria-disabled') ?? '').toLowerCase() === 'true'
}

function isTextTarget(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement) return true
  if (element instanceof HTMLInputElement) {
    const type = (element.getAttribute('type') ?? 'text').toLowerCase()
    return TEXT_INPUT_TYPES.has(type)
  }
  return element instanceof HTMLElement && element.isContentEditable
}

function typeError(element: Element): BrowserErrorCode | null {
  if (isDisabled(element)) return 'target-disabled'
  if (!isTextTarget(element)) return 'target-not-editable'
  if (element instanceof HTMLInputElement && element.readOnly) return 'target-not-editable'
  if (element instanceof HTMLTextAreaElement && element.readOnly) return 'target-not-editable'
  return null
}

function scrollIntoViewSafely(element: Element): void {
  const rect = element.getBoundingClientRect()
  if (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.left >= 0 &&
    rect.top >= 0 &&
    rect.right <= Math.max(0, window.innerWidth) &&
    rect.bottom <= Math.max(0, window.innerHeight)
  ) {
    return
  }
  try {
    element.scrollIntoView({ block: 'center', inline: 'center' })
  } catch {
    try {
      element.scrollIntoView()
    } catch {
      // The page may forbid scrolling; coordinates and typing still use the current rect.
    }
  }
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  if (typeof setter === 'function') setter.call(element, value)
  else element.value = value
}

function dispatchInput(element: Element, includeChange: boolean): void {
  element.dispatchEvent(new Event('input', { bubbles: true }))
  if (includeChange) element.dispatchEvent(new Event('change', { bubbles: true }))
}

function targetFor(element: Element, ref: string): TargetSummary {
  return { ref, label: labelForElement(element) }
}

function clickElement(element: Element): void {
  const clickable = element as Element & { click?: () => void }
  if (typeof clickable.click === 'function') clickable.click()
  else element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

function verifyVisibleTarget(element: Element, deps: ToolSurfaceDeps): AgentRunOutcome | null {
  if (!element.isConnected) return fail('stale-ref', 'That element is no longer on the page. Take a new snapshot.')
  if (isElementHidden(element)) return fail('invalid-target', 'That element is no longer visible.')
  const rect = deps.toViewportRect(element.getBoundingClientRect())
  if (rect.width <= 0 || rect.height <= 0) return fail('invalid-target', 'That element has no visible area.')
  return null
}

function activeElementIs(element: Element): boolean {
  let active = document.activeElement
  for (let depth = 0; active !== null && depth < 16; depth += 1) {
    const inner = active.shadowRoot?.activeElement ?? null
    if (inner === null || inner === active) break
    active = inner
  }
  return active === element || (active !== null && element.contains(active))
}

export function createToolSurface(deps: ToolSurfaceDeps): ToolSurface {
  let refs = new Map<string, Element>()

  function page(): SnapshotPage {
    return { ...deps.pageInfo(), scroll: scrollPoint() }
  }

  function lookup(ref: string): Element | null {
    return refs.get(ref) ?? null
  }

  function stale(): AgentRunOutcome {
    return fail('stale-ref', 'That element reference is no longer available. Take a new snapshot.')
  }

  function isCandidate(element: Element): boolean {
    if (element === deps.overlay.host || deps.overlay.host.contains(element)) return false
    if (element.matches('input[type="password"], input[type="file"], input[type="hidden"]')) return false
    let matches = false
    try {
      matches = element.matches(CANDIDATE_SELECTOR)
    } catch {
      return false
    }
    if (!matches) return false
    const rect = deps.toViewportRect(element.getBoundingClientRect())
    return rect.width > 0 && rect.height > 0
  }

  function collect(maxElements: number): { elements: Element[]; truncated: boolean } {
    const collected: Element[] = []
    const stopAt = maxElements + 1
    const visit = (element: Element): boolean => {
      if (collected.length >= stopAt) return true
      if (element === deps.overlay.host || deps.overlay.host.contains(element)) return false
      if (isElementHidden(element)) return false
      if (isCandidate(element)) {
        collected.push(element)
        if (collected.length >= stopAt) return true
      }
      for (const child of Array.from(element.children)) {
        if (visit(child)) return true
      }
      if (element.shadowRoot !== null) {
        for (const child of Array.from(element.shadowRoot.children)) {
          if (visit(child)) return true
        }
      }
      return false
    }
    const root = document.documentElement ?? document.body
    if (root !== null) visit(root)
    const truncated = collected.length > maxElements
    return { elements: collected.slice(0, maxElements), truncated }
  }

  function snapshot(command: Extract<AgentRunCommand, { action: 'snapshot' }>): AgentRunOutcome {
    refs = new Map()
    const { elements: collected, truncated } = collect(command.maxElements)
    const elements: SnapshotElement[] = collected.map((element, index) => {
      const ref = `e${index + 1}`
      refs.set(ref, element)
      return snapshotElementSummary(element, ref)
    })
    if (command.includeText) {
      return {
        ok: true,
        action: 'snapshot',
        page: page(),
        text: snapshotPageText(command.maxTextLength),
        elements,
        elementsTruncated: truncated,
      }
    }
    return { ok: true, action: 'snapshot', page: page(), elements, elementsTruncated: truncated }
  }

  function annotateRef(command: Extract<AgentRunCommand, { action: 'annotate_ref' }>): AgentRunOutcome {
    const element = lookup(command.ref)
    if (element === null) return stale()
    const visible = verifyVisibleTarget(element, deps)
    if (visible !== null) return visible
    const rect = deps.toViewportRect(element.getBoundingClientRect())
    const captured = describeElement(element)
    const selection: RawSelection = {
      scope: 'element',
      rect,
      documentRect: deps.toDocumentRect(rect),
      page: deps.pageInfo(),
      element: captured.element,
      label: captured.label,
    }
    return { ok: true, action: 'annotate_ref', selection }
  }

  function annotateRegion(command: Extract<AgentRunCommand, { action: 'annotate_region' }>): AgentRunOutcome {
    const selection: RawSelection = {
      scope: 'region',
      rect: command.rect,
      documentRect: deps.toDocumentRect(command.rect),
      page: deps.pageInfo(),
      region: describeRegion(command.rect),
      label: `Region ${Math.round(command.rect.width)}x${Math.round(command.rect.height)}`,
    }
    return { ok: true, action: 'annotate_region', selection }
  }

  function prepareClick(command: Extract<AgentRunCommand, { action: 'prepare_click' }>): AgentRunOutcome {
    const element = lookup(command.ref)
    if (element === null) return stale()
    if (isDisabled(element)) return fail('target-disabled', 'That control is disabled.')
    const visible = verifyVisibleTarget(element, deps)
    if (visible !== null) return visible
    scrollIntoViewSafely(element)
    const afterScroll = verifyVisibleTarget(element, deps)
    if (afterScroll !== null) return afterScroll
    const rect = deps.toViewportRect(element.getBoundingClientRect())
    return {
      ok: true,
      action: 'prepare_click',
      target: targetFor(element, command.ref),
      center: {
        x: finiteOr(rect.x + rect.width / 2, 0),
        y: finiteOr(rect.y + rect.height / 2, 0),
      },
    }
  }

  function clickFallback(command: Extract<AgentRunCommand, { action: 'click_fallback' }>): AgentRunOutcome {
    const element = lookup(command.ref)
    if (element === null) return stale()
    if (isDisabled(element)) return fail('target-disabled', 'That control is disabled.')
    const visible = verifyVisibleTarget(element, deps)
    if (visible !== null) return visible
    scrollIntoViewSafely(element)
    const afterScroll = verifyVisibleTarget(element, deps)
    if (afterScroll !== null) return afterScroll
    const target = targetFor(element, command.ref)
    clickElement(element)
    return { ok: true, action: 'click_fallback', target }
  }

  function prepareType(command: Extract<AgentRunCommand, { action: 'prepare_type' }>): AgentRunOutcome {
    const element = lookup(command.ref)
    if (element === null) return stale()
    const code = typeError(element)
    if (code !== null) return fail(code, code === 'target-disabled' ? 'That control is disabled.' : 'That element cannot receive typed text.')
    const visible = verifyVisibleTarget(element, deps)
    if (visible !== null) return visible
    scrollIntoViewSafely(element)
    const target = targetFor(element, command.ref)
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.focus()
      if (!activeElementIs(element)) return fail('invalid-target', 'That element could not be focused for typing.')
      setNativeValue(element, '')
      dispatchInput(element, false)
    } else if (element instanceof HTMLElement) {
      element.focus()
      if (!activeElementIs(element)) return fail('invalid-target', 'That element could not be focused for typing.')
      element.textContent = ''
      dispatchInput(element, false)
    }
    return { ok: true, action: 'prepare_type', target }
  }

  function typeFallback(command: Extract<AgentRunCommand, { action: 'type_fallback' }>): AgentRunOutcome {
    const element = lookup(command.ref)
    if (element === null) return stale()
    const code = typeError(element)
    if (code !== null) return fail(code, code === 'target-disabled' ? 'That control is disabled.' : 'That element cannot receive typed text.')
    const visible = verifyVisibleTarget(element, deps)
    if (visible !== null) return visible
    scrollIntoViewSafely(element)
    const target = targetFor(element, command.ref)
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.focus()
      if (!activeElementIs(element)) return fail('invalid-target', 'That element could not be focused for typing.')
      setNativeValue(element, command.text)
      dispatchInput(element, true)
    } else if (element instanceof HTMLElement) {
      element.focus()
      if (!activeElementIs(element)) return fail('invalid-target', 'That element could not be focused for typing.')
      element.textContent = command.text
      dispatchInput(element, true)
    }
    return { ok: true, action: 'type_fallback', target, length: command.text.length }
  }

  function pressFallback(command: Extract<AgentRunCommand, { action: 'press_fallback' }>): AgentRunOutcome {
    const active = document.activeElement
    const target = active instanceof HTMLElement ? active : (document.body ?? document.documentElement)
    if (target === null) return fail('invalid-target', 'There is no element to receive the key.')
    const keydown = new KeyboardEvent('keydown', { key: command.key, bubbles: true, cancelable: true })
    const allowed = target.dispatchEvent(keydown)
    if (allowed && command.key === 'Enter') {
      const multiline =
        target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)
      if (!multiline) {
        const form = target.closest('form') ?? (target instanceof HTMLInputElement ? target.form : null)
        if (form !== null && typeof form.requestSubmit === 'function') {
          try {
            form.requestSubmit()
          } catch {
            // Best-effort fallback only.
          }
        }
      }
    }
    target.dispatchEvent(new KeyboardEvent('keyup', { key: command.key, bubbles: true, cancelable: true }))
    return { ok: true, action: 'press_fallback', key: command.key }
  }

  function scroll(command: Extract<AgentRunCommand, { action: 'scroll' }>): AgentRunOutcome {
    if (command.ref !== undefined) {
      const element = lookup(command.ref)
      if (element === null) return stale()
      const visible = verifyVisibleTarget(element, deps)
      if (visible !== null) return visible
      scrollIntoViewSafely(element)
      return { ok: true, action: 'scroll', scroll: scrollPoint(), target: targetFor(element, command.ref) }
    }
    const amount = command.amount ?? 600
    const direction = command.direction
    if (direction === undefined) return fail('invalid-command', 'A scroll direction or element reference is required.')
    const dx = direction === 'left' ? -amount : direction === 'right' ? amount : 0
    const dy = direction === 'up' ? -amount : direction === 'down' ? amount : 0
    window.scrollBy(dx, dy)
    return { ok: true, action: 'scroll', scroll: scrollPoint() }
  }

  function run(command: AgentRunCommand): AgentRunOutcome {
    try {
      switch (command.action) {
        case 'snapshot':
          return snapshot(command)
        case 'annotate_ref':
          return annotateRef(command)
        case 'annotate_region':
          return annotateRegion(command)
        case 'prepare_click':
          return prepareClick(command)
        case 'click_fallback':
          return clickFallback(command)
        case 'prepare_type':
          return prepareType(command)
        case 'type_fallback':
          return typeFallback(command)
        case 'press_fallback':
          return pressFallback(command)
        case 'scroll':
          return scroll(command)
      }
    } catch {
      // Fall through to a bounded, non-throwing error.
    }
    return fail('internal-error', 'The page action could not be completed.')
  }

  return {
    run,
    clearRefs: () => {
      refs = new Map()
    },
  }
}
